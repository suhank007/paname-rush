import * as THREE from 'three';
import {
  Autopilot,
  Race,
  Rng,
  SIM_DT,
  Track,
  buildTestTrack,
  lerpAngle,
  applyDaily,
  applyRace,
  dailyChallenge,
  makeInput,
  makeSample,
  ownsPaint,
  scoreRace,
  selectVehicle,
  vehicleDef,
  type Challenge,
  type RaceResult,
  type SystemEvent,
  parseTrack,
  type InputFrame,
  type RaceEvent,
} from '@paname/shared';
import { AudioEngine } from './audio/engine';
import type { GameConfig, TimeOfDay, Weather } from './core/config';
import { RainFx } from './render/rain';
import { Actors } from './render/actors';
import { loadPedGeometries } from './world/props';
import { CreditsPanel } from './ui/credits';
import { mountAdSlot } from './ui/adSlot';
import { CombatHud } from './ui/combatHud';
import { store } from './meta/store';
import { getLang, onLangChange, ordinal, t, type StringKey } from './i18n/i18n';
import { KeyboardInput, type Action } from './input/keyboard';
import { Atmosphere } from './render/atmosphere';
import { CameraRig } from './render/cameraRig';
import { formatTime, type Hud, type StandingRow } from './ui/hud';
import { Menus, type FinishData, type SetupOptions, type TrackEntry } from './ui/menus';
import { Driver, PLAYER_STYLE, randomDriverStyle } from './vehicle/driver';
import { VehicleFx } from './vehicle/effects';
import { Fleet } from './vehicle/fleet';
import { applyLivery, applyPaint, cloneTukTuk, loadLiveries, loadTukTuk, loadVehicle, simplifyRig, TukTukVisual, type LiveryInfo, type TukTukRig } from './vehicle/tuktuk';
import { toyPaintHex } from './vehicle/paints';
import { Garage } from './ui/garage';
import { SettingsPanel } from './ui/settings';
import { GamepadInput } from './input/gamepad';
import { TouchControls } from './input/touch';
import { buildTrackWorld, DISTRICT_ROAD_Y, type TrackWorld } from './world/trackWorld';
import { loadDistrictWorld, type DistrictWorld } from './world/districtWorld';

export type UiState = 'setup' | 'racing' | 'paused' | 'finished';

export interface DebugRacer {
  name: string;
  position: number;
  finished: boolean;
  time: number | null;
  laps: number;
}

export interface DebugState {
  ui: UiState;
  track: string;
  phase: string;
  tick: number;
  laps: number;
  totalLaps: number;
  lapTime: number;
  bestLap: number | null;
  position: number;
  raceTime: number;
  progress: number;
  s: number;
  lat: number;
  /** The car's height above the district base (m). */
  y: number;
  /** The player's current vehicle id. */
  vehicle: string;
  /** Phase 5 systems. */
  combat: { enabled: boolean; peds: number; pedsKo: number; kos: number; ammo: number; rockets: number; weapon: string; heat: number; stars: number; police: number; wrongWay: boolean; crates: number };
  speedKmh: number;
  nitro: number;
  driftCharge: number;
  drifting: boolean;
  camera: string;
  quality: string;
  model: 'glb' | 'placeholder';
  lang: string;
  fps: number;
  autopilot: boolean;
  impacts: number;
  pickups: number;
  driftBoosts: number;
  drawCalls: number;
  triangles: number;
  racers: DebugRacer[];
}

export interface PanameDebug {
  ready: boolean;
  state(): DebugState;
  /** Steps the simulation `seconds` forward without waiting for real time, then renders one frame. */
  advance(seconds: number): void;
  /** QA: merged into the player's input every tick (null clears it). */
  input(frame: Partial<InputFrame> | null): void;
  giveHeat(n: number): void;
  lookBack(on: boolean): void;
  turnAround(): void;
  parkNextToPed(): void;
  /** QA: where the nearest pedestrians stand (world x, y, z) and where the player is, nearest first. */
  /** QA: world position and heading of every racer (x, y, z, h), player included. */
  carSpots(): Array<[number, number, number, number]>;
  pedSpots(): { player: [number, number, number]; peds: Array<[number, number, number]> };
  setAutopilot(on: boolean): void;
  setCamera(mode: number): void;
  setNight(tod: TimeOfDay): void;
  setWeather(w: Weather): void;
  /** QA: put the camera anywhere (x, y, z) looking at (tx, ty, tz); pass null to hand it back to the race camera. */
  freeCam(pos: [number, number, number] | null, target?: [number, number, number]): void;
  startRace(opts: SetupOptions): void;
}

declare global {
  interface Window {
    __paname?: PanameDebug;
  }
}

const CAMERA_KEYS: StringKey[] = ['cam.chase', 'cam.far', 'cam.hood', 'cam.top'];
/** Grip multiplier on wet roads. */
const WET_GRIP = 0.82;
const RESULTS_DELAY_TICKS = 100;

async function loadTrack(name: string): Promise<Track> {
  try {
    const res = await fetch(new URL(`districts/${name}/track.json`, document.baseURI).href);
    if (res.ok) return new Track(parseTrack(await res.json()));
  } catch {
    /* fall through to the built-in test circuit */
  }
  if (name !== 'test') throw new Error(`Track "${name}" could not be loaded`);
  return new Track(parseTrack(buildTestTrack()));
}

async function loadTrackList(): Promise<TrackEntry[]> {
  try {
    const res = await fetch(new URL('districts/index.json', document.baseURI).href);
    if (res.ok) {
      const list = (await res.json()) as TrackEntry[];
      if (Array.isArray(list) && list.length > 0) return list;
    }
  } catch {
    /* fall through */
  }
  return [{ id: 'test', arrondissement: 0, names: { en: 'Test Circuit', fr: 'Circuit de test' } }];
}

/** Ids of hero landmarks that have a real model in models/landmarks (the rest use code-built stand-ins). */
async function loadLandmarkIndex(): Promise<Set<string>> {
  try {
    const res = await fetch(new URL('models/landmarks/index.json', document.baseURI).href);
    if (res.ok) return new Set((await res.json()) as string[]);
  } catch {
    /* none */
  }
  return new Set();
}

interface RacerView {
  visual: TukTukVisual;
  fx: VehicleFx | null;
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly atmosphere: Atmosphere;
  private readonly cameraRig: CameraRig;
  private readonly keyboard = new KeyboardInput();
  private readonly gamepad = new GamepadInput();
  private readonly touch = new TouchControls();
  private settingsPanel: SettingsPanel | null = null;
  private sawTouch = false;
  private readonly audio = new AudioEngine();
  private readonly input: InputFrame = makeInput();
  private readonly menus: Menus;

  private track!: Track;
  private race!: Race;
  private world!: TrackWorld;
  private districtWorld: DistrictWorld | null = null;
  private trackList: TrackEntry[] = [];
  private currentTrackId = '';
  private landmarkModels: ReadonlySet<string> = new Set();
  private trackToken = 0;
  private views: RacerView[] = [];
  private fleet: Fleet | null = null;
  private autopilot!: Autopilot;
  private liveries: LiveryInfo[] = [];
  private headlight: THREE.SpotLight | null = null;

  private ui: UiState = 'setup';
  private useAutopilot: boolean;
  private acc = 0;
  private lastNow = 0;
  private finishShowTick: number | null = null;

  private fpsFrames = 0;
  private fpsClock = 0;
  private fps = 0;
  private impacts = 0;
  private pickups = 0;
  private driftBoosts = 0;
  private readonly carPos = new THREE.Vector3();
  private rain: RainFx | null = null;
  private actors: Actors | null = null;
  private combatHud: CombatHud | null = null;
  private policeViews: TukTukVisual[] = [];
  private readonly fleetVisible: boolean[] = [];
  private baseRig: TukTukRig | null = null;
  private garage: Garage | null = null;
  private garageOpen = false;
  private shownVehicle = { id: 'tuktuk', paint: 'default_cobalt' };
  private strong = false;
  private raceOpts: SetupOptions | null = null;
  private awarded = false;
  private debugInput: Partial<InputFrame> | null = null;
  private debugLookBack = false;
  private readonly ndc = new THREE.Vector3();
  private free: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private weather: Weather = 'clear';
  private readonly groundSample = makeSample();

  constructor(
    private readonly cfg: GameConfig,
    private readonly hud: Hud,
  ) {
    const host = document.getElementById('app');
    if (!host) throw new Error('#app container is missing');
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: cfg.quality === 'high',
        powerPreference: 'high-performance',
      });
    } catch {
      throw new Error('This browser could not create a WebGL context. Try the latest Chrome with hardware acceleration enabled.');
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, cfg.quality === 'high' ? 2 : 1.25));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = cfg.quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // three 0.187 removed the soft variant and falls back to this, with a console warning
    host.appendChild(this.renderer.domElement);

    this.useAutopilot = cfg.autopilot;
    this.atmosphere = new Atmosphere(this.scene, this.renderer, cfg.quality);
    this.atmosphere.apply(cfg.timeOfDay);
    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight);
    this.cameraRig.setMode(cfg.camera);

    this.menus = new Menus({
      onStart: (o) => this.startRace(o),
      onResume: () => this.resume(),
      onRestart: () => this.startRace(this.menus.options),
      onOpenSetup: () => this.openSetup(),
      onAgain: () => this.startRace(this.menus.options),
      onTrackChange: (id) => void this.previewTrack(id),
      onOpenGarage: () => this.openGarage(),
    });

    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.ui === 'racing') this.pause();
    });
    this.keyboard.onAction((a) => this.onAction(a));
    this.gamepad.onAction((a) => this.onAction(a));
    this.touch.onPause(() => this.onAction('pause'));
    window.addEventListener('touchstart', () => {
      if (!this.sawTouch) {
        this.sawTouch = true;
        this.applyTouchMode();
      }
    }, { passive: true });
    this.settingsPanel = new SettingsPanel({
      onVolumes: () => this.audio.setVolumes(store.save.settings),
      onInput: () => this.applyTouchMode(),
      onClose: () => undefined,
    });
    document.getElementById('btnSettings')?.addEventListener('click', () => this.settingsPanel?.show());
    const credits = new CreditsPanel();
    document.getElementById('btnCredits')?.addEventListener('click', () => credits.show());
    mountAdSlot(document.getElementById('adslot'));
    document.getElementById('btnPauseSettings')?.addEventListener('click', () => this.settingsPanel?.show());
    this.applyTouchMode();
    onLangChange(() => this.onLanguageChanged());
  }

  async init(): Promise<void> {
    this.trackList = await loadTrackList();
    this.landmarkModels = await loadLandmarkIndex();
    this.menus.setTracks(this.trackList);
    await this.ensureTrack(this.resolveTrackId(this.cfg.track) ?? this.menus.options.track);
    this.menus.options = { ...this.menus.options, track: this.currentTrackId }; // the URL choice wins over the saved one
    this.menus.refreshLanguage();
    this.audio.setVolumes(store.save.settings);
    this.refreshProfile();

    const base = await loadTukTuk();
    const rigs = [base];
    for (let i = 1; i < 8; i++) rigs.push(cloneTukTuk(base));
    const styleRng = new Rng(2024);
    const playerSlot = 7; // the grid always has 7 rivals (slots 0-6) and the player in the last slot
    // Rivals share one instanced draw per part (see Fleet); only the player's car keeps the full animated model.
    const useFleet = base.source === 'glb';
    this.liveries = await loadLiveries();
    // three police cars share the instanced fleet with the rivals (livery cell 0, which no rival uses, is repainted white)
    const policeRigs = useFleet ? [0, 1, 2].map(() => cloneTukTuk(base)) : [];
    if (useFleet) {
      this.fleet = new Fleet(base, [...rigs.slice(0, playerSlot), ...policeRigs], this.cfg.quality === 'high');
      this.scene.add(this.fleet.group);
      await this.fleet.loadSheet(this.liveries);
      this.fleet.paintPolice(0);
      this.policeViews = policeRigs.map((rig) => {
        this.scene.add(rig.root);
        return new TukTukVisual(rig, null);
      });
    }
    this.garage = new Garage(
      {
        preview: (v, p) => this.showPlayerVehicle(v, p),
        liveryName: (id) => this.liveries.find((l) => l.id === id)?.name ?? id,
        toast: (text) => this.hud.toast(text, 1400),
        onClose: () => {
          this.garageOpen = false;
          this.free = null;
          this.refreshProfile();
          this.menus.showSetup();
        },
      },
      this.liveries.map((l) => l.id),
    );
    this.actors = new Actors(this.cfg.quality, 90, 8, await loadPedGeometries());
    this.scene.add(this.actors.group);
    this.combatHud = new CombatHud();
    this.views = rigs.map((rig, i) => {
      const isPlayer = i === playerSlot;
      const driver = isPlayer ? new Driver(PLAYER_STYLE) : useFleet ? null : new Driver(randomDriverStyle(styleRng));
      const visual = new TukTukVisual(rig, driver);
      this.scene.add(rig.root);
      const wantFx = isPlayer || this.cfg.quality === 'high';
      const fx = wantFx ? new VehicleFx(rig, isPlayer ? 180 : 50) : null;
      if (fx) this.scene.add(fx.group);
      return { visual, fx };
    });
    this.baseRig = base;
    if (useFleet) simplifyRig(this.views[playerSlot]!.visual.rig);

    if (this.cfg.quality === 'high') {
      const spot = new THREE.SpotLight(0xfff0c8, 0, 60, 0.5, 0.5, 1.2);
      spot.position.set(0, 1, 0.9);
      spot.target.position.set(0, 0.4, 14);
      const playerRig = this.views[playerSlot]!.visual.rig;
      playerRig.root.add(spot, spot.target);
      this.headlight = spot;
    }

    const wanted = new URLSearchParams(location.search).get('livery');
    if (wanted && this.liveries.some((l) => l.id === wanted)) this.shownVehicle = { id: 'tuktuk', paint: wanted };
    if (this.cfg.start) {
      this.menus.options = { ...this.menus.options, laps: this.cfg.laps, difficulty: this.cfg.difficulty, tod: this.cfg.timeOfDay, weather: this.cfg.weather, action: this.cfg.action, strong: this.cfg.strong };
    } else if (new URLSearchParams(location.search).has('tod') || new URLSearchParams(location.search).has('weather')) {
      this.menus.options = { ...this.menus.options, tod: this.cfg.timeOfDay, weather: this.cfg.weather };
    }

    {
      const sel = store.save;
      if (sel.vehicle !== 'tuktuk') await this.showPlayerVehicle(sel.vehicle, sel.paint[sel.vehicle] ?? vehicleDef(sel.vehicle)!.paints[0]!).catch(() => undefined);
      else this.shownVehicle = { id: 'tuktuk', paint: sel.paint['tuktuk'] ?? 'default_cobalt' };
    }
    this.installDebug();
    if (this.cfg.start) {
      await this.startRace(this.menus.options);
    } else {
      await this.openSetup();
    }
    this.hud.setCamera(t(CAMERA_KEYS[this.cameraRig.mode]!));
    this.renderFrame(0, 1);
    this.hud.hideLoading();
    if (this.cfg.help) this.hud.hideHelpSoon();
    else this.hud.hideHelp();
  }

  start(): void {
    this.lastNow = performance.now();
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------------ tracks

  private resolveTrackId(param: string | null): string | null {
    if (!param) return null;
    const exact = this.trackList.find((t) => t.id === param);
    if (exact) return exact.id;
    const n = Number(param);
    return Number.isFinite(n) ? (this.trackList.find((t) => t.arrondissement === n)?.id ?? null) : null;
  }

  /** Loads a track (and its baked district world) and swaps it into the scene. Safe against rapid repeated calls. */
  private async ensureTrack(id: string): Promise<void> {
    if (id === this.currentTrackId && this.track) return;
    const token = ++this.trackToken;
    this.hud.setTrackLoading(true);
    try {
      const track = await loadTrack(id);
      const aniso = this.renderer.capabilities.getMaxAnisotropy();
      const district = !!track.data.assets.world;
      const world = buildTrackWorld(track, this.cfg.quality, aniso, { district });
      const dw = district ? await loadDistrictWorld(track, id, this.cfg.quality, aniso, this.landmarkModels) : null;
      if (token !== this.trackToken) {
        world.dispose();
        dw?.dispose();
        return;
      }
      if (this.world) {
        this.scene.remove(this.world.group);
        this.world.dispose();
      }
      if (this.districtWorld) {
        this.scene.remove(this.districtWorld.group);
        this.districtWorld.dispose();
        this.districtWorld = null;
      }
      this.track = track;
      this.currentTrackId = id;
      this.world = world;
      this.scene.add(world.group);
      if (dw) {
        this.districtWorld = dw;
        this.scene.add(dw.group);
      }
      world.ground.visible = !dw?.terrain;
      this.autopilot = new Autopilot(track, { skill: 0.95, drift: 'tight' });
      this.hud.setOsmCredit(district);
      this.atmosphere.setViewScale(district ? (this.cfg.quality === 'low' ? 0.42 : 0.72) : 1);
      world.setWeather(this.atmosphere.rain, this.atmosphere.environment);
    } finally {
      if (token === this.trackToken) this.hud.setTrackLoading(false);
    }
  }

  /** Switches the grid preview behind the setup menu when a different track is chosen. */
  private async previewTrack(id: string): Promise<void> {
    await this.ensureTrack(id);
    if (this.ui === 'setup') await this.prepareRace(this.menus.options, this.cfg.seed);
  }

  // ------------------------------------------------------------------ weather

  /** Sky, fog, light, rain streaks and wet roads for a time of day and weather. */
  private applyAtmosphere(tod: TimeOfDay, weather: Weather): void {
    this.weather = weather;
    this.atmosphere.apply(tod, weather);
    if (!this.rain) {
      this.rain = new RainFx(this.cfg.quality);
      this.scene.add(this.rain.object);
    }
    this.rain.setActive(weather === 'rain');
    this.world.setWeather(this.atmosphere.rain, this.atmosphere.environment);
  }

  // ------------------------------------------------------------------ race lifecycle

  /** Builds a fresh race on the grid (cars parked, countdown not started) and dresses the cars. */
  private async prepareRace(opts: SetupOptions, seed: number): Promise<void> {
    this.race = new Race(this.track, { laps: opts.laps, difficulty: opts.difficulty, seed, combat: opts.action, playerTune: vehicleDef(store.save.vehicle)?.tune ?? { maxSpeed: 1, accel: 1, grip: 1, steer: 1 }, sim: { weatherGrip: opts.weather === 'rain' ? WET_GRIP : 1 } });
    this.strong = opts.strong;
    this.raceOpts = { ...opts };
    this.awarded = false;
    this.awardView = undefined;
    this.actors?.bind(this.race.systems, this.track);
    this.combatHud?.setTrack(this.track);
    this.combatHud?.setEnabled(opts.action);
    this.applyAtmosphere(opts.tod, opts.weather);
    this.finishShowTick = null;
    this.acc = 0;
    this.cameraRig.snap();
    this.hud.invalidate();
    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    if (this.liveries.length > 0) {
      const count = this.liveries.length;
      if (this.fleet) this.fleet.setLiveries([...this.race.racers.filter((r) => !r.isPlayer).map((r) => r.livery % count), 0, 0, 0]);
      await Promise.all(
        this.views.map((view, i) => {
          const racer = this.race.racers[i]!;
          if (!racer.isPlayer && this.fleet) return Promise.resolve();
          if (racer.isPlayer) return this.applyPlayerLook(view.visual.rig, this.shownVehicle.id, this.shownVehicle.paint, aniso);
          return applyLivery(view.visual.rig, this.liveries[racer.livery % count]!, aniso, 1024);
        }),
      );
    }
    this.renderFrame(0, 1);
  }

  private async startRace(opts: SetupOptions): Promise<void> {
    this.menus.options = { ...opts };
    this.menus.hideSetup();
    this.menus.hideFinish();
    this.menus.hidePause();
    await this.ensureTrack(opts.track || this.currentTrackId);
    const seed = this.cfg.start && !this.restarted ? this.cfg.seed : this.randomSeed();
    this.restarted = true;
    await this.prepareRace(opts, seed);
    this.ui = 'racing';
    this.lastNow = performance.now();
  }

  private restarted = false;

  private randomSeed(): number {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] ?? 1;
  }

  private async openSetup(): Promise<void> {
    this.menus.hidePause();
    this.menus.hideFinish();
    this.ui = 'setup';
    await this.ensureTrack(this.menus.options.track || this.currentTrackId);
    await this.prepareRace(this.menus.options, this.cfg.seed);
    this.refreshProfile();
    this.menus.showSetup();
  }

  private pause(): void {
    if (this.ui !== 'racing') return;
    this.ui = 'paused';
    this.menus.showPause();
  }

  private resume(): void {
    if (this.ui !== 'paused') return;
    this.ui = 'racing';
    this.menus.hidePause();
    this.lastNow = performance.now();
  }

  /** Today's challenge for this installation's track list. */
  private todaysChallenge(): Challenge {
    return dailyChallenge(store.today(), this.trackList.filter((t2) => t2.arrondissement > 0).map((t2) => t2.id));
  }

  private trackName(id: string): string {
    return this.trackList.find((x) => x.id === id)?.names[getLang()] ?? id;
  }

  private dailyText(c: Challenge): string {
    const track = this.trackName(c.track);
    switch (c.kind) {
      case 'ko':
        return t('daily.ko', { n: c.target });
      case 'podium':
        return t('daily.podium', { track });
      case 'rainFinish':
        return t('daily.rainFinish', { n: c.target });
      case 'hardFinish':
        return t('daily.hardFinish', { n: c.target });
      case 'quickLap':
        return t('daily.quickLap', { n: c.target, track });
    }
  }

  /** Points balance and today's challenge on the setup card. */
  private refreshProfile(): void {
    const c = this.todaysChallenge();
    const d = store.save.daily;
    const done = d.date === c.date && d.done;
    this.menus.setProfile(store.save.points, {
      text: this.dailyText(c),
      reward: t('daily.reward', { n: c.reward }),
      done,
      streak: d.streak > 1 ? t('daily.streak', { n: d.streak }) : '',
    });
  }

  private awardView: FinishData['award'] | undefined;

  /** Pays out a finished race once: points, stats, best lap, the daily challenge. Must run before `finishAll()`. */
  private settleRace(): void {
    const race = this.race;
    const opts = this.raceOpts;
    if (this.awarded || !opts) return;
    this.awarded = true;
    const you = race.standings().find((s) => s.racer.isPlayer)!;
    const result: RaceResult = {
      track: this.currentTrackId,
      position: you.position,
      racers: race.racers.length,
      difficulty: opts.difficulty,
      weather: opts.weather,
      action: opts.action,
      laps: race.totalLaps,
      kos: race.systems.kos,
      busts: race.systems.busts,
      bestLap: race.playerRacer.bestLap,
      time: race.finishTime(race.playerIndex) ?? race.time,
    };
    const award = applyRace(store.save, result, scoreRace(store.save, result));
    const daily = applyDaily(store.save, this.todaysChallenge(), result);
    store.commit();
    const lines = award.lines.map((l) => ({ label: t(`award.${l.key}` as StringKey), points: l.points }));
    if (daily > 0) lines.push({ label: t('award.daily'), points: daily, daily: true } as (typeof lines)[number]);
    this.awardView = { lines, total: award.total + daily, balance: store.save.points };
  }

  private showResults(): void {
    this.settleRace();
    this.race.finishAll();
    this.finishShowTick = null;
    this.ui = 'finished';
    this.menus.showFinish(this.buildFinish);
  }

  private readonly buildFinish = (): FinishData => {
    const race = this.race;
    const st = race.standings();
    const you = st.find((s) => s.racer.isPlayer)!;
    return {
      ...(this.awardView ? { award: this.awardView } : {}),
      headline: you.position === 1 ? t('finish.victory') : t('finish.you', { pos: ordinal(you.position) }),
      rows: st.map((s) => {
        const time = race.finishTime(s.racer.index);
        return {
          pos: s.position,
          name: s.racer.isPlayer ? t('finish.youName') : s.racer.name,
          you: s.racer.isPlayer,
          time: time === null ? t('finish.dnf') : formatTime(time),
          best: s.racer.bestLap === null ? '--' : formatTime(s.racer.bestLap),
        };
      }),
    };
  };

  // ------------------------------------------------------------------ loop

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, (now - this.lastNow) / 1000);
    this.lastNow = now;

    this.fpsFrames++;
    this.fpsClock += dt;
    if (this.fpsClock >= 0.5) {
      this.fps = this.fpsFrames / this.fpsClock;
      this.fpsFrames = 0;
      this.fpsClock = 0;
      this.hud.setFps(`${this.fps.toFixed(0)} FPS · ${this.cfg.quality.toUpperCase()}`);
    }

    const running = this.ui === 'racing';
    if (running) {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= SIM_DT && steps < 6 && this.ui === 'racing') {
        this.stepSim();
        this.acc -= SIM_DT;
        steps++;
      }
      if (steps === 6) this.acc = 0;
    }
    this.renderFrame(running ? dt : 0, running ? this.acc / SIM_DT : 1);
  };

  private stepSim(): void {
    const race = this.race;
    if (this.useAutopilot) this.autopilot.drive(race.player, this.input);
    else {
      this.keyboard.sample(this.input);
      this.touch.sample(this.input);
      if (this.gamepad.sample(this.input) && this.gamepad.used && this.touch.visible && store.save.settings.touchControls === 'auto') this.applyTouchMode();
    }
    if (this.debugInput) Object.assign(this.input, this.debugInput);
    race.step(this.input);
    for (const e of race.drainEvents()) this.onRaceEvent(e);
    this.onSystemEvents(race.systems.drainEvents());
    if (this.finishShowTick !== null && race.sim.tick >= this.finishShowTick) this.showResults();
  }

  /** Sounds, animations and the HUD react to what the combat systems did this tick. */
  private onSystemEvents(events: SystemEvent[]): void {
    if (events.length === 0) return;
    this.combatHud?.handleEvents(events, this.strong, (text, ms) => this.hud.toast(text, ms));
    const me = this.views[this.race.playerIndex]?.visual;
    for (const e of events) {
      switch (e.type) {
        case 'punch':
        case 'kick':
          me?.strike(e.type, e.a >= 0 ? 1 : -1);
          this.audio.play(e.type);
          break;
        case 'shot':
          this.audio.play('shot');
          break;
        case 'rocket':
          this.audio.play('rocket');
          break;
        case 'boom':
          this.actors?.addBoom(e.x, e.z);
          this.audio.play('boom');
          break;
        case 'ko':
        case 'bonk':
          this.audio.play('ko');
          this.gamepad.rumble(0.5, 90);
          break;
        case 'busted':
          this.audio.play('busted');
          break;
        case 'crate':
        case 'dry':
        case 'swap':
          this.audio.play(e.type);
          break;
        default:
          break;
      }
    }
  }

  private onRaceEvent(e: RaceEvent): void {
    const race = this.race;
    switch (e.type) {
      case 'countdown':
        this.hud.countdown(String(e.value));
        this.audio.beep(440);
        return;
      case 'go':
        this.hud.countdown(t('count.go'), true);
        this.audio.beep(880, 0.45, 0.26);
        return;
      default:
        break;
    }
    if (e.racer !== race.playerIndex) return;
    switch (e.type) {
      case 'impact':
        this.impacts++;
        if (!store.save.settings.reduceMotion) this.cameraRig.addShake(Math.min(1, e.value / 14));
        this.audio.play('impact', e.value / 10);
        this.gamepad.rumble(Math.min(1, e.value / 12));
        break;
      case 'pickup':
        this.pickups++;
        this.audio.play('pickup');
        this.hud.toast(t('toast.nitro'));
        break;
      case 'driftBoost':
        this.driftBoosts++;
        this.hud.toast(t('toast.drift', { n: '▮'.repeat(e.value) }));
        break;
      case 'lap': {
        const lapTime = race.playerRacer.lapTimes[race.playerRacer.lapTimes.length - 1] ?? 0;
        if (e.value >= race.totalLaps) break;
        if (e.value === race.totalLaps - 1) this.hud.toast(t('toast.finalLap'), 1800);
        else this.hud.toast(t('toast.lap', { n: e.value, time: lapTime.toFixed(1) }));
        break;
      }
      case 'finish':
        this.hud.toast(t('toast.finish'), 2200);
        this.finishShowTick = race.sim.tick + RESULTS_DELAY_TICKS;
        break;
      default:
        break;
    }
  }

  private renderFrame(dt: number, alpha: number): void {
    const race = this.race;
    const vs = race.sim.vehicles;
    const night = this.atmosphere.lights;
    const roadLift = this.districtWorld ? DISTRICT_ROAD_Y : 0;
    const cl = this.track.centerline;
    for (let i = 0; i < this.views.length; i++) {
      const view = this.views[i]!;
      const v = vs[i];
      view.visual.rig.root.visible = v !== undefined;
      if (!v) continue;
      cl.at(v.s, this.groundSample);
      const groundY = this.groundSample.y + roadLift;
      view.visual.update(v, alpha, dt, night, groundY, Math.atan(this.groundSample.slope * Math.cos(v.h - this.groundSample.h)));
      view.fx?.update(v, dt);
    }
    const systems = race.systems;
    const nRivals = race.racers.length - 1;
    for (let j = 0; j < nRivals + 3; j++) this.fleetVisible[j] = j < nRivals;
    const policeFlags: boolean[] = [];
    this.policeViews.forEach((pv, k) => {
      const pc = systems.police[k];
      const on = !!pc && pc.active;
      this.fleetVisible[nRivals + k] = on;
      policeFlags.push(on);
      if (on) {
        cl.at(pc.v.s, this.groundSample);
        pv.update(pc.v, alpha, dt, night, this.groundSample.y + roadLift, Math.atan(this.groundSample.slope * Math.cos(pc.v.h - this.groundSample.h)));
      }
    });
    this.fleet?.update(this.fleetVisible);
    const pi = race.playerIndex;
    const pv = vs[pi]!;
    const playerView = this.views[pi]!;
    cl.at(pv.s, this.groundSample);
    this.carPos.set(pv.px + (pv.x - pv.px) * alpha, this.groundSample.y + roadLift, pv.pz + (pv.z - pv.pz) * alpha);
    const heading = lerpAngle(pv.ph, pv.h, alpha);
    this.cameraRig.lookBack = this.keyboard.lookBack || this.debugLookBack;
    this.cameraRig.update(pv, this.carPos, heading, playerView.visual.rig, Math.max(dt, 0.0001));
    if (this.garageOpen) {
      // slow turntable around the player's car while the garage is open
      const a = performance.now() / 4200;
      this.cameraRig.camera.position.set(this.carPos.x + Math.sin(a) * 5.6, this.carPos.y + 2.1, this.carPos.z + Math.cos(a) * 5.6);
      this.cameraRig.camera.lookAt(this.carPos.x, this.carPos.y + 0.7, this.carPos.z);
    } else if (this.free) {
      this.cameraRig.camera.position.copy(this.free.pos);
      this.cameraRig.camera.lookAt(this.free.target);
    }
    this.atmosphere.follow(this.cameraRig.camera.position, this.carPos);
    this.world.update(performance.now() / 1000, race.sim, night);
    this.rain?.update(performance.now() / 1000, this.cameraRig.camera.position);
    this.districtWorld?.update(night, this.cameraRig.camera.position);
    if (this.headlight) this.headlight.intensity = night > 0.5 ? 90 : 0;

    const now = performance.now() / 1000;
    if (this.actors) {
      const pys = cl.at(race.player.s, this.groundSample).y + roadLift;
      this.actors.update(systems, now, dt, roadLift, systems.police.filter((p) => p.active).map((p) => p.v).concat(vs.filter((_, i) => i !== race.playerIndex)), pys);
      this.actors.updateSirens(this.policeViews.map((p) => p.rig.root), policeFlags, now);
      this.combatHud?.update(systems, race.player, vs, (x, y, z) => this.toScreen(x, y, z), pys, dt, now);
    }
    this.updateAudio(systems);
    this.updateHud();
    this.renderer.render(this.scene, this.cameraRig.camera);
  }

  /** Touch buttons: on a touch device (or when forced), hidden once a gamepad has been used. */
  private applyTouchMode(): void {
    const mode = store.save.settings.touchControls;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const on = mode === 'on' || (mode === 'auto' && (coarse || this.sawTouch) && !this.gamepad.used);
    this.touch.setVisible(on);
  }

  private musicWasOn = false;

  /** Engine, tyres, wind, rain, siren follow the car; music plays while racing; the graph sleeps when paused or hidden. */
  private updateAudio(systems: Race['systems']): void {
    const racing = this.ui === 'racing';
    const p = this.race.player;
    let siren = 0;
    for (const pc of systems.police) {
      if (!pc.active) continue;
      siren = Math.max(siren, Math.max(0, 1 - Math.hypot(pc.v.x - p.x, pc.v.z - p.z) / 120));
    }
    this.audio.tick({
      running: racing,
      speed: Math.max(0, p.u),
      throttle: this.input.throttle,
      drifting: p.drifting,
      slip: Math.min(1, Math.abs(p.slip) / 0.6),
      raining: this.weather === 'rain',
      siren,
      kind: this.shownVehicle.id === 'tuktuk' ? 'tuktuk' : 'toy',
    });
    if (racing !== this.musicWasOn) {
      this.musicWasOn = racing;
      if (racing) this.audio.startMusic();
      else this.audio.stopMusic();
    }
    this.audio.suspend(this.ui === 'paused' || document.hidden);
  }

  private updateHud(): void {
    const race = this.race;
    const pi = race.playerIndex;
    const st = race.standings();
    const me = st.find((s) => s.racer.index === pi)!;
    const lapNo = Math.min(race.totalLaps, race.lapsDone(pi) + 1);
    const best = race.playerRacer.bestLap;
    this.hud.setSpeed(race.player);
    this.hud.setLap(
      `${t('hud.lap')} ${lapNo}/${race.totalLaps}`,
      formatTime(race.currentLapTime(pi)),
      `${t('hud.best')} ${best === null ? '--' : formatTime(best)}`,
    );
    this.hud.setPosition(ordinal(me.position), `/${race.racers.length}`);
    const rows: StandingRow[] = st.map((s) => ({
      pos: s.position,
      name: s.racer.isPlayer ? t('finish.youName') : s.racer.name,
      gap: s.position === 1 ? '' : `+${s.gap.toFixed(1)}`,
      you: s.racer.isPlayer,
    }));
    this.hud.setStandings(rows);
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.cameraRig.resize(w / h);
  }

  private toScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    this.ndc.set(x, y, z).project(this.cameraRig.camera);
    return { x: (this.ndc.x * 0.5 + 0.5) * window.innerWidth, y: (-this.ndc.y * 0.5 + 0.5) * window.innerHeight, visible: this.ndc.z < 1 && Math.abs(this.ndc.x) < 1.1 && Math.abs(this.ndc.y) < 1.1 };
  }

  private openGarage(): void {
    if (!this.garage) return;
    this.menus.hideSetup();
    this.garageOpen = true;
    this.garage.show();
  }

  private onLanguageChanged(): void {
    this.combatHud?.invalidate();
    this.garage?.render();
    if (this.trackList.length > 0) this.refreshProfile();
    this.hud.refreshLangButtons();
    this.hud.invalidate();
    this.menus.refreshLanguage();
    this.hud.setCamera(t(CAMERA_KEYS[this.cameraRig.mode]!));
    if (this.views.length > 0) this.updateHud();
  }

  // --------------------------------------------------------------- actions

  private onAction(a: Action): void {
    this.audio.unlock();
    if (a === 'pause') {
      if (this.ui === 'racing') this.pause();
      else if (this.ui === 'paused') this.resume();
      return;
    }
    if (a === 'mute') {
      this.audio.setMuted(!this.audio.muted);
      this.hud.toast(t(this.audio.muted ? 'toast.muted' : 'toast.sound'), 900);
      return;
    }
    if (a === 'stats') {
      this.hud.statsVisible = !this.hud.statsVisible;
      return;
    }
    if (this.ui !== 'racing') return;
    this.hud.hideHelp();
    switch (a) {
      case 'camera': {
        this.cameraRig.cycle();
        const name = t(CAMERA_KEYS[this.cameraRig.mode]!);
        this.hud.setCamera(name);
        this.hud.toast(name, 900);
        break;
      }
      case 'reset':
        this.race.sim.resetToRoad(this.race.player);
        this.hud.toast(t('toast.reset'), 1000);
        break;
      case 'horn':
        this.audio.horn();
        break;
      case 'livery':
        void this.nextLivery();
        break;
      case 'autopilot':
        if (this.cfg.debug) {
          this.useAutopilot = !this.useAutopilot;
          this.hud.toast(t(this.useAutopilot ? 'toast.autopilotOn' : 'toast.autopilotOff'), 900);
        }
        break;
      default:
        break;
    }
  }

  /** The L key: next paint you own for the car you are driving. */
  private async nextLivery(): Promise<void> {
    const save = store.save;
    const def = vehicleDef(save.vehicle);
    if (!def) return;
    const owned = def.paints.filter((p) => ownsPaint(save, def.id, p));
    const cur = save.paint[def.id] ?? def.paints[0]!;
    const next = owned[(owned.indexOf(cur) + 1) % owned.length]!;
    if (selectVehicle(save, def.id, next)) store.commit();
    await this.showPlayerVehicle(def.id, next);
    this.hud.toast((def.id === 'tuktuk' ? (this.liveries.find((l) => l.id === next)?.name ?? next) : next).toUpperCase(), 1100);
  }

  /** Paint (toy racer) or livery atlas (tuk-tuk) for the player's rig. */
  private async applyPlayerLook(rig: TukTukRig, vehicle: string, paint: string, aniso: number): Promise<void> {
    if (rig.paint) {
      applyPaint(rig, toyPaintHex(paint));
      return;
    }
    if (vehicle !== 'tuktuk' || this.liveries.length === 0) return;
    const l = this.liveries.find((x) => x.id === paint) ?? this.liveries[0]!;
    await applyLivery(rig, l, aniso, 2048);
  }

  /** Swaps the player's car for another vehicle and paint (garage preview and the saved choice). */
  private async showPlayerVehicle(vehicle: string, paint: string): Promise<void> {
    const slot = this.race?.playerIndex ?? 7;
    const old = this.views[slot];
    if (!old) return;
    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    if (this.shownVehicle.id === vehicle) {
      this.shownVehicle = { id: vehicle, paint };
      await this.applyPlayerLook(old.visual.rig, vehicle, paint, aniso);
      return;
    }
    let rig: TukTukRig;
    let driver: Driver | null = null;
    if (vehicle === 'tuktuk') {
      if (!this.baseRig) return;
      rig = cloneTukTuk(this.baseRig);
      driver = new Driver(PLAYER_STYLE);
    } else {
      rig = await loadVehicle(vehicle);
    }
    const visual = new TukTukVisual(rig, driver);
    this.scene.add(rig.root);
    const fx = new VehicleFx(rig, 180);
    this.scene.add(fx.group);
    this.scene.remove(old.visual.rig.root);
    if (old.fx) this.scene.remove(old.fx.group);
    if (this.headlight) {
      this.headlight.removeFromParent();
      this.headlight.target.removeFromParent();
      rig.root.add(this.headlight, this.headlight.target);
    }
    this.views[slot] = { visual, fx };
    if (vehicle === 'tuktuk' && this.fleet) simplifyRig(rig);
    this.shownVehicle = { id: vehicle, paint };
    await this.applyPlayerLook(rig, vehicle, paint, aniso);
    this.cameraRig.snap();
  }

  // ----------------------------------------------------------------- debug

  private installDebug(): void {
    if (!this.cfg.debug) return;
    const self = this;
    window.__paname = {
      ready: true,
      state(): DebugState {
        const race = self.race;
        const pi = race.playerIndex;
        const v = race.player;
        const st = race.standings();
        return {
          ui: self.ui,
          track: self.currentTrackId,
          phase: race.phase,
          tick: race.sim.tick,
          laps: race.lapsDone(pi),
          totalLaps: race.totalLaps,
          lapTime: race.currentLapTime(pi),
          bestLap: race.playerRacer.bestLap,
          position: st.find((s) => s.racer.index === pi)!.position,
          raceTime: race.time,
          progress: v.progress,
          s: v.s,
          lat: v.lat,
          y: self.track.centerline.at(v.s, makeSample()).y,
          vehicle: self.shownVehicle.id,
          combat: {
            enabled: race.cfg.combat,
            peds: race.systems.peds.length,
            pedsKo: race.systems.knockedOut,
            kos: race.systems.kos,
            ammo: race.systems.ammo,
            rockets: race.systems.rockets,
            weapon: race.systems.weapon,
            heat: race.systems.heat,
            stars: race.systems.stars,
            police: race.systems.activePolice.length,
            wrongWay: race.systems.wrongWay,
            crates: race.systems.crates.length,
          },
          speedKmh: v.u * 3.6,
          nitro: v.nitro,
          driftCharge: v.driftCharge,
          drifting: v.drifting,
          camera: t(CAMERA_KEYS[self.cameraRig.mode]!),
          quality: self.cfg.quality,
          model: self.views[pi]!.visual.rig.source,
          lang: getLang(),
          fps: self.fps,
          autopilot: self.useAutopilot,
          impacts: self.impacts,
          pickups: self.pickups,
          driftBoosts: self.driftBoosts,
          drawCalls: self.renderer.info.render.calls,
          triangles: self.renderer.info.render.triangles,
          racers: st.map((s) => ({
            name: s.racer.isPlayer ? 'YOU' : s.racer.name,
            position: s.position,
            finished: s.finished,
            time: race.finishTime(s.racer.index),
            laps: race.lapsDone(s.racer.index),
          })),
        };
      },
      advance(seconds: number): void {
        const n = Math.round(seconds / SIM_DT);
        for (let i = 0; i < n && self.ui === 'racing'; i++) self.stepSim();
        self.cameraRig.snap();
        self.renderFrame(SIM_DT, 1);
      },
      setAutopilot(on: boolean): void {
        self.useAutopilot = on;
      },
      input(frame: Partial<InputFrame> | null): void {
        self.debugInput = frame;
      },
      turnAround(): void {
        // QA: face the player against the traffic and roll that way
        const p = self.race.player;
        const h = self.track.centerline.h[p.segIndex]! + Math.PI;
        p.h = p.ph = h;
        p.vx = Math.sin(h) * 14;
        p.vz = Math.cos(h) * 14;
        p.u = 14;
      },
      lookBack(on: boolean): void {
        self.debugLookBack = on;
      },
      giveHeat(n: number): void {
        self.race.systems.heat = n;
      },
      carSpots(): Array<[number, number, number, number]> {
        const cl = self.track.centerline;
        const tmp = makeSample();
        return self.race.sim.vehicles.map((v): [number, number, number, number] => [v.x, cl.at(v.s, tmp).y + 0.14, v.z, v.h]);
      },
      pedSpots(): { player: [number, number, number]; peds: Array<[number, number, number]> } {
        const race = self.race;
        const cl = self.track.centerline;
        const tmp = makeSample();
        const pl = race.player;
        const peds = race.systems.peds
          .map((q) => ({ q, d: (q.x - pl.x) ** 2 + (q.z - pl.z) ** 2 }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 12)
          .map(({ q }): [number, number, number] => [q.x, cl.at(q.s, tmp).y + 0.14, q.z]);
        return { player: [pl.x, cl.at(pl.s, tmp).y + 0.14, pl.z], peds };
      },
      parkNextToPed(): void {
        // QA: put the player on the road beside the next standing pedestrian, facing along the track, at rest
        const race = self.race;
        const p = race.player;
        const cl = self.track.centerline;
        const tmp = makeSample();
        const ped = race.systems.peds
          .filter((q) => q.state === 'walk')
          .sort((a, b) => ((a.s - p.s + cl.length) % cl.length) - ((b.s - p.s + cl.length) % cl.length))
          .find((q) => (q.s - p.s + cl.length) % cl.length > 25);
        if (!ped) return;
        cl.at(ped.s, tmp);
        const side = ped.lat >= 0 ? 1 : -1;
        const lat = side * (Math.abs(ped.lat) - 3.0);
        p.x = p.px = tmp.x - Math.cos(tmp.h) * lat;
        p.z = p.pz = tmp.z + Math.sin(tmp.h) * lat;
        p.h = p.ph = tmp.h;
        p.vx = p.vz = 0;
        p.u = 0;
      },
      setCamera(mode: number): void {
        self.cameraRig.setMode(mode);
        self.hud.setCamera(t(CAMERA_KEYS[self.cameraRig.mode]!));
      },
      setNight(tod: TimeOfDay): void {
        self.applyAtmosphere(tod, self.weather);
      },
      setWeather(w: Weather): void {
        self.applyAtmosphere(self.atmosphere.timeOfDay, w);
      },
      freeCam(pos, target = [0, 0, 0]): void {
        self.free = pos ? { pos: new THREE.Vector3(...pos), target: new THREE.Vector3(...target) } : null;
      },
      startRace(opts: SetupOptions): void {
        void self.startRace(opts);
      },
    };
    // `ready` is flipped by init() once the first race is on the grid
    window.__paname.ready = false;
    window.addEventListener('paname:ready', () => {
      if (window.__paname) window.__paname.ready = true;
    });
  }

  /** Called by main once everything is on screen (used by tests to know the game is interactive). */
  announceReady(): void {
    window.dispatchEvent(new Event('paname:ready'));
  }
}
