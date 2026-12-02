import * as THREE from 'three';
import {
  Autopilot,
  carParams,
  carSpec,
  DEFAULT_CAR,
  PAINT_HEX,
  PLAYER_CARS,
  POLICE_CARS,
  Race,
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
  placeVehicle,
  scoreRace,
  selectVehicle,
  vehicleDef,
  type Challenge,
  type RaceResult,
  type SystemEvent,
  parseTrack,
  type InputFrame,
  type RaceEvent,
  type VehicleState,
} from '@paname/shared';
import { AudioEngine } from './audio/engine';
import type { GameConfig, TimeOfDay, Weather } from './core/config';
import { RainFx } from './render/rain';
import { Actors } from './render/actors';
import { Mounted } from './render/mounted';
import { loadPedGeometries } from './world/props';
import { CreditsPanel } from './ui/credits';
import { mountAdSlot } from './ui/adSlot';
import { CombatHud } from './ui/combatHud';
import { store } from './meta/store';
import { getLang, onLangChange, ordinal, t, type StringKey } from './i18n/i18n';
import { KeyboardInput, type Action } from './input/keyboard';
import { ControlsGuide, controlsSeen, nextHintAllowed } from './ui/controlsGuide';
import { FlyCam } from './render/flyCam';
import { Atmosphere } from './render/atmosphere';
import { CameraRig } from './render/cameraRig';
import { formatTime, type Hud, type StandingRow } from './ui/hud';
import { Menus, type FinishData, type SetupOptions, type TrackEntry } from './ui/menus';
import { VehicleFx } from './vehicle/effects';
import { applyPaint, CarVisual, loadCar, loadCarIndex, rivalRoster, type CarRig } from './vehicle/car';
import { Garage } from './ui/garage';
import { SettingsPanel } from './ui/settings';
import { GamepadInput } from './input/gamepad';
import { TouchControls } from './input/touch';
import { buildTrackWorld, DISTRICT_ROAD_Y, type TrackWorld } from './world/trackWorld';
import { loadDistrictWorld, type DistrictWorld } from './world/districtWorld';
import { loadCityWorld } from './world/cityWorld';
import { MotionFx, prefersReducedMotion } from './ui/motion';
import { INTRO_SECONDS, introPose, landmarkNear, LANDMARK_NAMES } from './ui/motionMath';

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
  /** Where the player is (world x, z, heading) and whether the game is in free roam. */
  pos: { x: number; z: number; h: number };
  roam: boolean;
  /** The motion graphics: speed-line level, boost glow, whether the title card and the descent are playing, the landmark banner text. */
  fx: { level: number; boost: number; title: boolean; banner: string | null; intro: boolean };
  /** Streaming read-out of a city map (null elsewhere). */
  city: { loaded: number; inFlight: number; queued: number; triangles: number; walls: number } | null;
  /** The player's current vehicle id. */
  vehicle: string;
  /** Phase 5 systems. */
  combat: { enabled: boolean; peds: number; pedsKo: number; kos: number; ammo: number; rounds: number; armor: number; rockets: number; weapon: string; heat: number; stars: number; police: number; mounted: number; wrongWay: boolean; crates: number };
  speedKmh: number;
  nitro: number;
  driftCharge: number;
  drifting: boolean;
  camera: string;
  quality: string;
  model: 'glb' | 'placeholder';
  /** Car ids of the rivals on the grid and the wheelie angle of the player's car (radians). */
  rivalCars: string[];
  wheelie: number;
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
  /** QA: choose the player's car (owned for the test) and build a fresh race with it. */
  setCar(id: string): Promise<void>;
  lookBack(on: boolean): void;
  turnAround(): void;
  parkNextToPed(): void;
  /** QA: where the nearest pedestrians stand (world x, y, z) and where the player is, nearest first. */
  /** QA: world position and heading of every racer (x, y, z, h), player included. */
  carSpots(): Array<[number, number, number, number]>;
  pedSpots(): { player: [number, number, number]; peds: Array<[number, number, number]> };
  setAutopilot(on: boolean): void;
  /** QA: where the patrol cars and the mounted officers are (x, y, z, heading). */
  copSpots(): { police: Array<[number, number, number, number]>; mounted: Array<[number, number, number, number]> };
  /**
   * QA: ground truth for "is the road covered?". Casts a ray straight down at the middle and both edges of the road every `stepM` metres
   * and lists every scenery surface above the car's wheels (name, height). Empty means nothing hides the road.
   */
  /** QA: what the composed street is doing (officer poses, scooter, browsers), or null on a district without one. */
  streetState(): ReturnType<NonNullable<DistrictWorld['street']>['state']> | null;
  lapProbe(stepM?: number): Array<{ s: number; off: number; carY: number; hits: Array<[string, number, number, string]> }>;
  setCamera(mode: number): void;
  setNight(tod: TimeOfDay): void;
  setWeather(w: Weather): void;
  /** QA: put the camera anywhere (x, y, z) looking at (tx, ty, tz); pass null to hand it back to the race camera. */
  freeCam(pos: [number, number, number] | null, target?: [number, number, number]): void;
  startRace(opts: SetupOptions): void;
  /** QA: start free roam in Paris (the default start unless a spawn index is given) and resolve when the car is on the road. */
  startRoam(spawn?: number): Promise<void>;
  /** QA: put the player's car anywhere (world x, z, heading), at rest, after loading the map around it. */
  teleport(x: number, z: number, h: number): Promise<void>;
  /** QA: the surface height the car would drive at (x, z). */
  groundAt(x: number, z: number): number;
  /** QA: [name, visible, drawable count] for each top-level object of the scene. */
  sceneStats(): Array<[string, boolean, number]>;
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
/** The map a free-roam game plays on. */
const ROAM_WORLD = 'world-paris';
/** A race route through the city (world-paris-gp, world-paris-seine): a track on a world map, not the free-roam map itself. */
const isRouteId = (id: string): boolean => id.startsWith('world-') && id !== ROAM_WORLD && id !== 'world-centre';
/** A car's tyres sit this far above the road strip's surface (m). */
const ROAM_LIFT = 0.05;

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
  visual: CarVisual;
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
  private guide!: ControlsGuide;
  private sawTouch = false;
  private readonly audio = new AudioEngine();
  /** The sound engine, shared with the studio splash so a key press that starts the ident unlocks it for the whole game. */
  get studioAudio(): AudioEngine {
    return this.audio;
  }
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
  private autopilot!: Autopilot;
  private carIndex: ReadonlySet<string> = new Set();
  private mounted: Mounted | null = null;
  private readonly muzzle = new THREE.Vector3();
  private gunShots = 0;
  private stuckTicks = 0;
  private pingCd = 0;
  private hitFlash = 0;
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
  private readonly streetHooks = {
    say: (x: number, z: number, fr: string, en: string, police: boolean): void => this.combatHud?.say(x, z, { fr, en }, police),
    whistle: (): void => this.audio.whistle(),
  };
  private policeViews: CarVisual[] = [];
  private garage: Garage | null = null;
  private garageOpen = false;
  private shownVehicle = { id: DEFAULT_CAR as string, paint: PLAYER_CARS[0]!.paints[0]![0] as string };
  private strong = false;
  private raceOpts: SetupOptions | null = null;
  private awarded = false;
  private debugInput: Partial<InputFrame> | null = null;
  private debugLookBack = false;
  private readonly ndc = new THREE.Vector3();
  private free: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private flyCam: FlyCam | null = null;
  /** Free roam: one car on the open map, no race. */
  private roam = false;
  /** Which slot of `views` is the player's car (the grid slot in a race, 0 in free roam). */
  private playerSlot = 7;
  private roamY = 0;
  private roamSnap = true;
  private roamHeld = false;
  private roamSafe: Array<{ x: number; z: number; h: number }> = [];
  private roamSpawn = { x: 0, z: 0, h: 0 };
  private readonly surf = { y: 0, pitch: 0 };
  private fx!: MotionFx;
  /** The camera's descent from the aerial view onto the chase camera when a drive starts. */
  private intro: { t: number; from: THREE.Vector3 } | null = null;
  private readonly introOut = { pos: { x: 0, y: 0, z: 0 }, look: { x: 0, y: 0, z: 0 }, fov: 62 };
  private readonly shownLandmarks = new Set<string>();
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
      onStart: async (o) => {
        await this.firstRaceGuide();
        await this.startRace(o);
      },
      onResume: () => this.resume(),
      onRestart: () => (this.roam ? this.startRoam() : this.startRace(this.menus.options)),
      onOpenSetup: () => this.openSetup(),
      onAgain: () => this.startRace(this.menus.options),
      onTrackChange: (id) => {
        if (this.cfg.classic) void this.previewTrack(id); // the stage screen shows Paris whatever route is picked
      },
      onOpenGarage: () => this.openGarage(),
      onRoam: () => void this.startRoam(),
      onSpawn: (label) => void this.previewSpawn(label),
    });

    this.fx = new MotionFx();
    this.guide = new ControlsGuide({ touchVisible: () => this.touch.visible, padConnected: () => this.gamepad.connected });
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
      onControls: () => this.openControls(),
    });
    document.getElementById('btnSettings')?.addEventListener('click', () => this.settingsPanel?.show());
    for (const id of ['btnControls', 'btnPauseControls', 'btnHelp']) document.getElementById(id)?.addEventListener('click', () => this.openControls());
    const labelHelp = (): void => {
      const b = document.getElementById('btnHelp');
      if (b) {
        b.title = `${t('guide.open')} (${this.guide.keys('controls')})`;
        b.setAttribute('aria-label', t('guide.open'));
      }
    };
    labelHelp();
    onLangChange(labelHelp);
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
    // the default game is the single Paris stage; the classic arrondissement routes are reached with ?classic=1 or a ?track= id
    await this.ensureTrack(this.resolveTrackId(this.cfg.track) ?? (this.cfg.classic ? this.menus.options.track : ROAM_WORLD));
    if (this.cfg.classic || !this.currentTrackId.startsWith('world-') || isRouteId(this.currentTrackId)) this.menus.options = { ...this.menus.options, track: this.currentTrackId }; // the URL choice wins over the saved one
    this.menus.refreshLanguage();
    this.audio.setVolumes(store.save.settings);
    this.refreshProfile();

    this.carIndex = await loadCarIndex();
    const saved = store.save;
    const playerCar = this.carIndex.has(saved.vehicle) ? saved.vehicle : DEFAULT_CAR;
    const playerSlot = this.playerSlot; // the grid always has 7 rivals (slots 0-6) and the player in the last slot
    const allCars = PLAYER_CARS.map((c) => c.id).filter((id) => this.carIndex.has(id));
    const roster = rivalRoster(playerCar, this.cfg.seed, allCars);
    const rigs = await Promise.all([...roster, playerCar].map((id) => loadCar(id, this.cfg.quality === 'low')));
    const policeRigs = await Promise.all(POLICE_CARS.map((c) => loadCar(c.id, this.cfg.quality === 'low')));
    this.policeViews = policeRigs.map((rig) => {
      this.scene.add(rig.root);
      this.setShadows(rig, this.cfg.quality === 'high');
      return new CarVisual(rig);
    });
    this.garage = new Garage(
      {
        preview: (v, p) => this.showPlayerVehicle(v, p),
        toast: (text) => this.hud.toast(text, 1400),
        onClose: () => {
          this.garageOpen = false;
          this.free = null;
          this.refreshProfile();
          this.menus.showSetup();
        },
      },
    );
    this.actors = new Actors(this.cfg.quality, 90, 8, await loadPedGeometries());
    this.scene.add(this.actors.group);
    this.mounted = await Mounted.load();
    if (this.mounted) this.scene.add(this.mounted.group);
    this.combatHud = new CombatHud();
    this.views = rigs.map((rig, i) => {
      const isPlayer = i === playerSlot;
      const visual = new CarVisual(rig);
      this.scene.add(rig.root);
      this.setShadows(rig, isPlayer || this.cfg.quality === 'high');
      const wantFx = isPlayer || this.cfg.quality === 'high';
      const fx = wantFx ? new VehicleFx(rig, isPlayer ? 180 : 50) : null;
      if (fx) this.scene.add(fx.group);
      return { visual, fx };
    });

    if (this.cfg.quality === 'high') {
      const spot = new THREE.SpotLight(0xfff0c8, 0, 60, 0.5, 0.5, 1.2);
      spot.position.set(0, 1, 0.9);
      spot.target.position.set(0, 0.4, 14);
      const playerRig = this.views[playerSlot]!.visual.rig;
      playerRig.root.add(spot, spot.target);
      this.headlight = spot;
    }

    if (this.cfg.start) {
      this.menus.options = { ...this.menus.options, laps: this.cfg.laps, difficulty: this.cfg.difficulty, tod: this.cfg.timeOfDay, weather: this.cfg.weather, action: this.cfg.action, strong: this.cfg.strong };
    } else if (new URLSearchParams(location.search).has('tod') || new URLSearchParams(location.search).has('weather')) {
      this.menus.options = { ...this.menus.options, tod: this.cfg.timeOfDay, weather: this.cfg.weather };
    }

    {
      const sel = store.save;
      const def = vehicleDef(playerCar)!;
      this.shownVehicle = { id: playerCar, paint: sel.paint[playerCar] ?? def.paints[0]! };
      applyPaint(this.views[playerSlot]!.visual.rig, PAINT_HEX[this.shownVehicle.paint] ?? '#ffffff');
    }
    this.installDebug();
    this.menus.setRoamAvailable(this.trackList.some((tr) => tr.id === ROAM_WORLD));
    if (!this.cfg.classic) this.menus.setRoutes(this.trackList);
    if (this.cfg.classic) document.body.classList.add('classic');
    if (this.cfg.start && this.currentTrackId.startsWith('world-') && !isRouteId(this.currentTrackId) && !this.cfg.fly) {
      await this.startRoam();
    } else if (this.cfg.start) {
      await this.startRace(this.menus.options);
    } else {
      await this.openSetup();
    }
    this.hud.setCamera(t(CAMERA_KEYS[this.cameraRig.mode]!));
    this.renderFrame(0, 1);
    this.hud.hideLoading();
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
      const isCity = id.startsWith('world-');
      const world = buildTrackWorld(track, this.cfg.quality, aniso, { district });
      // a city map streams its chunks around the car and has its own walls; a district race loads its small bake whole. A route on the same
      // city as the world already in the scene shares it (no second download)
      const worldKey = isCity ? new URL(track.data.assets.world ?? 'world.manifest.json', new URL(`districts/${id}/`, document.baseURI)).href : null;
      const reuse = worldKey !== null && this.districtWorld?.key === worldKey;
      const dw = reuse ? this.districtWorld : !district ? null : isCity ? await loadCityWorld(track, id, this.cfg.quality, aniso, this.landmarkModels, null) : await loadDistrictWorld(track, id, this.cfg.quality, aniso, this.landmarkModels);
      if (token !== this.trackToken) {
        world.dispose();
        if (!reuse) dw?.dispose();
        return;
      }
      if (this.world) {
        this.scene.remove(this.world.group);
        this.world.dispose();
      }
      if (this.districtWorld && !reuse) {
        this.scene.remove(this.districtWorld.group);
        this.districtWorld.dispose();
        this.districtWorld = null;
      }
      track.ground = dw?.city?.ground ?? null;
      track.routeRace = isRouteId(id);
      this.track = track;
      this.currentTrackId = id;
      this.world = world;
      this.scene.add(world.group);
      if (dw && !reuse) {
        this.districtWorld = dw;
        this.scene.add(dw.group);
      }
      world.ground.visible = !dw?.terrain;
      this.autopilot = new Autopilot(track, { skill: 0.95, drift: 'tight' });
      this.hud.setOsmCredit(district);
      const isWorld = id.startsWith('world-');
      // the free-roam city map has no race route: the placeholder loop it carries for the old game flow stays out of sight
      world.group.visible = !isWorld || isRouteId(id); // a route is drawn over the real streets (kerbs, start gate, pickups); the free-roam map has none
      // the skyline (the Eiffel Tower is 4 km from Notre-Dame) is drawn as far as it reaches
      this.cameraRig.camera.far = isWorld ? 7000 : 1200;
      this.cameraRig.camera.updateProjectionMatrix();
      if (isWorld && this.cfg.fly) {
        this.flyCam ??= new FlyCam(this.renderer.domElement, this.keyboard);
        document.body.classList.add('fly');
        // start above and south-west of the middle of the map, looking at it (Notre-Dame for the centre bake)
        const m = dw?.terrain?.meta;
        const mx = m ? m.x0 + (m.nx * m.step) / 2 : 0;
        const mz = m ? m.z0 + (m.nz * m.step) / 2 : 0;
        this.flyCam.lookFrom(new THREE.Vector3(mx - 190, 110, mz + 170), new THREE.Vector3(mx - 5, 22, mz - 4));
      } else if (!isWorld) {
        this.flyCam = null;
        document.body.classList.remove('fly');
      }
      if (!isWorld) this.leaveRoam();
      this.atmosphere.setWorldLook(isWorld);
      this.atmosphere.setViewScale(isWorld ? (this.cfg.quality === 'low' ? 0.6 : 1) : district ? (this.cfg.quality === 'low' ? 0.42 : 0.72) : 1);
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
    this.leaveRoam();
    this.roamSnap = true;
    if (opts.action) this.audio.preloadShouts(opts.strong ? 'strong' : 'family');
    const playerCar = this.shownVehicle.id;
    const roster = rivalRoster(playerCar, seed, PLAYER_CARS.map((c) => c.id).filter((id) => this.carIndex.has(id)));
    // the new race exists at once (a restart must not keep the old one running while the rivals' models load); the models follow
    this.race = new Race(this.track, {
      laps: opts.laps,
      difficulty: opts.difficulty,
      seed,
      combat: opts.action,
      playerCar,
      rivalCars: roster,
      policeCars: POLICE_CARS.map((c) => c.id),
      rivalsShoot: true,
      sim: { weatherGrip: opts.weather === 'rain' ? WET_GRIP : 1 },
    });
    this.autopilot = new Autopilot(this.track, { skill: 0.95, drift: 'tight' }, carParams(playerCar));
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
    await this.ensureRoster(roster);
    this.applyPlayerLook(this.views[this.race.playerIndex]!.visual.rig, this.shownVehicle.paint);
    this.renderFrame(0, 1);
  }

  private async startRace(opts: SetupOptions): Promise<void> {
    this.menus.options = { ...opts };
    this.menus.hideSetup();
    this.menus.hideFinish();
    this.menus.hidePause();
    await this.ensureTrack(opts.track || this.currentTrackId);
    // a race through the city: its first streets must be in before the lights go
    const city = this.districtWorld?.city;
    if (city && this.track.routeRace) {
      const gp = this.track.gridPose(0);
      this.hud.setTrackLoading(true);
      await city.preload(gp.x, gp.z, 330);
      this.hud.setTrackLoading(false);
    }
    const seed = this.cfg.start && !this.restarted ? this.cfg.seed : this.randomSeed();
    this.restarted = true;
    await this.prepareRace(opts, seed);
    this.ui = 'racing';
    this.lastNow = performance.now();
  }

  private restarted = false;

  // ------------------------------------------------------------------ free roam

  /** Makes `slot` of `views` the player's car (the views are indexed like the sim's vehicles; a race has the player last, free roam first). */
  private setPlayerSlot(slot: number): void {
    if (slot === this.playerSlot) return;
    const a = this.views[this.playerSlot]!;
    this.views[this.playerSlot] = this.views[slot]!;
    this.views[slot] = a;
    this.playerSlot = slot;
  }

  /** Back to the normal race world: the player's view returns to the grid slot and the roam HUD goes away. */
  private leaveRoam(): void {
    if (!this.roam) return;
    this.roam = false;
    this.roamHeld = false;
    this.intro = null;
    this.setPlayerSlot(7);
    document.body.classList.remove('roam');
    this.hud.setTrackLoading(false);
  }

  /** Drives anywhere in Paris: no race, no rivals, the whole map is the road. */
  private async startRoam(spawnIndex = -1): Promise<void> {
    this.menus.hideSetup();
    this.menus.hideFinish();
    this.menus.hidePause();
    this.hud.setTrackLoading(true);
    try {
      await this.ensureTrack(ROAM_WORLD);
      const city = this.districtWorld?.city;
      if (!city) throw new Error('Paris could not be loaded');
      const spawn = spawnIndex >= 0 ? (city.spawns[spawnIndex] ?? this.spawnPoint()) : this.spawnPoint();
      await city.preload(spawn.x, spawn.z, 330);
      await this.prepareRoam(spawn);
    } finally {
      this.hud.setTrackLoading(false);
    }
    // the descent starts from wherever the menu's orbit left the camera
    const from = this.ui === 'setup' ? this.cameraRig.camera.position.clone() : null;
    this.ui = 'racing';
    this.lastNow = performance.now();
    this.shownLandmarks.clear();
    this.fx.titleCard(t('stage.paris'), t('intro.sub'), performance.now());
    if (!prefersReducedMotion()) {
      const v = this.race.player;
      this.intro = { t: 0, from: from ?? new THREE.Vector3(v.x - Math.sin(v.h) * 40, this.roamY + 95, v.z - Math.cos(v.h) * 40) };
    }
    window.setTimeout(() => this.ui === 'racing' && this.hud.toast(t('roam.hint'), 3600), 2800);
  }

  /** The chosen start point of the stage (the first one when nothing was chosen). */
  private spawnPoint(): { x: number; z: number; h: number } {
    const list = this.districtWorld?.city?.spawns ?? [];
    return list.find((sp) => sp.label === this.menus.spawn) ?? list[0] ?? { x: 0, z: 40, h: 0 };
  }

  /** A start point was picked on the stage screen: the car moves there and the map around it loads behind the menu. */
  private async previewSpawn(label: string): Promise<void> {
    const city = this.districtWorld?.city;
    const sp = city?.spawns.find((x) => x.label === label);
    if (!city || !sp || !this.roam) return;
    await city.preload(sp.x, sp.z, 330);
    placeVehicle(this.race.player, this.track, sp.x, sp.z, sp.h, 0);
    this.roamSpawn = { x: sp.x, z: sp.z, h: sp.h };
    this.roamSafe = [];
    this.roamSnap = true;
    this.cameraRig.snap();
    this.renderFrame(0, 1);
  }

  private async prepareRoam(spawn: { x: number; z: number; h: number }): Promise<void> {
    const city = this.districtWorld!.city!;
    const opts = this.menus.options;
    this.track.ground = city.ground;
    this.flyCam = null;
    document.body.classList.remove('fly');
    this.free = null;
    this.race = new Race(this.track, { laps: 9999, difficulty: 'normal', seed: this.randomSeed(), rivals: 0, playerSlot: 0, combat: false, roam: true, playerCar: this.shownVehicle.id, sim: { weatherGrip: opts.weather === 'rain' ? WET_GRIP : 1 } });
    placeVehicle(this.race.player, this.track, spawn.x, spawn.z, spawn.h, 0);
    this.roam = true;
    this.setPlayerSlot(0);
    this.roamSpawn = { ...spawn };
    this.roamSafe = [];
    this.roamHeld = false;
    this.roamSnap = true;
    this.strong = false;
    this.raceOpts = { ...opts };
    this.awarded = true; // free roam pays nothing and has no results
    this.awardView = undefined;
    this.actors?.bind(this.race.systems, this.track);
    this.combatHud?.setEnabled(false);
    this.applyAtmosphere(opts.tod, opts.weather);
    this.finishShowTick = null;
    this.acc = 0;
    this.cameraRig.snap();
    this.hud.invalidate();
    document.body.classList.add('roam');
    this.applyPlayerLook(this.views[0]!.visual.rig, this.shownVehicle.paint);
    this.renderFrame(0, 1);
  }

  /** The descent: an arc from the aerial start down to exactly the chase camera's own pose, so there is no jump when it ends. */
  private applyIntro(dt: number): void {
    const it = this.intro;
    if (!it) return;
    it.t += dt / INTRO_SECONDS;
    if (it.t >= 1) {
      this.intro = null;
      return;
    }
    const cam = this.cameraRig.camera;
    const dir = cam.getWorldDirection(new THREE.Vector3());
    introPose(it.t, this.carPos, it.from, cam.position, dir, this.introOut, cam.fov);
    cam.position.set(this.introOut.pos.x, this.introOut.pos.y, this.introOut.pos.z);
    cam.lookAt(this.introOut.look.x, this.introOut.look.y, this.introOut.look.z);
    cam.fov = this.introOut.fov;
    cam.updateProjectionMatrix();
  }

  /** True while the chunks around the car are in (its walls are real). When they are not, the sim waits rather than let the car drive through a building. */
  private roamGround(): boolean {
    const city = this.districtWorld?.city;
    const v = this.race.player;
    return !city || city.loadedAround(v.x, v.z);
  }

  private smoothRoamY(target: number, dt: number): number {
    if (this.roamSnap) {
      this.roamY = target;
      this.roamSnap = false;
    } else if (dt > 0) this.roamY += (target - this.roamY) * (1 - Math.exp(-16 * dt)); // a bridge deck is 0.35 m above its approach: ease over it, never pop
    return this.roamY;
  }

  /** The "R" key in free roam: back to where the car was a few seconds ago, on the road and stopped. */
  private respawnRoam(): void {
    const v = this.race.player;
    const to = this.roamSafe[0] ?? this.roamSpawn;
    placeVehicle(v, this.track, to.x, to.z, to.h, 0);
    this.roamSafe = [];
    this.roamSnap = true;
    this.cameraRig.snap();
  }

  /** A banner slides in when the car passes a landmark (once per landmark per drive). */
  private announceLandmarks(v: VehicleState): void {
    if (this.race.sim.tick % 20 !== 0) return;
    const spots = this.track.data.landmarks.map((l) => ({ id: l.id, x: l.pos[0], z: l.pos[2] }));
    const id = landmarkNear(v.x, v.z, spots, this.shownLandmarks);
    if (id) {
      this.shownLandmarks.add(id);
      this.fx.announce(t('banner.near'), LANDMARK_NAMES[id]?.[getLang()] ?? id, performance.now());
    }
  }

  /** While driving: remember a safe spot every half second, and bring the car back if it ever leaves the baked map. */
  private watchRoam(): void {
    const v = this.race.player;
    const f = this.districtWorld?.terrain?.meta;
    if (f) {
      const pad = 80;
      if (v.x < f.x0 + pad || v.x > f.x0 + (f.nx - 1) * f.step - pad || v.z < f.z0 + pad || v.z > f.z0 + (f.nz - 1) * f.step - pad) {
        this.respawnRoam();
        this.hud.toast(t('toast.reset'), 1000);
        return;
      }
    }
    this.announceLandmarks(v);
    if (this.race.sim.tick % 30 === 0 && v.impact < 0.4 && Math.abs(v.u) > 1) {
      this.roamSafe.push({ x: v.x, z: v.z, h: v.h });
      if (this.roamSafe.length > 6) this.roamSafe.shift();
    }
  }

  /** Where the surface is under a car, and how steeply it climbs along the car's heading (a city map: the world's own ground; a race: the centreline). */
  private surfaceOf(v: VehicleState): { y: number; pitch: number } {
    const g = this.track.ground; // a city map (free roam or a route through it): the world's own ground
    if (g) {
      this.surf.y = g.heightAt(v.x, v.z) + ROAM_LIFT;
      this.surf.pitch = Math.atan(g.gradeAt(v.x, v.z, v.h));
    } else {
      this.track.centerline.at(v.s, this.groundSample);
      this.surf.y = this.groundSample.y + (this.districtWorld ? DISTRICT_ROAD_Y : 0);
      this.surf.pitch = Math.atan(this.groundSample.slope * Math.cos(v.h - this.groundSample.h));
    }
    return this.surf;
  }

  private randomSeed(): number {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] ?? 1;
  }

  /** The stage screen: Paris behind the menu, the car waiting at the chosen start. */
  private async openStage(): Promise<void> {
    this.ui = 'setup';
    await this.ensureTrack(ROAM_WORLD);
    const city = this.districtWorld?.city;
    if (city) {
      this.menus.setSpawns(city.spawns.map((sp) => sp.label));
      await this.prepareRoam(this.spawnPoint());
    }
    this.refreshProfile();
    this.menus.showSetup();
  }

  private async openSetup(): Promise<void> {
    this.menus.hidePause();
    this.menus.hideFinish();
    this.ui = 'setup';
    if (!this.cfg.classic) {
      await this.openStage();
      return;
    }
    await this.ensureTrack(this.menus.options.track || this.currentTrackId);
    await this.prepareRace(this.menus.options, this.cfg.seed);
    this.refreshProfile();
    this.menus.showSetup();
  }

  /** First visit only: the controls guide comes before the first race, with a button to start. */
  private async firstRaceGuide(): Promise<void> {
    if (!this.cfg.help || controlsSeen()) return;
    await new Promise<void>((resolve) => this.guide.show('start', resolve));
  }

  /** Opens (or closes) the controls guide from anywhere. During a race it pauses the race while you read. */
  private openControls(): void {
    if (this.guide.isOpen) {
      this.guide.close();
      return;
    }
    if (this.ui === 'racing') {
      this.ui = 'paused';
      this.guide.show('help', () => this.resume());
      return;
    }
    this.guide.show('help');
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
    this.pingCd = Math.max(0, this.pingCd - dt);
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      if (this.hitFlash === 0) document.body.classList.remove('hurt');
      else if (!store.save.settings.reduceMotion) document.body.classList.add('hurt');
    }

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
        if ((this.roam || this.track.routeRace) && !this.roamGround()) {
          // the map around the car is still arriving: hold the car (never let it drive through a wall that is not loaded yet)
          if (!this.roamHeld) {
            this.roamHeld = true;
            this.hud.setTrackLoading(true);
          }
          this.acc = 0;
          break;
        }
        if (this.roamHeld) {
          this.roamHeld = false;
          this.hud.setTrackLoading(false);
        }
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
    if (this.useAutopilot && !this.roam && race.phase === 'racing') {
      // the autopilot cannot reverse out of a wedge (a rocket spin into a wall): put it back on the road, as the rivals are
      this.stuckTicks = Math.abs(race.player.u) < 1.2 ? this.stuckTicks + 1 : 0;
      if (this.stuckTicks > 150) {
        race.sim.resetToRoad(race.player);
        this.stuckTicks = 0;
        this.cameraRig.snap();
      }
    }
    if (this.roam) this.watchRoam();
    else if (this.track.routeRace) this.announceLandmarks(race.player);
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
        case 'shout':
          // the line is also a bubble on screen (combatHud); here it is heard, from where the shouter stands
          if (e.cat) this.audio.playShout(e.cat, this.strong ? 'strong' : 'family', e.line ?? 0, e.x, e.z, { x: this.race.player.x, z: this.race.player.z, h: this.race.player.h });
          break;
        case 'shot':
          this.audio.play('shot');
          break;
        case 'ping':
          if (this.pingCd <= 0) {
            this.audio.play('ping');
            this.pingCd = 0.06;
          }
          this.actors?.fx.sparks(e.x, (this.track.ground ? this.roamY : this.groundYAt(e.x, e.z, this.race.player.progress)) + 0.9, e.z);
          break;
        case 'gun': {
          const m = this.views[this.race.playerIndex]?.visual.muzzleWorld('gun', this.muzzle);
          if (m && this.gunShots++ % 3 === 0) this.actors?.fx.muzzle(m.x, m.y, m.z, this.race.player.h, false);
          this.audio.play('gun');
          break;
        }
        case 'copShot': {
          const d = Math.hypot(e.x - this.race.player.x, e.z - this.race.player.z);
          this.audio.play('copshot', Math.max(0.2, 1 - d / 70));
          break;
        }
        case 'rivalShot': {
          const d = Math.hypot(e.x - this.race.player.x, e.z - this.race.player.z);
          this.audio.play('copshot', Math.max(0.2, 1 - d / 70));
          break;
        }
        case 'rivalRocket': {
          const rvw = this.views[e.a]?.visual;
          rvw?.kickRocket();
          const m = rvw?.muzzleWorld('rocket', this.muzzle);
          if (m) this.actors?.fx.muzzle(m.x, m.y, m.z, this.race.vehicleHeading(e.a), true);
          this.audio.play('rocket', Math.max(0.3, 1 - Math.hypot(e.x - this.race.player.x, e.z - this.race.player.z) / 90));
          this.hud.toast(t('toast.rocketIncoming'), 1200);
          break;
        }
        case 'hit':
          if (!store.save.settings.reduceMotion) this.cameraRig.addShake(0.35);
          this.audio.play('hit');
          this.gamepad.rumble(0.45, 70);
          this.hitFlash = 0.35;
          break;
        case 'wrecked':
          this.audio.play('impact', 1.4);
          this.hud.toast(t('toast.wrecked'), 1600);
          if (!store.save.settings.reduceMotion) this.cameraRig.addShake(1);
          break;
        case 'horseCall':
          this.audio.play('neigh');
          this.hud.toast(t('toast.mounted'), 1800);
          break;
        case 'copKo':
          this.audio.play('ko');
          break;
        case 'rocket': {
          this.audio.play('rocket');
          const me2 = this.views[this.race.playerIndex]?.visual;
          me2?.kickRocket();
          const m = me2?.muzzleWorld('rocket', this.muzzle);
          if (m) this.actors?.fx.muzzle(m.x, m.y, m.z, this.race.player.h, true);
          if (!store.save.settings.reduceMotion) this.cameraRig.addShake(0.25);
          break;
        }
        case 'copRocket': {
          // the patrol car that fired is the nearest one to where the rocket started
          let best: CarVisual | null = null;
          let bd = Infinity;
          this.policeViews.forEach((pvw, k) => {
            const pc = this.race.systems.police[k];
            if (!pc || !pc.active) return;
            const d = Math.hypot(pc.v.x - e.x, pc.v.z - e.z);
            if (d < bd) {
              bd = d;
              best = pvw;
            }
          });
          const pv2 = best as CarVisual | null;
          pv2?.kickRocket();
          const m = pv2?.muzzleWorld('rocket', this.muzzle);
          if (m) this.actors?.fx.muzzle(m.x, m.y, m.z, Math.atan2(this.race.player.x - e.x, this.race.player.z - e.z), true);
          this.audio.play('rocket', Math.max(0.3, 1 - Math.hypot(e.x - this.race.player.x, e.z - this.race.player.z) / 90));
          this.hud.toast(t('toast.rocketIncoming'), 1200);
          break;
        }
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
        this.launchPlayer();
        this.hud.countdown(t('count.go'), true);
        if (this.cfg.help && nextHintAllowed()) this.hud.toast(t('guide.hint', { drift: this.guide.keys('drift'), nitro: this.guide.keys('nitro'), help: this.guide.keys('controls') }), 5200);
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
    for (let i = 0; i < this.views.length; i++) {
      const view = this.views[i]!;
      const v = vs[i];
      view.visual.rig.root.visible = v !== undefined;
      if (!v) continue;
      const sf = this.surfaceOf(v);
      const groundY = this.track.ground && i === race.playerIndex ? this.smoothRoamY(sf.y, dt) : sf.y;
      view.visual.update(v, alpha, dt, night, groundY, sf.pitch);
      view.fx?.update(v, dt);
    }
    const systems = race.systems;
    const nowS = performance.now() / 1000;
    this.policeViews.forEach((pvw, k) => {
      const pc = systems.police[k];
      const on = !!pc && pc.active;
      pvw.rig.root.visible = on;
      pvw.setSiren(on);
      if (on) {
        const psf2 = this.surfaceOf(pc.v);
        pvw.update(pc.v, alpha, dt, night, psf2.y, psf2.pitch, nowS);
      }
    });
    this.mounted?.update(systems.mounted, nowS, dt, (x, z, ps) => this.groundYAt(x, z, ps));
    {
      // the roof weapons: the player's and the patrol cars' are shown, the rivals' are not; the turret yaws to where the gun is firing
      const wantGun = this.ui === 'racing' && !this.roam && systems.weapon === 'gun';
      this.views[race.playerIndex]?.visual.setWeapons(!this.roam, systems.gunYaw, wantGun && this.input.fire && systems.rounds > 0);
      // the rivals' roof weapons are shown when they are close enough to matter (the far ones would only cost draw calls); the turret follows the simulation's aim
      for (let i = 0; i < this.views.length; i++) {
        if (i === race.playerIndex) continue;
        const rv = vs[i];
        const aim = systems.rivalAim[i];
        const near = !!rv && Math.hypot(rv.x - race.player.x, rv.z - race.player.z) < 85;
        this.views[i]!.visual.setWeapons(near && this.ui === 'racing' && !this.roam, aim?.yaw ?? 0, !!aim && aim.firing > 0);
      }
      this.policeViews.forEach((pvw) => pvw.setWeapons(true, 0, false));
    }
    const pi = race.playerIndex;
    const pv = vs[pi]!;
    const playerView = this.views[pi]!;
    const psf = this.surfaceOf(pv);
    this.carPos.set(pv.px + (pv.x - pv.px) * alpha, this.track.ground ? this.roamY : psf.y, pv.pz + (pv.z - pv.pz) * alpha);
    const heading = lerpAngle(pv.ph, pv.h, alpha);
    this.cameraRig.lookBack = this.keyboard.lookBack || this.debugLookBack;
    this.cameraRig.update(pv, this.carPos, heading, playerView.visual.rig, Math.max(dt, 0.0001));
    if (this.garageOpen) {
      // slow turntable around the player's car while the garage is open
      const a = performance.now() / 4200;
      this.cameraRig.camera.position.set(this.carPos.x + Math.sin(a) * 5.6, this.carPos.y + 2.1, this.carPos.z + Math.cos(a) * 5.6);
      this.cameraRig.camera.lookAt(this.carPos.x, this.carPos.y + 0.7, this.carPos.z);
    } else if (this.flyCam && this.currentTrackId.startsWith('world-')) {
      // looking around a city map: the camera is ours, the race carries on unseen
      this.free ??= { pos: new THREE.Vector3(), target: new THREE.Vector3() };
      this.flyCam.update(dt, this.free.target);
      this.free.pos.copy(this.flyCam.pos);
      this.cameraRig.camera.position.copy(this.free.pos);
      this.cameraRig.camera.lookAt(this.free.target);
    } else if (this.free) {
      this.cameraRig.camera.position.copy(this.free.pos);
      this.cameraRig.camera.lookAt(this.free.target);
    } else if (this.roam && this.ui === 'setup' && !prefersReducedMotion()) {
      // behind the stage menu: a slow aerial orbit round the car, high enough to clear the rooftops
      const a = performance.now() / 1000 * 0.08;
      this.cameraRig.camera.position.set(this.carPos.x + Math.sin(a) * 52, this.carPos.y + 34, this.carPos.z + Math.cos(a) * 52);
      this.cameraRig.camera.lookAt(this.carPos.x, this.carPos.y + 5, this.carPos.z);
    } else if (this.intro && this.roam && this.ui === 'racing' && !this.garageOpen) {
      this.applyIntro(dt);
    }
    this.atmosphere.follow(this.cameraRig.camera.position, this.carPos);
    this.world.update(performance.now() / 1000, race.sim, night);
    this.rain?.update(performance.now() / 1000, this.cameraRig.camera.position);
    this.districtWorld?.update(night, this.cameraRig.camera.position);
    if (this.ui === 'racing') {
      // scenery that notices a fast car going by (officers, browsers, a scooter rider); cosmetic, never touches the race
      this.districtWorld?.street?.update(dt, race.time, { x: pv.x, z: pv.z, speed: pv.u }, this.streetHooks);
    }
    if (this.headlight) this.headlight.intensity = night > 0.5 ? 90 : 0;

    const now = performance.now() / 1000;
    if (this.actors) {
      const pys = this.track.ground ? this.roamY : this.surfaceOf(race.player).y;
      this.actors.update(systems, now, dt, roadLift, systems.police.filter((p) => p.active).map((p) => p.v).concat(vs.filter((_, i) => i !== race.playerIndex)), pys);
      this.combatHud?.update(systems, race.player, vs, (x, y, z) => this.toScreen(x, y, z), pys, dt, now);
    }
    this.updateAudio(systems);
    this.updateHud();
    if (this.ui === 'racing') this.fx.update(dt, Math.max(0, pv.u), pv.nitroOn || pv.boostTime > 0, performance.now());
    else this.fx.idle();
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
      kind: 'car',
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
    if (this.roam) {
      this.hud.setSpeed(race.player);
      return;
    }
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
    if (this.guide.isOpen) {
      // the guide is on screen: Esc, P and the help key close it (and never also pause or resume)
      if (a === 'pause' || a === 'controls') this.guide.close();
      return;
    }
    if (a === 'controls') {
      this.openControls();
      return;
    }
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
    switch (a) {
      case 'camera': {
        this.cameraRig.cycle();
        const name = t(CAMERA_KEYS[this.cameraRig.mode]!);
        this.hud.setCamera(name);
        this.hud.toast(name, 900);
        break;
      }
      case 'reset':
        if (this.roam) this.respawnRoam();
        else this.race.sim.resetToRoad(this.race.player);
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
    this.hud.toast(next.replace(/^[a-z0-9]+_/, '').toUpperCase(), 1100);
  }

  /** Paint for the player's rig (the stripes keep their own colour). */
  private applyPlayerLook(rig: CarRig, paint: string): void {
    applyPaint(rig, PAINT_HEX[paint] ?? '#ffffff');
  }

  private setShadows(rig: CarRig, on: boolean): void {
    rig.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !Array.isArray(m.material) && m.material.name !== 'mat_glass') m.castShadow = on;
    });
  }

  /** Makes sure the rival slots hold the cars of this race's roster (a different seed shuffles the field). */
  private async ensureRoster(roster: readonly string[]): Promise<void> {
    await Promise.all(
      roster.map(async (id, i) => {
        const old = this.views[i];
        if (!old || old.visual.rig.id === id || i === this.playerSlot) return;
        const rig = await loadCar(id, this.cfg.quality === 'low');
        this.scene.remove(old.visual.rig.root);
        if (old.fx) this.scene.remove(old.fx.group);
        this.scene.add(rig.root);
        this.setShadows(rig, this.cfg.quality === 'high');
        const fx = this.cfg.quality === 'high' ? new VehicleFx(rig, 50) : null;
        if (fx) this.scene.add(fx.group);
        this.views[i] = { visual: new CarVisual(rig), fx };
      }),
    );
  }

  /** Swaps the player's car for another car and paint (garage preview and the saved choice). */
  private async showPlayerVehicle(vehicle: string, paint: string): Promise<void> {
    const slot = this.race?.playerIndex ?? this.playerSlot;
    const old = this.views[slot];
    if (!old || !this.carIndex.has(vehicle)) return;
    if (this.shownVehicle.id === vehicle && old.visual.rig.id === vehicle) {
      this.shownVehicle = { id: vehicle, paint };
      this.applyPlayerLook(old.visual.rig, paint);
      return;
    }
    const rig = await loadCar(vehicle, this.cfg.quality === 'low');
    const visual = new CarVisual(rig);
    this.scene.add(rig.root);
    this.setShadows(rig, true);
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
    this.shownVehicle = { id: vehicle, paint };
    this.applyPlayerLook(rig, paint);
    // a race already built for the old car keeps its constants until the next one starts; the garage only previews
    this.cameraRig.snap();
  }

  /** The green light: the 1970 Charger rears up on its back wheels (a show of power, nothing more), with a burst of tyre smoke. */
  private launchPlayer(): void {
    const view = this.views[this.race.playerIndex];
    if (!view || this.roam) return;
    view.visual.startWheelie();
    if (carSpec(view.visual.rig.id)?.wheelie) {
      view.fx?.burst(1.6);
      if (!store.save.settings.reduceMotion) this.cameraRig.addShake(0.5);
      this.audio.play('go');
    }
  }

  /** Road height under a point (for the mounted police, who ride the route's edge). */
  private groundYAt(x: number, z: number, ps: number): number {
    const g = this.track.ground;
    if (g) return g.heightAt(x, z) + ROAM_LIFT;
    this.track.centerline.at(ps, this.groundSample);
    return this.groundSample.y + (this.districtWorld ? DISTRICT_ROAD_Y : 0);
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
          y: self.surfaceOf(v).y,
          pos: { x: v.x, z: v.z, h: v.h },
          roam: self.roam,
          fx: { ...self.fx.state(), intro: self.intro !== null },
          city: ((): DebugState['city'] => {
            const c = self.districtWorld?.city;
            return c ? { ...c.stats(), walls: c.ground.wallCount } : null;
          })(),
          vehicle: self.shownVehicle.id,
          combat: {
            enabled: race.cfg.combat,
            peds: race.systems.peds.length,
            pedsKo: race.systems.knockedOut,
            kos: race.systems.kos,
            ammo: race.systems.ammo,
            rounds: race.systems.rounds,
            armor: Math.round(race.systems.armor),
            mounted: race.systems.mounted.filter((m) => m.active).length,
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
          model: 'glb',
          rivalCars: self.race.racers.filter((r) => !r.isPlayer).map((r) => r.car),
          wheelie: self.views[pi]!.visual.wheelieAmount,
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
        // step in 0.1 s slices and update the scenery after each, so timed reactions (whistles, wobbles) run for the time that passed
        const slice = Math.round(0.1 / SIM_DT);
        const n = Math.round(seconds / SIM_DT);
        for (let i = 0; i < n && self.ui === 'racing'; i++) {
          self.stepSim();
          if ((i + 1) % slice === 0) self.renderFrame(slice * SIM_DT, 1);
        }
        self.cameraRig.snap();
        self.renderFrame(SIM_DT, 1);
      },
      streetState() {
        return self.districtWorld?.street?.state() ?? null;
      },
      setAutopilot(on: boolean): void {
        self.useAutopilot = on;
      },
      lapProbe(stepM = 4): Array<{ s: number; off: number; carY: number; hits: Array<[string, number, number, string]> }> {
        const cl = self.track.centerline;
        const tmp = makeSample();
        const roots = [self.districtWorld?.group, self.world.group].filter((g): g is THREE.Group => !!g);
        const lift = self.districtWorld ? DISTRICT_ROAD_Y : 0;
        const ray = new THREE.Raycaster();
        ray.far = 90;
        const out: Array<{ s: number; off: number; carY: number; hits: Array<[string, number, number, string]> }> = [];
        for (let s = 0; s < cl.length; s += stepM) {
          cl.at(s, tmp);
          const nx = Math.cos(tmp.h);
          const nz = -Math.sin(tmp.h);
          for (const off of [0, tmp.halfL * 0.8, -tmp.halfR * 0.8]) {
            ray.set(new THREE.Vector3(tmp.x + nx * off, tmp.y + 40, tmp.z + nz * off), new THREE.Vector3(0, -1, 0));
            const carY = tmp.y + lift;
            const above = ray
              .intersectObjects(roots, true)
              .filter((h) => h.point.y > carY + 0.05)
              .map((h): [string, number, number, string] => {
                // surface kind: how level the face is (1 = ground layer, 0 = wall) and its vertex colour (r g b, 0-9 each)
                const col = h.object instanceof THREE.Mesh ? (h.object.geometry as THREE.BufferGeometry).getAttribute('color') : undefined;
                const rgb = col && h.face ? [col.getX(h.face.a), col.getY(h.face.a), col.getZ(h.face.a)].map((c) => Math.min(9, Math.floor(c * 10))).join('') : '-';
                return [h.object.name || h.object.parent?.name || h.object.type, Math.round(h.point.y * 100) / 100, Math.round((h.face?.normal.y ?? 0) * 10) / 10, rgb];
              });
            if (above.length > 0) out.push({ s, off: Math.round(off * 10) / 10, carY: Math.round(carY * 100) / 100, hits: above.slice(0, 4) });
          }
        }
        return out;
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
      async setCar(id: string): Promise<void> {
        const def = vehicleDef(id);
        if (!def) return;
        if (!store.save.vehicles.includes(id)) store.save.vehicles.push(id);
        selectVehicle(store.save, id);
        await self.showPlayerVehicle(id, def.paints[0]!);
        if (self.ui === 'setup' || self.ui === 'racing') await self.prepareRace(self.raceOpts ?? self.menus.options, self.cfg.seed);
      },
      copSpots() {
        const sys = self.race.systems;
        return {
          police: sys.police.filter((p) => p.active).map((p): [number, number, number, number] => [p.v.x, self.surfaceOf(p.v).y, p.v.z, p.v.h]),
          mounted: sys.mounted.filter((m) => m.active).map((m): [number, number, number, number] => [m.x, self.groundYAt(m.x, m.z, m.ps), m.z, m.h]),
        };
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
      startRoam(spawn = 0): Promise<void> {
        return self.startRoam(spawn);
      },
      async teleport(x: number, z: number, h: number): Promise<void> {
        await self.districtWorld?.city?.preload(x, z, 330);
        placeVehicle(self.race.player, self.track, x, z, h, 0);
        self.roamSnap = true;
        self.cameraRig.snap();
        self.renderFrame(0, 1);
      },
      sceneStats(): Array<[string, boolean, number]> {
        // QA: visible drawable objects under each top-level object of the scene
        return self.scene.children.map((c): [string, boolean, number] => {
          let n = 0;
          c.traverse((o) => {
            const m = o as THREE.Mesh;
            if ((m.isMesh || (o as THREE.Points).isPoints) && o.visible) {
              let v = true;
              for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) v = false;
              if (v) n++;
            }
          });
          return [c.name || c.type, c.visible, n];
        });
      },
      groundAt(x: number, z: number): number {
        return (self.districtWorld?.city?.ground.heightAt(x, z) ?? 0) + ROAM_LIFT;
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
