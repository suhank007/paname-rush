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
  clamp,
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
import { WetRoad } from './render/wetRoad';
import { Actors } from './render/actors';
import { Mounted } from './render/mounted';
import { Bikers } from './render/bikers';
import { loadPedGeometries } from './world/props';
import { CreditsPanel } from './ui/credits';
import { mountAdSlot } from './ui/adSlot';
import { CombatHud } from './ui/combatHud';
import { store } from './meta/store';
import { getLang, onLangChange, ordinal, t, type StringKey } from './i18n/i18n';
import { KeyboardInput, type Action } from './input/keyboard';
import { ControlsGuide, controlsSeen, nextHintAllowed } from './ui/controlsGuide';
import { CornerKeys } from './ui/cornerKeys';
import { homeDistance, homeFrame, type Box, type HomeFrame } from './ui/homeFrame';
import { FlyCam } from './render/flyCam';
import { Atmosphere } from './render/atmosphere';
import { CameraRig } from './render/cameraRig';
import { formatTime, type Hud, type StandingRow } from './ui/hud';
import { Menus, type FinishData, type SetupOptions, type TrackEntry } from './ui/menus';
import { VehicleFx } from './vehicle/effects';
import { SkidMarks } from './render/skidMarks';
import { setHeadlightLevel } from './render/headlights';
import { Particles } from './render/particles';
import { applyPaint, CarVisual, loadCar, loadCarIndex, rivalRoster, type CarRig } from './vehicle/car';
import { Showroom } from './ui/showroom';
import { SettingsPanel } from './ui/settings';
import { GamepadInput } from './input/gamepad';
import { TouchControls } from './input/touch';
import { buildTrackWorld, DISTRICT_ROAD_Y, type TrackWorld } from './world/trackWorld';
import { loadDistrictWorld, type DistrictWorld } from './world/districtWorld';
import { loadCityWorld } from './world/cityWorld';
import { LoadGate } from './world/loadGate';
import { MotionFx, prefersReducedMotion } from './ui/motion';
import { PostFx } from './render/post';
import { landmarkNear, LANDMARK_NAMES } from './ui/motionMath';
import { platform } from './platform/crazygames';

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
  /** Where the player is (world x, z, heading). */
  pos: { x: number; z: number; h: number };
  /** The motion graphics: speed-line level, boost glow, whether the title card is playing, the landmark banner text. */
  fx: { level: number; boost: number; title: boolean; banner: string | null };
  /** Streaming read-out of a city map (null elsewhere). */
  city: { loaded: number; inFlight: number; queued: number; triangles: number; walls: number } | null;
  /** The player's current vehicle id. */
  vehicle: string;
  /** Phase 5 systems. */
  combat: { enabled: boolean; peds: number; pedsKo: number; kos: number; ammo: number; rounds: number; armor: number; rockets: number; weapon: string; heat: number; stars: number; police: number; mounted: number; bikers: number; wrongWay: boolean; crates: number };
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
  /** QA: shows the player's car as if it had `n` armour left (0..100); null goes back to the real value. Cosmetic only. */
  setArmor(n: number | null): void;
  /** QA: takes `n` armour points off the player's car as a weapon would; at zero the car is destroyed and the game-over card follows. */
  damage(n: number): void;
  /** QA: the unit direction of the sun right now (to aim a camera at it for the light shafts). */
  sunDir(): [number, number, number];
  /** QA: turns the sun-shaft pass on or off (to compare the same frame), optionally with another brightness. */
  setShafts(on: boolean, intensity?: number): void;
  /** QA: choose the player's car (owned for the test) and build a fresh race with it. */
  setCar(id: string): Promise<void>;
  lookBack(on: boolean): void;
  boomAhead(dist?: number): void;
  fxSlow(scale: number): void;
  skidInfo(): { quads: number; visible: boolean };
  /** QA: what the street life holds (leaf patches, manholes, steam vents, pigeons) and where. */
  ambientInfo(): { stats: { leaves: number; manholes: number; vents: number; birds: number; flying: number; steam: number }; manholes: Array<[number, number, number, boolean]>; flocks: Array<[number, number, number, number]> } | null;
  scrapeDemo(side?: number, batches?: number): void;
  turnAround(): void;
  parkNextToPed(): void;
  /** QA: where the nearest pedestrians stand (world x, y, z) and where the player is, nearest first. */
  /** QA: world position and heading of every racer (x, y, z, h), player included. */
  carSpots(): Array<[number, number, number, number]>;
  pedSpots(): { player: [number, number, number]; peds: Array<[number, number, number]> };
  setAutopilot(on: boolean): void;
  /** QA: where the patrol cars and the mounted officers are (x, y, z, heading). */
  probeScreen(nx: number, ny: number): { name: string; parent: string; mat: string; y: number; carY: number; color: string } | null;
  copSpots(): { police: Array<[number, number, number, number]>; mounted: Array<[number, number, number, number]>; bikers: Array<[number, number, number, number]> };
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
/** From the moment the player's armour runs out to the game-over card: the wreck smokes and the shout and shake play out. */
const GAME_OVER_DELAY_TICKS = 110;
/** The bare city map (no route on it): only the fly-around preview (`?fly=1`) uses it. */
const CITY_MAP = 'world-paris';
/** A race route through the city (world-paris-gp, world-paris-seine): a track on a world map, not the bare map itself. */
const isRouteId = (id: string): boolean => id.startsWith('world-') && id !== CITY_MAP && id !== 'world-centre';
/** A car's tyres sit this far above the road strip's surface (m). */
const ROAM_LIFT = 0.05;
/** The longest the car waits in one go for the map around it, seconds: a chunk that cannot be had must not freeze the race for good. */
const ROAM_HOLD_MAX = 6;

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
  /** The high-quality picture (multisampling, occlusion, bloom, grade); null on the low tier, which renders straight to the screen. */
  private post: PostFx | null = null;
  /** The rain mirror on the road (post-processing path only; `?reflect=0` turns it off). */
  private wetRoad: WetRoad | null = null;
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
  /** Rubber the tyres leave on the road (one mesh for every car). */
  private skids: SkidMarks | null = null;
  private autopilot!: Autopilot;
  private carIndex: ReadonlySet<string> = new Set();
  private mounted: Mounted | null = null;
  private bikers: Bikers | null = null;
  private readonly muzzle = new THREE.Vector3();
  private gunShots = 0;
  /** Puffs of engine smoke owed to a badly hurt car (a fraction of one carries over to the next frame). */
  private smokeOwed = 0;
  /** QA: pins the player's armour as the car looks and smokes (null = the real value). */
  private debugArmor: number | null = null;
  private stuckTicks = 0;
  private pingCd = 0;
  private hitFlash = 0;
  private headlight: THREE.SpotLight | null = null;

  private screen: UiState = 'setup';
  private get ui(): UiState {
    return this.screen;
  }
  /** Every change of screen comes through here, so a host (CrazyGames) hears when the player starts and stops playing. */
  private set ui(next: UiState) {
    const was = this.screen;
    this.screen = next;
    if (was !== 'racing' && next === 'racing') platform.gameplayStart();
    else if (was === 'racing' && next !== 'racing') platform.gameplayStop();
  }
  private useAutopilot: boolean;
  private acc = 0;
  private lastNow = 0;
  private finishShowTick: number | null = null;
  /** The sim tick at which the game-over card shows (set when the player's car is destroyed). */
  private gameOverTick: number | null = null;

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
  private showroom: Showroom | null = null;
  private shownVehicle = { id: DEFAULT_CAR as string, paint: PLAYER_CARS[0]!.paints[0]![0] as string };
  private strong = false;
  private raceOpts: SetupOptions | null = null;
  private awarded = false;
  private debugInput: Partial<InputFrame> | null = null;
  private debugLookBack = false;
  private readonly ndc = new THREE.Vector3();
  private free: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private flyCam: FlyCam | null = null;
  /** Which slot of `views` is the player's car (the grid always has 7 rivals and the player last). */
  private readonly playerSlot = 7;
  /** On a city map the car is drawn at the map's own ground height (eased over a bridge deck); roamHeld is true while the sim waits for the chunks around the car. */
  private roamY = 0;
  private roamSnap = true;
  private roamHeld = false;
  private readonly roamGate = new LoadGate(ROAM_HOLD_MAX);
  private readonly surf = { y: 0, pitch: 0 };
  private fx!: MotionFx;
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
    // the high tier renders through the post-processing chain, which multisamples itself: a lower ratio there still looks sharper than before
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, cfg.quality === 'high' ? 1.5 : 1.25));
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
    // `?post=0` renders the high tier without the post-processing chain (to compare, or to rule it out)
    if (cfg.quality === 'high' && new URLSearchParams(location.search).get('post') !== '0') {
      try {
        this.post = new PostFx(this.renderer, this.scene, this.cameraRig.camera, window.innerWidth, window.innerHeight, this.renderer.getPixelRatio());
        this.post.setTimeOfDay(cfg.timeOfDay);
        this.post.shaftsAllowed = new URLSearchParams(location.search).get('shafts') !== '0';
        this.atmosphere.setGraded(true);
        if (new URLSearchParams(location.search).get('reflect') !== '0') {
          this.wetRoad = new WetRoad(0.5);
        }
      } catch (err) {
        console.warn('[post] falling back to the plain picture:', err instanceof Error ? err.message : err);
        this.renderer.info.autoReset = true;
        this.post = null;
      }
    }

    this.menus = new Menus({
      onStart: async (o) => {
        await this.firstRaceGuide();
        await this.startRace(o);
      },
      onResume: () => this.resume(),
      onRestart: () => this.startRace(this.menus.options),
      onOpenSetup: () => this.openSetup(),
      onAgain: () => this.startRace(this.menus.options),
      onTrackChange: (id) => void this.previewTrack(id), // the grid behind the menu follows the route picked
      onSetupShown: () => this.showroom?.show(),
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
    new CornerKeys(document.getElementById('cornerKeys')!, () => this.openControls());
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
    // the default game is the Grand Prix on the single Paris stage; the classic arrondissement routes are reached with ?classic=1 or a ?track= id
    if (!this.cfg.classic) this.menus.setRoutes(this.trackList);
    const asked = this.resolveTrackId(this.cfg.track);
    const usable = asked !== null && (!asked.startsWith('world-') || isRouteId(asked) || (this.cfg.fly && asked === CITY_MAP)); // the bare city map only for the fly-around
    await this.ensureTrack(usable ? asked : this.cfg.classic ? this.menus.options.track : this.menus.currentRoute() || this.currentTrackId);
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
    CarVisual.beamsEnabled = this.cfg.quality === 'high';
    const rigs = await Promise.all([...roster, playerCar].map((id) => loadCar(id, this.cfg.quality === 'low')));
    const policeRigs = await Promise.all(POLICE_CARS.map((c) => loadCar(c.id, this.cfg.quality === 'low')));
    this.policeViews = policeRigs.map((rig) => {
      this.scene.add(rig.root);
      this.setShadows(rig, this.cfg.quality === 'high');
      return new CarVisual(rig);
    });
    this.showroom = new Showroom(document.getElementById('showroom')!, {
      preview: (v, p) => this.showPlayerVehicle(v, p),
      toast: (text) => this.hud.toast(text, 1400),
      changed: () => this.refreshProfile(),
    });
    this.actors = new Actors(this.cfg.quality, 240, 8, await loadPedGeometries());
    this.scene.add(this.actors.group);
    this.mounted = await Mounted.load();
    if (this.mounted) this.scene.add(this.mounted.group);
    this.bikers = await Bikers.load();
    if (this.bikers) this.scene.add(this.bikers.group);
    this.combatHud = new CombatHud();
    this.views = rigs.map((rig, i) => {
      const isPlayer = i === playerSlot;
      const visual = new CarVisual(rig);
      this.scene.add(rig.root);
      this.setShadows(rig, isPlayer || this.cfg.quality === 'high');
      const wantFx = isPlayer || this.cfg.quality === 'high';
      const fx = wantFx ? new VehicleFx(rig, isPlayer ? 180 : 50, this.fxContext()) : null;
      if (fx) this.scene.add(fx.group);
      return { visual, fx };
    });

    if (this.cfg.quality === 'high') {
      const spot = new THREE.SpotLight(0xfff0c8, 0, 85, 0.6, 0.55, 1.1);
      spot.position.set(0, 1, 0.9);
      spot.target.position.set(0, 0.1, 16);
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
    if (this.cfg.classic) document.body.classList.add('classic');
    if (this.cfg.start) {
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
      // the ground of whatever world is on screen learns to be wet (a shared material is only patched once)
      this.wetRoad?.patchWorld(world.group);
      if (dw) this.wetRoad?.patchWorld(dw.group);
      world.ground.visible = !dw?.terrain;
      this.autopilot = new Autopilot(track, { skill: 0.95, drift: 'tight' });
      this.hud.setOsmCredit(district);
      const isWorld = id.startsWith('world-');
      world.group.visible = !isWorld || isRouteId(id); // a route is drawn over the real streets (kerbs, start gate, pickups); the bare map has none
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
      this.atmosphere.setWorldLook(isWorld);
      this.atmosphere.setViewScale(isWorld ? (this.cfg.quality === 'low' ? 0.6 : 1) : district ? (this.cfg.quality === 'low' ? 0.42 : 0.72) : 1);
      world.setWeather(this.atmosphere.rain, this.wetRoad ? null : this.atmosphere.environment);
    } finally {
      if (token === this.trackToken) this.hud.setTrackLoading(false);
    }
  }

  /** Switches the grid preview behind the setup menu when a different track is chosen. */
  private async previewTrack(id: string): Promise<void> {
    await this.ensureTrack(id);
    if (this.ui !== 'setup') return;
    await this.prepareRace(this.menus.options, this.cfg.seed);
    await this.preloadGrid();
  }

  /** A race through the city: the streets around its grid must be in before the lights go (and before the menu's backdrop shows). */
  private async preloadGrid(): Promise<void> {
    const city = this.districtWorld?.city;
    if (!city || !this.track.routeRace) return;
    const gp = this.track.gridPose(0);
    this.hud.setTrackLoading(true);
    try {
      await city.preload(gp.x, gp.z, 330);
    } finally {
      this.hud.setTrackLoading(false);
    }
  }

  // ------------------------------------------------------------------ weather

  /** Sky, fog, light, rain streaks and wet roads for a time of day and weather. */
  private applyAtmosphere(tod: TimeOfDay, weather: Weather): void {
    this.weather = weather;
    this.atmosphere.apply(tod, weather);
    this.post?.setTimeOfDay(tod);
    if (!this.rain) {
      this.rain = new RainFx(this.cfg.quality);
      this.scene.add(this.rain.object);
    }
    this.rain.setActive(weather === 'rain');
    this.wetRoad?.setWeather(this.atmosphere.rain, this.atmosphere.skyTint);
    // with the road mirror the sky-reflection trick is not needed (it would double up)
    this.world.setWeather(this.atmosphere.rain, this.wetRoad ? null : this.atmosphere.environment);
  }

  // ------------------------------------------------------------------ race lifecycle

  /** Builds a fresh race on the grid (cars parked, countdown not started) and dresses the cars. */
  private async prepareRace(opts: SetupOptions, seed: number): Promise<void> {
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
      wreckEndsRace: true,
      sim: { weatherGrip: opts.weather === 'rain' ? WET_GRIP : 1 },
    });
    this.autopilot = new Autopilot(this.track, { skill: 0.95, drift: 'tight' }, carParams(playerCar));
    this.strong = opts.strong;
    this.raceOpts = { ...opts };
    this.awarded = false;
    this.awardView = undefined;
    this.actors?.bind(this.race.systems, this.track);
    this.skids?.clear();
    this.combatHud?.setTrack(this.track);
    this.combatHud?.setEnabled(opts.action);
    this.applyAtmosphere(opts.tod, opts.weather);
    this.finishShowTick = null;
    this.gameOverTick = null;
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
    this.showroom?.hide();
    await this.showroom?.settle(); // a car that was only looked at goes back; the race is always in the chosen car
    this.menus.hideFinish();
    this.menus.hidePause();
    await this.ensureTrack(opts.track || this.currentTrackId);
    await this.preloadGrid();
    const seed = this.cfg.start && !this.restarted ? this.cfg.seed : this.randomSeed();
    this.restarted = true;
    await this.prepareRace(opts, seed);
    this.ui = 'racing';
    this.lastNow = performance.now();
  }

  private restarted = false;

  // ------------------------------------------------------------------ the city ground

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

  /** Where the surface is under a car, and how steeply it climbs along the car's heading (a city map: the world's own ground; a race: the centreline). */
  private surfaceOf(v: VehicleState): { y: number; pitch: number } {
    const g = this.track.ground; // a route through the city: the world's own ground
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

  /** The stage screen: Paris behind the menu, the grid of the chosen route with the camera circling above it. */
  private async openStage(): Promise<void> {
    this.ui = 'setup';
    await this.ensureTrack(this.menus.currentRoute() || this.currentTrackId);
    await this.prepareRace(this.menus.options, this.cfg.seed);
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

  /**
   * The player's car was destroyed: the race is over for them. Nothing is paid out (no points, no win, no daily challenge, no stats) and the
   * rivals are not run on to their finish: the card says what happened and where the player was.
   */
  private showGameOver(): void {
    this.gameOverTick = null;
    this.finishShowTick = null;
    this.awarded = true; // settleRace() must never pay out a wrecked race
    this.awardView = undefined;
    this.ui = 'finished';
    this.menus.showFinish(this.buildGameOver);
  }

  private readonly buildGameOver = (): FinishData => {
    const race = this.race;
    const you = race.standings().find((s) => s.racer.isPlayer)!;
    return {
      headline: t('gameover.headline'),
      gameOver: { title: t('gameover.title'), detail: t('gameover.detail', { pos: ordinal(you.position), n: race.racers.length }) },
      rows: [],
    };
  };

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
      // the map around the car is still arriving: hold the car (never let it drive through a wall that is not loaded yet), but only for a few seconds
      const mapOk = this.roamGate.open(!this.track.routeRace || this.roamGround(), dt);
      if (mapOk && this.roamHeld) {
        this.roamHeld = false;
        this.hud.setTrackLoading(false);
      }
      let steps = 0;
      while (this.acc >= SIM_DT && steps < 6 && this.ui === 'racing') {
        if (!mapOk) {
          if (!this.roamHeld) {
            this.roamHeld = true;
            this.hud.setTrackLoading(true);
          }
          this.acc = 0;
          break;
        }
        this.stepSim();
        this.acc -= SIM_DT;
        steps++;
      }
      if (steps === 6) this.acc = 0;
    } else {
      // paused, finished or back at the menu: a hold that was showing must not stay on the screen, and the next race gets its full wait
      this.roamGate.reset();
      if (this.roamHeld) {
        this.roamHeld = false;
        this.hud.setTrackLoading(false);
      }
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
    // a destroyed car has no driver any more: it rolls to a stop while the wreck plays out (unless it had already crossed the line)
    if (race.systems.destroyed && !race.playerRacer.finished) Object.assign(this.input, makeInput());
    race.step(this.input);
    if (this.useAutopilot && race.phase === 'racing') {
      // the autopilot cannot reverse out of a wedge (a rocket spin into a wall): put it back on the road, as the rivals are
      this.stuckTicks = Math.abs(race.player.u) < 1.2 ? this.stuckTicks + 1 : 0;
      if (this.stuckTicks > 150) {
        race.sim.resetToRoad(race.player);
        this.stuckTicks = 0;
        this.cameraRig.snap();
      }
    }
    if (this.track.routeRace) this.announceLandmarks(race.player);
    for (const e of race.drainEvents()) this.onRaceEvent(e);
    this.onSystemEvents(race.systems.drainEvents());
    if (this.finishShowTick !== null && race.sim.tick >= this.finishShowTick) this.showResults();
    // armour gone: the race is over for the player, unless the car had already crossed the line (a finish still wins)
    if (race.playerRacer.finished) this.gameOverTick = null;
    else if (race.systems.destroyed && this.gameOverTick === null) this.gameOverTick = race.sim.tick + GAME_OVER_DELAY_TICKS;
    if (this.gameOverTick !== null && race.sim.tick >= this.gameOverTick) this.showGameOver();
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
          this.hud.toast(t(this.race.systems.destroyed ? 'toast.destroyed' : 'toast.wrecked'), 1600);
          if (!store.save.settings.reduceMotion) this.cameraRig.addShake(1);
          break;
        case 'horseCall':
          this.audio.play('neigh');
          this.hud.toast(t('toast.mounted'), 1800);
          break;
        case 'copKo':
          this.audio.play('ko');
          break;
        case 'bikeCall':
          this.audio.play('bikecall');
          this.hud.toast(t('toast.bikers'), 1800);
          this.fx.callout(t('callout.bikers'), 'blue');
          break;
        case 'taserZap':
          this.audio.play('zap');
          this.hud.toast(t('toast.taser'), 1400);
          this.fx.callout(t('callout.taser'), 'cyan');
          this.fx.setTased(1.15);
          if (!store.save.settings.reduceMotion) this.cameraRig.addShake(0.3);
          this.gamepad.rumble(0.6, 260);
          break;
        case 'laserShot': {
          const d = Math.hypot(e.x - this.race.player.x, e.z - this.race.player.z);
          this.audio.play('laser', Math.max(0.2, 1 - d / 70));
          break;
        }
        case 'bikeKo':
          this.audio.play('ko');
          this.fx.callout(t('callout.bikeDown'), 'yellow');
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

  /**
   * A car that has taken a beating looks it: the paint goes sooty and dull below 70 armour (and a car that has been wrecked stays a little burnt),
   * and below 45 the bonnet pours out smoke, thicker the lower it gets, with flames at the very end. Cosmetic only: never touches the sim.
   */
  private showDamage(visual: CarVisual, dt: number): void {
    const systems = this.race.systems;
    const armor = this.debugArmor ?? systems.armor;
    const scorched = Math.min(0.45, systems.wrecks * 0.15);
    visual.setDamage(Math.max(clamp((70 - armor) / 70, 0, 1), scorched));
    const hurt = clamp((45 - armor) / 45, 0, 1);
    if (hurt <= 0 || dt <= 0 || this.ui !== 'racing' || !this.actors) {
      this.smokeOwed = 0;
      return;
    }
    this.smokeOwed += dt * (5 + 26 * hurt);
    // in the hood camera the smoke starts further ahead and is thinner, with no flames, so it drifts across the view instead of blocking the road
    const hood = this.cameraRig.mode === 2;
    visual.bonnetWorld(this.muzzle, hood ? 2.2 : 0.9);
    const strength = hood ? Math.min(hurt, 0.6) : hurt;
    for (let n = 0; this.smokeOwed >= 1 && n < 4; n++, this.smokeOwed -= 1) this.actors.fx.engineSmoke(this.muzzle.x, this.muzzle.y, this.muzzle.z, strength);
    this.smokeOwed = Math.min(this.smokeOwed, 1);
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
      const cl = this.track.centerline;
      const half = v.lat >= 0 ? cl.halfR[v.segIndex] : cl.halfL[v.segIndex];
      view.fx?.update(v, dt, groundY, half !== undefined && Math.abs(v.lat) < half + 0.4);
      if (v.scrape > 0 && this.ui === 'racing') this.scrapeSparks(view.visual.rig.root, v, i === race.playerIndex);
    }
    this.skids?.flush();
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
      const wantGun = this.ui === 'racing' && systems.weapon === 'gun';
      this.views[race.playerIndex]?.visual.setWeapons(true, systems.gunYaw, wantGun && this.input.fire && systems.rounds > 0);
      // the rivals' roof weapons are shown when they are close enough to matter (the far ones would only cost draw calls); the turret follows the simulation's aim
      for (let i = 0; i < this.views.length; i++) {
        if (i === race.playerIndex) continue;
        const rv = vs[i];
        const aim = systems.rivalAim[i];
        const near = !!rv && Math.hypot(rv.x - race.player.x, rv.z - race.player.z) < 85;
        this.views[i]!.visual.setWeapons(near && this.ui === 'racing', aim?.yaw ?? 0, !!aim && aim.firing > 0);
      }
      this.policeViews.forEach((pvw) => pvw.setWeapons(true, 0, false));
    }
    const pi = race.playerIndex;
    const pv = vs[pi]!;
    const playerView = this.views[pi]!;
    this.showDamage(playerView.visual, dt);
    const psf = this.surfaceOf(pv);
    this.carPos.set(pv.px + (pv.x - pv.px) * alpha, this.track.ground ? this.roamY : psf.y, pv.pz + (pv.z - pv.pz) * alpha);
    this.bikers?.update(systems.bikers, nowS, dt, (x, z, ps) => this.groundYAt(x, z, ps), this.carPos);
    const heading = lerpAngle(pv.ph, pv.h, alpha);
    this.cameraRig.lookBack = this.keyboard.lookBack || this.debugLookBack;
    this.cameraRig.update(pv, this.carPos, heading, playerView.visual.rig, Math.max(dt, 0.0001));
    if (this.ui === 'setup') {
      // the showroom: the camera circles the player's car, framed in the space the panels leave free (still, at a three-quarter view, with reduced motion)
      const cam = this.cameraRig.camera;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const aspect = w / Math.max(1, h);
      const hf = this.homeFrameNow(w, h);
      const tanHalf = Math.tan((cam.fov * Math.PI) / 360);
      const dist = homeDistance(hf, aspect, tanHalf);
      const side = (hf.cx - 0.5) * 2 * dist * tanHalf * aspect; // metres to the right of the screen centre the car should sit
      const lift = (hf.cy - 0.5) * 2 * dist * tanHalf; // and down; a negative value lifts the car up the screen
      const a = prefersReducedMotion() ? 0.7 : performance.now() / 6500;
      cam.position.set(this.carPos.x + Math.sin(a) * dist, this.carPos.y + 2.1, this.carPos.z + Math.cos(a) * dist);
      cam.lookAt(this.carPos.x - Math.cos(a) * side, this.carPos.y + 0.7 + lift, this.carPos.z + Math.sin(a) * side);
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
    }
    this.atmosphere.follow(this.cameraRig.camera.position, this.carPos);
    this.world.update(performance.now() / 1000, race.sim, night);
    this.rain?.update(performance.now() / 1000, this.cameraRig.camera.position);
    this.districtWorld?.update(night, this.cameraRig.camera.position, this.atmosphere.rain);
    if (this.ui === 'racing') {
      // scenery that notices a fast car going by (officers, browsers, a scooter rider); cosmetic, never touches the race
      this.districtWorld?.street?.update(dt, race.time, { x: pv.x, z: pv.z, speed: pv.u }, this.streetHooks);
    }
    // pigeons, steam and leaves keep going behind the menus too (the aerial orbit still shows the street)
    this.districtWorld?.ambient?.update(dt, { x: pv.x, z: pv.z, speed: Math.abs(pv.u) }, night, this.atmosphere.rain);
    if (this.headlight) this.headlight.intensity = night > 0.5 ? 220 : 0;
    setHeadlightLevel(Math.min(1, Math.max(0, (night - 0.2) / 0.6)) * (0.5 + this.atmosphere.rain * 0.5));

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
    if (this.post) {
      // speed rushes the edges of the picture; reduced-motion players keep a still frame
      const rush = prefersReducedMotion() || this.ui !== 'racing' || this.cameraRig.mode === 3 ? 0 : Math.min(1, Math.max(0, (pv.u - 22) / 50) + (pv.nitroOn || pv.boostTime > 0 ? 0.3 : 0));
      this.post.setDynamics(rush, this.atmosphere.night, this.atmosphere.rain);
      this.post.setSun(this.atmosphere.sunDirection, this.atmosphere.sun.color);
      if (this.wetRoad && this.atmosphere.rain > 0.01) {
        const cam = this.cameraRig.camera;
        cam.updateMatrixWorld();
        this.wetRoad.update(this.renderer, this.scene, cam, this.carPos.y + (this.districtWorld ? 0.11 : 0.02), this.carPos, performance.now() / 1000, dt, !this.post.degraded, this.rain ? [this.rain.object] : []);
      }
      this.post.render(dt);
    } else {
      this.renderer.render(this.scene, this.cameraRig.camera);
    }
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
    for (const bk of systems.bikers) {
      if (bk.active && bk.state !== 'ko') siren = Math.max(siren, Math.max(0, 0.85 - Math.hypot(bk.x - p.x, bk.z - p.z) / 110));
    }
    this.fx.setSiren(racing ? Math.min(1, siren * 0.85) : 0);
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
    this.post?.setSize(w, h);
    this.cameraRig.resize(w / h);
  }

  private toScreen(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    this.ndc.set(x, y, z).project(this.cameraRig.camera);
    return { x: (this.ndc.x * 0.5 + 0.5) * window.innerWidth, y: (-this.ndc.y * 0.5 + 0.5) * window.innerHeight, visible: this.ndc.z < 1 && Math.abs(this.ndc.x) < 1.1 && Math.abs(this.ndc.y) < 1.1 };
  }

  private onLanguageChanged(): void {
    this.combatHud?.invalidate();
    this.showroom?.render();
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
        const fx = this.cfg.quality === 'high' ? new VehicleFx(rig, 50, this.fxContext()) : null;
        if (fx) this.scene.add(fx.group);
        this.views[i] = { visual: new CarVisual(rig), fx };
      }),
    );
  }

  private homeFrameAt = 0;
  private homeFrameCur: HomeFrame = { cx: 0.5, cy: 0.5, fw: 1, fh: 1 };
  private homeFrameGoal: HomeFrame = { cx: 0.5, cy: 0.5, fw: 1, fh: 1 };

  /** Where the home screen's panels leave room for the car. Measured a few times a second, and eased so a longer car description never makes the camera jump. */
  private homeFrameNow(w: number, h: number): HomeFrame {
    const now = performance.now();
    if (now - this.homeFrameAt > 300) {
      this.homeFrameAt = now;
      const rect = (id: string): Box | null => document.getElementById(id)?.getBoundingClientRect() ?? null;
      this.homeFrameGoal = homeFrame(w, h, rect('showroom'), rect('cornerKeys'), rect('profileBar'));
    }
    const g = this.homeFrameGoal;
    const c = this.homeFrameCur;
    const k = prefersReducedMotion() ? 1 : 0.12;
    this.homeFrameCur = { cx: c.cx + (g.cx - c.cx) * k, cy: c.cy + (g.cy - c.cy) * k, fw: c.fw + (g.fw - c.fw) * k, fh: c.fh + (g.fh - c.fh) * k };
    return this.homeFrameCur;
  }

  /** Swaps the player's car for another car and paint (the showroom preview and the saved choice). */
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
    const fx = new VehicleFx(rig, 180, this.fxContext());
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
    // a race already built for the old car keeps its constants until the next one starts; the showroom only previews
    this.cameraRig.snap();
  }

  /** The green light: the 1970 Charger rears up on its back wheels (a show of power, nothing more), with a burst of tyre smoke. */
  private launchPlayer(): void {
    const view = this.views[this.race.playerIndex];
    if (!view) return;
    view.visual.startWheelie();
    if (carSpec(view.visual.rig.id)?.wheelie) {
      view.fx?.burst(1.6);
      if (!store.save.settings.reduceMotion) this.cameraRig.addShake(0.5);
      this.audio.play('go');
    }
  }

  /** Road height under a point (for the mounted police, who ride the route's edge). */
  /** The tyre-mark mesh, made on first use, and what a car's effects need to use it. */
  private fxContext(): { skids: SkidMarks; lo: boolean } {
    if (!this.skids) {
      this.skids = new SkidMarks(this.cfg.quality === 'low' ? 1800 : 5000);
      this.scene.add(this.skids.mesh);
    }
    return { skids: this.skids, lo: this.cfg.quality === 'low' };
  }

  /** A car grinding along a wall throws sparks from its flank (only for cars the player can see). */
  private scrapeSparks(root: THREE.Object3D, v: Readonly<{ h: number; scrape: number; scrapeSide: number }>, isPlayer: boolean): void {
    const p = root.position;
    const near = isPlayer || Math.hypot(p.x - this.carPos.x, p.z - this.carPos.z) < 70;
    if (!near) return;
    const sin = Math.sin(v.h);
    const cos = Math.cos(v.h);
    const ox = -cos * v.scrapeSide;
    const oz = sin * v.scrapeSide;
    this.actors?.fx.scrape(p.x + ox * 0.95, p.y + 0.42, p.z + oz * 0.95, sin, cos, ox, oz, v.scrape);
  }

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
          fx: self.fx.state(),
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
            bikers: race.systems.bikers.filter((b) => b.active).length,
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
          drawCalls: self.post?.stats.calls ?? self.renderer.info.render.calls,
          triangles: self.post?.stats.triangles ?? self.renderer.info.render.triangles,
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
      /** QA: what is under a point of the screen (NDC -1..1): mesh name, surface height, and the car's road height. */
      probeScreen(nx: number, ny: number): { name: string; parent: string; mat: string; y: number; carY: number; color: string } | null {
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(nx, ny), self.cameraRig.camera);
        const roots = [self.districtWorld?.group, self.world.group].filter((g): g is THREE.Group => !!g);
        const hit = ray.intersectObjects(roots, true).find((h) => h.object instanceof THREE.Mesh);
        if (!hit) return null;
        const m = (hit.object as THREE.Mesh).material as THREE.MeshStandardMaterial;
        return { name: hit.object.name || hit.object.type, parent: hit.object.parent?.name ?? '', mat: `${m.type}${m.map ? '+map' : ''}${m.vertexColors ? '+vc' : ''} rough=${m.roughness} env=${m.envMap ? 1 : 0}`, y: Math.round(hit.point.y * 1000) / 1000, carY: Math.round(self.carPos.y * 1000) / 1000, color: `#${m.color?.getHexString() ?? '?'}` };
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
      scrapeDemo(side = 1, batches = 14): void {
        // QA: the sparks a car grinding a wall on that side would throw, `batches` frames' worth at once
        const view = self.views[self.race.playerIndex];
        const p = self.race.player;
        if (view) for (let i = 0; i < batches; i++) self.scrapeSparks(view.visual.rig.root, { h: p.h, scrape: 18, scrapeSide: side }, true);
      },
      skidInfo(): { quads: number; visible: boolean } {
        return { quads: self.skids?.count ?? 0, visible: self.skids?.mesh.visible ?? false };
      },
      ambientInfo() {
        const a = self.districtWorld?.ambient;
        if (!a) return null;
        return { stats: a.stats(), manholes: a.plan.manholes.map((m): [number, number, number, boolean] => [m.x, m.y, m.z, m.steams]), flocks: a.plan.flocks.map((f): [number, number, number, number] => [f.x, f.z, f.birds, f.y ?? 0]) };
      },
      fxSlow(scale: number): void {
        Particles.timeScale = scale;
      },
      boomAhead(dist = 14): void {
        // QA: a rocket burst `dist` metres ahead of the car
        const p = self.race.player;
        self.actors?.addBoom(p.x + Math.sin(p.h) * dist, p.z + Math.cos(p.h) * dist);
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
          bikers: sys.bikers.filter((b) => b.active).map((b): [number, number, number, number] => [b.x, self.groundYAt(b.x, b.z, b.ps), b.z, b.h]),
        };
      },
      giveHeat(n: number): void {
        self.race.systems.heat = n;
      },
      setArmor(n: number | null): void {
        self.debugArmor = n;
      },
      damage(n: number): void {
        self.race.systems.damagePlayer(n);
      },
      setShafts(on: boolean, intensity?: number): void {
        if (!self.post) return;
        self.post.shaftsAllowed = on;
        if (intensity !== undefined) self.post.shaftIntensity = intensity;
      },
      sunDir(): [number, number, number] {
        const d = self.atmosphere.sunDirection;
        return [d.x, d.y, d.z];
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
