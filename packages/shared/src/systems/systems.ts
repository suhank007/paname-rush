import { clamp } from '../math';
import { Rng } from '../rng';
import { Autopilot } from '../ai/autopilot';
import { collidePair, SIM_DT } from '../sim/sim';
import { DEFAULT_PARAMS, makeInput, type InputFrame, type SimEvent, type VehicleParams, type VehicleState } from '../sim/types';
import { makeVehicle, placeVehicle, stepVehicle } from '../sim/vehicle';
import { makeSample } from '../track/centerline';
import type { Track } from '../track/track';

/**
 * Phase 5 systems: pedestrians, cartoon weapons, melee, heat and the police chase, wrong-way detection.
 * Everything is cartoon: nobody is hurt. A "KO" knocks a pedestrian over with stars for a few seconds, then they get up;
 * a hit car spins out and recovers. Deterministic (own seeded RNG, fixed step), no DOM, so a server can run it unchanged.
 */

export type PedState = 'walk' | 'ko';
export type WeaponKind = 'gun' | 'blaster' | 'rocket';
/** What can be in the air: the player's three weapons and the police's bullets. */
export type ProjectileKind = 'blaster' | 'rocket' | 'bullet' | 'copBullet' | 'copRocket' | 'laser';
export type MountedState = 'ride' | 'ko' | 'away';
export type BikerState = 'ride' | 'ko' | 'away';
export type ShoutCategory = 'bystander' | 'near' | 'police' | 'rival' | 'busted' | 'wrongWay';

export interface Ped {
  id: number;
  /** Arc length and lateral offset (positive = right of travel) of the pedestrian's spot on the pavement. */
  s: number;
  lat: number;
  dir: 1 | -1;
  speed: number;
  x: number;
  z: number;
  /** Heading of the walk (radians, same convention as vehicles). */
  h: number;
  state: PedState;
  timer: number;
  variant: number;
  shoutCooldown: number;
  /** 0 = walking along the pavement; +1 or -1 = stepping across the road towards the right or the left of travel. */
  cross: number;
  /** Seconds before this pedestrian may step into the road again. */
  crossCd: number;
}

export interface Projectile {
  id: number;
  kind: ProjectileKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  life: number;
  /** Fired by a rival racer (not the police): the client colours it differently. */
  rival?: boolean;
  /** Damage to the player's armour when it lands (bullets) or at the centre of a burst (rockets). */
  dmg?: number;
}

export interface Crate {
  s: number;
  lat: number;
  x: number;
  z: number;
  cooldown: number;
}

/** A police officer on horseback: rides the route's edge, gallops at the player, shoots and wheels round to chase. Cartoon: a hit officer is stunned (stars), never hurt. */
export interface MountedCop {
  id: number;
  active: boolean;
  /** Distance along the route (unwrapped, like a car's progress) and lateral offset (positive = right of travel). */
  ps: number;
  lat: number;
  dir: 1 | -1;
  speed: number;
  x: number;
  z: number;
  h: number;
  state: MountedState;
  /** Seconds left of a stun, or of leaving the scene. */
  timer: number;
  shootCd: number;
  burst: number;
  burstT: number;
  /** Bullets taken since the last stun. */
  hits: number;
  /** Seconds this officer has been in the chase (they give up after a while). */
  age: number;
  /** Phase of the gallop, for the animation. */
  gait: number;
  side: 1 | -1;
}

/**
 * A police motorcycle officer: rides the road, weaves in behind the player's car, fires laser bolts in bursts and, when alongside, zaps the car with a taser
 * beam that drains its armour. A cartoon: a bike that is hit slides over with stars circling the rider, nobody is hurt.
 */
export interface BikerCop {
  id: number;
  active: boolean;
  /** Distance along the route (unwrapped, like a car's progress) and lateral offset (positive = right of travel). */
  ps: number;
  lat: number;
  speed: number;
  x: number;
  z: number;
  h: number;
  state: BikerState;
  /** Seconds left of a crash, or of leaving the scene. */
  timer: number;
  shootCd: number;
  burst: number;
  burstT: number;
  /** Seconds of taser beam left (0 = not zapping) and until the next zap may start. */
  zap: number;
  zapCd: number;
  /** Shots taken since the last crash. */
  hits: number;
  /** Seconds in the chase (they give up after a while). */
  age: number;
  /** Phase of the weaving. */
  weave: number;
  /** Lean of the bike into the turn (radians, positive = to the right of travel) and how far it has toppled when crashed (0..1). */
  roll: number;
  fall: number;
  /** Wheel spin angle for the animation. */
  wheel: number;
  side: 1 | -1;
}

export interface PoliceCar {
  v: VehicleState;
  params: Readonly<VehicleParams>;
  pilot: Autopilot;
  input: InputFrame;
  /** Seconds until the next burst of fire, bullets left in this burst and the gap to the next one. */
  fireCd: number;
  burst: number;
  burstT: number;
  /** Seconds until this patrol car may launch its next rocket (three stars only). */
  rocketCd: number;
  active: boolean;
  /** Blaster hits taken since the last spin-out. */
  hits: number;
  /** Seconds the car has been pinned against the player. */
  bust: number;
  /** Seconds until this car may shout again. */
  shout: number;
  /** Seconds of "backing off" left after a bust or when the heat is gone. */
  retreat: number;
}

export type SystemEventType =
  | 'shot'
  | 'rocket'
  | 'boom'
  | 'punch'
  | 'kick'
  | 'whiff'
  | 'ko'
  | 'bonk'
  | 'busted'
  | 'policeCall'
  | 'policeEscaped'
  | 'crate'
  | 'swap'
  | 'dry'
  | 'shout'
  | 'wrongWay'
  | 'gun'
  | 'ping'
  | 'hit'
  | 'wrecked'
  | 'horseCall'
  | 'copShot'
  | 'copRocket'
  | 'rivalShot'
  | 'rivalRocket'
  | 'copKo'
  | 'bikeCall'
  | 'bikeKo'
  | 'laserShot'
  | 'taserZap';

export interface SystemEvent {
  type: SystemEventType;
  tick: number;
  /** World position of the event (metres). */
  x: number;
  z: number;
  /** Pedestrian id, vehicle index or weapon kind (0 blaster, 1 rocket) depending on `type`. */
  a: number;
  /** Shout category / line index for `shout`. */
  cat?: ShoutCategory;
  line?: number;
}

export const SHOUT_LINES = 6;

interface Target {
  kind: 'ped' | 'car' | 'mounted' | 'biker';
  mounted?: MountedCop;
  biker?: BikerCop;
  ped?: Ped;
  car?: VehicleState;
  police?: PoliceCar;
  d: number;
}

export interface SystemsOptions {
  seed: number;
  /** Pedestrians, weapons and police (false = a plain race, as in Phases 1–4). */
  enabled?: boolean;
  /** Police cars may appear when the player is wanted. */
  police?: boolean;
  params?: Readonly<VehicleParams>;
  weatherGrip?: number;
  /** Constants of the patrol cars, handed out in turn (default: the shared constants). */
  policeParams?: readonly Readonly<VehicleParams>[];
  /** An armoured player car takes half damage from bullets. */
  playerArmoured?: boolean;
  /** How eagerly the rival racers shoot at the player, 0 (never, the default) to about 1.1 (hard). */
  rivalFire?: number;
  /** Zero armour destroys the player's car for good (`destroyed`) instead of spinning it out and patching it up (default false: the unit tests and the tools). */
  wreckEndsRace?: boolean;
}

// tuning --------------------------------------------------------------------------------------------------------
const PED_SPACING: readonly [number, number] = [15, 30];
const PED_MAX = 220;
const KO_SECONDS = 4.2;
const BOLT_SPEED = 78;
const ROCKET_SPEED = 34;
const BOLT_LIFE = 0.9;
const ROCKET_LIFE = 2.2;
const BOLT_COOLDOWN = 0.2;
const ROCKET_COOLDOWN = 0.9;
const PUNCH_REACH = 3.9;
const KICK_REACH = 4.7;
const PUNCH_COOLDOWN = 0.35;
const KICK_COOLDOWN = 0.62;
const HEAT_PER_KO = 20;
const HEAT_PER_POLICE_HIT = 6;
const HEAT_CALM_S = 5;
const HEAT_DECAY = 3.2;
const STAR_AT: readonly [number, number, number] = [16, 44, 74];
const AMMO_MAX = 40;
const ROCKETS_MAX = 6;
const ROCKETS_START = 3;
const COP_ROCKET_SPEED = 62;
const COP_ROCKET_LIFE = 1.9;
const COP_ROCKET_DAMAGE = 16;
const RIVAL_BULLET_DAMAGE = 1.4;
const RIVAL_ROCKET_DAMAGE = 11;
const CRATE_COUNT = 5;
const CRATE_RESPAWN_S = 12;
const CRATE_RADIUS = 2.6;
const BUST_SECONDS = 1.6;
const SPIN_S = 1.2;
const wrapAngle = (a: number): number => {
  let x = a;
  while (x > Math.PI) x -= 2 * Math.PI;
  while (x < -Math.PI) x += 2 * Math.PI;
  return x;
};
const GUN_COOLDOWN = 0.07;
const GUN_SPEED = 135;
const GUN_LIFE = 0.55;
const GUN_SPREAD = 0.026;
const ROUNDS_START = 300;
const ROUNDS_MAX = 400;
const GUN_HITS_TO_SPIN = 9;
const COP_BULLET_SPEED = 100;
const COP_BULLET_LIFE = 0.75;
const COP_BULLET_DAMAGE = 2;
const ARMOR_MAX = 100;
const MOUNTED_MAX = 2;
const MOUNTED_RIDE = 16;
const MOUNTED_GALLOP = 24;
const BIKER_MAX = 3;
const LASER_SPEED = 98;
const LASER_LIFE = 0.75;
const LASER_DAMAGE = 3.4;
const TASER_REACH = 11;
const TASER_START = 8.5;
const TASER_SECONDS = 1.15;
const TASER_DPS = 17;

const targetX = (t: Target): number => (t.kind === 'ped' ? t.ped!.x : t.kind === 'mounted' ? t.mounted!.x : t.kind === 'biker' ? t.biker!.x : t.car!.x);
const targetZ = (t: Target): number => (t.kind === 'ped' ? t.ped!.z : t.kind === 'mounted' ? t.mounted!.z : t.kind === 'biker' ? t.biker!.z : t.car!.z);

/** The pedestrian spot just outside the race barrier. */
const PED_OFFSET = 1.2 + 0.5;

export class Systems {
  readonly peds: Ped[] = [];
  readonly projectiles: Projectile[] = [];
  readonly crates: Crate[] = [];
  readonly police: PoliceCar[] = [];
  readonly mounted: MountedCop[] = [];
  readonly bikers: BikerCop[] = [];
  weapon: WeaponKind = 'gun';
  /** Machine-gun rounds; `ammo` is the stun blaster's. */
  rounds = ROUNDS_START;
  /** The player's armour, 0..100: bullets from the police wear it down; at zero the car spins out and is patched up (or, with `wreckEndsRace`, is destroyed). */
  armor = ARMOR_MAX;
  wrecks = 0;
  /** With `wreckEndsRace`: the armour ran out and the car is destroyed. It stays true, takes no more damage and does not recover. */
  destroyed = false;
  private readonly wreckEnds: boolean;
  ammo = 24;
  rockets = ROCKETS_START;
  /** Where the machine gun is pointing relative to the car's heading (radians), for the turret; zero when it has not fired lately. */
  gunYaw = 0;
  private gunYawT = 0;
  private rocketCd = 0;
  private readonly rivalFire: number;
  private rivalRocketCd = 4;
  /** Where each rival's turret points (radians from its heading), how long its muzzle still flashes and how long its pod still kicks: for the client's drawing. */
  readonly rivalAim: Array<{ yaw: number; firing: number; kick: number }> = [];
  private readonly rivalGun: Array<{ fireCd: number; burst: number; burstT: number; rocketCd: number }> = [];
  heat = 0;
  kos = 0;
  /** Times the police caught the player this race. */
  busts = 0;
  wrongWay = false;
  /** Seconds of "BUSTED" overlay left (for the HUD). */
  bustedFlash = 0;
  private events: SystemEvent[] = [];
  private readonly rng: Rng;
  private readonly enabled: boolean;
  private readonly policeOn: boolean;
  private readonly params: Readonly<VehicleParams>;
  private readonly weatherGrip: number;
  private readonly tmp = makeSample();
  private tick = 0;
  private cooldown = 0;
  private punchCd = 0;
  private lastPunch = false;
  private lastKick = false;
  private lastSwap = false;
  private calm = 0;
  private shoutCd = 0;
  private wrongTicks = 0;
  private rightTicks = 0;
  private nextId = 1;
  private readonly wallProbe = { nx: 0, nz: 0, depth: 0 };
  private spawnCd = 0;
  private policeNoBust = 0;
  private mountedCd = 0;
  private bikerCd = 0;
  private armorT = 0;
  private readonly policeParams: readonly Readonly<VehicleParams>[];
  private readonly armourK: number;
  private readonly bulletHits = new Map<number, { n: number; t: number }>();

  constructor(
    private readonly track: Track,
    private readonly vehicles: VehicleState[],
    private readonly playerIndex: number,
    opts: SystemsOptions,
  ) {
    this.rng = new Rng((opts.seed ^ 0x5eed) * 2654435761);
    this.enabled = opts.enabled ?? true;
    this.policeOn = opts.police ?? true;
    this.params = opts.params ?? DEFAULT_PARAMS;
    this.weatherGrip = opts.weatherGrip ?? 1;
    this.policeParams = opts.policeParams ?? [];
    this.armourK = opts.playerArmoured ? 0.5 : 1;
    this.wreckEnds = opts.wreckEndsRace ?? false;
    this.rivalFire = opts.rivalFire ?? 0;
    for (let i = 0; i < vehicles.length; i++) {
      this.rivalAim.push({ yaw: 0, firing: 0, kick: 0 });
      this.rivalGun.push({ fireCd: 2 + (i % 4) * 0.8, burst: 0, burstT: 0, rocketCd: 9 + (i % 5) * 2.5 });
    }
    if (this.enabled) {
      this.spawnPeds();
      this.spawnCrates();
    }
  }

  get player(): VehicleState {
    return this.vehicles[this.playerIndex]!;
  }

  /** 0..3 stars. */
  get stars(): number {
    return this.heat >= STAR_AT[2] ? 3 : this.heat >= STAR_AT[1] ? 2 : this.heat >= STAR_AT[0] ? 1 : 0;
  }

  get activePolice(): PoliceCar[] {
    return this.police.filter((p) => p.active);
  }

  drainEvents(): SystemEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ----------------------------------------------------------------------------------------------- setup

  private spawnPeds(): void {
    const cl = this.track.centerline;
    const start = this.rng.range(8, 30);
    for (const side of [1, -1] as const) {
      let at = start + (side === 1 ? 0 : 20);
      while (at < cl.length - 10 && this.peds.length < PED_MAX) {
        cl.at(at, this.tmp);
        const half = side === 1 ? this.tmp.halfR : this.tmp.halfL;
        const lat = side * (half + PED_OFFSET);
        const ped: Ped = {
          id: this.nextId++,
          s: at,
          lat,
          dir: this.rng.next() < 0.5 ? 1 : -1,
          speed: this.rng.range(0.7, 1.5),
          x: 0,
          z: 0,
          h: 0,
          state: 'walk',
          timer: 0,
          variant: this.rng.int(0, 7),
          shoutCooldown: 0,
          cross: 0,
          crossCd: (this.nextId * 7) % 12, // from the id, not the random stream: the old routes' pedestrians stay exactly as they were
        };
        this.place(ped);
        at += this.rng.range(PED_SPACING[0], PED_SPACING[1]);
        // on a real street the pavement may be a facade: keep only the pedestrians who stand in the open
        if (this.track.ground && this.track.ground.queryCircle(ped.x, ped.z, 0.7, this.wallProbe)) continue;
        this.peds.push(ped);
      }
    }
  }

  private spawnCrates(): void {
    const cl = this.track.centerline;
    for (let k = 0; k < CRATE_COUNT; k++) {
      const s = cl.length * ((k + 0.62) / CRATE_COUNT);
      cl.at(s, this.tmp);
      const lat = (k % 2 ? -1 : 1) * Math.min(this.tmp.halfL, this.tmp.halfR) * 0.55;
      this.crates.push({
        s,
        lat,
        x: this.tmp.x - Math.cos(this.tmp.h) * lat,
        z: this.tmp.z + Math.sin(this.tmp.h) * lat,
        cooldown: 0,
      });
    }
  }

  /** Puts a pedestrian at its (s, lat) spot. */
  private place(p: Ped): void {
    const cl = this.track.centerline;
    cl.at(p.s, this.tmp);
    if (p.cross !== 0) {
      // stepping across the road: the lateral offset is free, the pedestrian faces the way they walk
      p.x = this.tmp.x - Math.cos(this.tmp.h) * p.lat;
      p.z = this.tmp.z + Math.sin(this.tmp.h) * p.lat;
      p.h = this.tmp.h - p.cross * (Math.PI / 2);
      return;
    }
    // the lateral offset follows the local road width so the pedestrian stays just outside the barrier
    const side = p.lat >= 0 ? 1 : -1;
    const half = side === 1 ? this.tmp.halfR : this.tmp.halfL;
    p.lat = side * (half + PED_OFFSET);
    p.x = this.tmp.x - Math.cos(this.tmp.h) * p.lat;
    p.z = this.tmp.z + Math.sin(this.tmp.h) * p.lat;
    p.h = p.dir === 1 ? this.tmp.h : this.tmp.h + Math.PI;
  }

  // ------------------------------------------------------------------------------------------------ step

  /** Advances the systems one tick (call right after the sim step). `input` is the player's controls. */
  step(input: InputFrame, racing: boolean): void {
    if (!this.enabled) {
      this.tick++;
      return;
    }
    const dt = SIM_DT;
    const player = this.player;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.rocketCd = Math.max(0, this.rocketCd - dt);
    this.gunYawT = Math.max(0, this.gunYawT - dt);
    if (this.gunYawT <= 0) this.gunYaw = 0;
    this.punchCd = Math.max(0, this.punchCd - dt);
    this.shoutCd = Math.max(0, this.shoutCd - dt);
    this.bustedFlash = Math.max(0, this.bustedFlash - dt);
    this.policeNoBust = Math.max(0, this.policeNoBust - dt);

    if (racing) {
      const swap = input.swap && !this.lastSwap;
      if (swap) {
        this.weapon = this.weapon === 'gun' ? 'blaster' : 'gun';
        this.emit('swap', player.x, player.z, this.weapon === 'blaster' ? 0 : 2);
      }
      this.lastSwap = input.swap;
      if (input.fire && this.cooldown <= 0) this.fire();
      if (input.rocket && this.rocketCd <= 0) this.fireRocket();
      const punch = input.punch && !this.lastPunch;
      const kick = input.kick && !this.lastKick;
      if ((punch || kick) && this.punchCd <= 0) this.melee(kick ? 'kick' : 'punch');
      this.lastPunch = input.punch;
      this.lastKick = input.kick;
    }

    this.stepProjectiles(dt);
    this.stepPeds(dt, racing);
    this.stepCrates(dt);
    this.stepHeat(dt, racing);
    this.stepPolice(dt, racing);
    this.stepMounted(dt, racing);
    this.stepBikers(dt, racing);
    this.stepRivals(dt, racing);
    this.stepDamage(dt);
    this.stepWrongWay();
    this.tick++;
  }

  private emit(type: SystemEventType, x: number, z: number, a = 0, cat?: ShoutCategory, line?: number): void {
    const e: SystemEvent = { type, tick: this.tick, x, z, a };
    if (cat !== undefined) e.cat = cat;
    if (line !== undefined) e.line = line;
    this.events.push(e);
  }

  private shout(cat: ShoutCategory, x: number, z: number, force = false): void {
    if (!force && this.shoutCd > 0) return;
    this.shoutCd = 0.9;
    this.emit('shout', x, z, 0, cat, this.rng.int(0, SHOUT_LINES - 1));
  }

  // ------------------------------------------------------------------------------------------- targets

  /** Everything the player can hit: pedestrians (standing), rivals and police cars. */
  private nearestTarget(maxDist: number, coneCos: number, vehiclesOnly = false): Target | null {
    const p = this.player;
    const fx = Math.sin(p.h);
    const fz = Math.cos(p.h);
    let best = null as Target | null;
    const consider = (x: number, z: number, make: (d: number) => Target): void => {
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > maxDist || d < 0.01) return;
      if ((dx * fx + dz * fz) / d < coneCos) return;
      if (!best || d < best.d) best = make(d);
    };
    if (!vehiclesOnly) for (const ped of this.peds) if (ped.state === 'walk') consider(ped.x, ped.z, (d) => ({ kind: 'ped', ped, d }));
    for (const mc of this.mounted) if (mc.active && mc.state === 'ride') consider(mc.x, mc.z, (d) => ({ kind: 'mounted', mounted: mc, d }));
    for (const bk of this.bikers) if (bk.active && bk.state === 'ride') consider(bk.x, bk.z, (d) => ({ kind: 'biker', biker: bk, d }));
    for (let i = 0; i < this.vehicles.length; i++) {
      if (i === this.playerIndex) continue;
      const car = this.vehicles[i]!;
      consider(car.x, car.z, (d) => ({ kind: 'car', car, d }));
    }
    for (const pc of this.police) if (pc.active) consider(pc.v.x, pc.v.z, (d) => ({ kind: 'car', car: pc.v, police: pc, d }));
    return best;
  }

  // ---------------------------------------------------------------------------------------------- weapons

  private fire(): void {
    const p = this.player;
    if (this.weapon === 'gun') {
      this.fireGun();
      return;
    }
    if (this.weapon === 'blaster' ? this.ammo <= 0 : this.rockets <= 0) {
      this.cooldown = 0.4;
      this.emit('dry', p.x, p.z, this.weapon === 'blaster' ? 0 : 1);
      return;
    }
    // gentle aim assist: bend the shot towards the nearest target within 22 degrees of straight ahead
    let dx = Math.sin(p.h);
    let dz = Math.cos(p.h);
    const t = this.nearestTarget(46, Math.cos((22 * Math.PI) / 180));
    if (t) {
      const tx = targetX(t);
      const tz = targetZ(t);
      const d = Math.hypot(tx - p.x, tz - p.z) || 1;
      dx = (tx - p.x) / d;
      dz = (tz - p.z) / d;
    }
    const speed = this.weapon === 'blaster' ? BOLT_SPEED : ROCKET_SPEED;
    this.projectiles.push({
      id: this.nextId++,
      kind: this.weapon,
      x: p.x + Math.sin(p.h) * 2.2,
      z: p.z + Math.cos(p.h) * 2.2,
      vx: dx * speed + p.vx * 0.5,
      vz: dz * speed + p.vz * 0.5,
      life: this.weapon === 'blaster' ? BOLT_LIFE : ROCKET_LIFE,
    });
    if (this.weapon === 'blaster') {
      this.ammo--;
      this.cooldown = BOLT_COOLDOWN;
      this.emit('shot', p.x, p.z, 0);
    } else {
      this.rockets--;
      this.cooldown = ROCKET_COOLDOWN;
      this.emit('rocket', p.x, p.z, 1);
    }
  }

  /** A rocket from the launcher on the roof (its own button): flies straight with a little aim assist, bursts where it lands or hits. */
  private fireRocket(): void {
    const p = this.player;
    if (this.rockets <= 0) {
      this.rocketCd = 0.4;
      this.emit('dry', p.x, p.z, 1);
      return;
    }
    let dx = Math.sin(p.h);
    let dz = Math.cos(p.h);
    const t = this.nearestTarget(60, Math.cos((20 * Math.PI) / 180), true);
    if (t) {
      const tx = targetX(t);
      const tz = targetZ(t);
      const d = Math.hypot(tx - p.x, tz - p.z) || 1;
      dx = (tx - p.x) / d;
      dz = (tz - p.z) / d;
    }
    this.projectiles.push({
      id: this.nextId++,
      kind: 'rocket',
      x: p.x + Math.sin(p.h) * 2.4,
      z: p.z + Math.cos(p.h) * 2.4,
      vx: dx * ROCKET_SPEED + p.vx * 0.6,
      vz: dz * ROCKET_SPEED + p.vz * 0.6,
      life: ROCKET_LIFE,
    });
    this.rockets--;
    this.rocketCd = ROCKET_COOLDOWN;
    this.emit('rocket', p.x, p.z, 1);
  }

  /** A patrol car's rocket: fast and nearly straight at the player (leading a little); the player can dodge it. */
  private fireCopRocket(x: number, z: number, rival = false): void {
    const p = this.player;
    const d = Math.hypot(p.x - x, p.z - z) || 1;
    const lead = d / COP_ROCKET_SPEED;
    const ax = p.x + p.vx * lead * 0.85 - x;
    const az = p.z + p.vz * lead * 0.85 - z;
    const al = Math.hypot(ax, az) || 1;
    const a = (this.rng.next() - 0.5) * 0.09;
    const dx = ax / al;
    const dz = az / al;
    this.projectiles.push({ id: this.nextId++, kind: 'copRocket', x, z, vx: (dx * Math.cos(a) - dz * Math.sin(a)) * COP_ROCKET_SPEED, vz: (dx * Math.sin(a) + dz * Math.cos(a)) * COP_ROCKET_SPEED, life: COP_ROCKET_LIFE, rival, dmg: rival ? RIVAL_ROCKET_DAMAGE : COP_ROCKET_DAMAGE });
    if (!rival) this.emit('copRocket', x, z, 1);
  }

  /** The automatic machine gun: hold fire for a stream of rounds (about 14 a second) that hit other vehicles, never pedestrians. */
  private fireGun(): void {
    const p = this.player;
    if (this.rounds <= 0) {
      this.cooldown = 0.4;
      this.emit('dry', p.x, p.z, 2);
      return;
    }
    let dx = Math.sin(p.h);
    let dz = Math.cos(p.h);
    const t = this.nearestTarget(70, Math.cos((9 * Math.PI) / 180), true);
    if (t) {
      const tx = targetX(t);
      const tz = targetZ(t);
      // lead the target a little by its own motion, so a stream along a moving car lands
      const d = Math.hypot(tx - p.x, tz - p.z) || 1;
      const lead = d / GUN_SPEED;
      const vx = t.kind === 'car' ? t.car!.vx - p.vx : 0;
      const vz = t.kind === 'car' ? t.car!.vz - p.vz : 0;
      const ax = tx + vx * lead - p.x;
      const az = tz + vz * lead - p.z;
      const al = Math.hypot(ax, az) || 1;
      dx = ax / al;
      dz = az / al;
    }
    this.gunYaw = wrapAngle(Math.atan2(dx, dz) - p.h);
    this.gunYawT = 0.5;
    const a = (this.rng.next() - 0.5) * 2 * GUN_SPREAD;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const bx = dx * ca - dz * sa;
    const bz = dx * sa + dz * ca;
    this.projectiles.push({
      id: this.nextId++,
      kind: 'bullet',
      x: p.x + Math.sin(p.h) * 2.2,
      z: p.z + Math.cos(p.h) * 2.2,
      vx: bx * GUN_SPEED + p.vx * 0.6,
      vz: bz * GUN_SPEED + p.vz * 0.6,
      life: GUN_LIFE,
    });
    this.rounds--;
    this.cooldown = GUN_COOLDOWN;
    this.emit('gun', p.x, p.z, 2);
  }

  /** A police bullet (from a car or a horse) leaves `x, z` aimed at the player, leading by the player's motion. */
  private fireAtPlayer(x: number, z: number, speed: number, spread: number, life: number, rival = false): void {
    const p = this.player;
    const d = Math.hypot(p.x - x, p.z - z) || 1;
    const lead = d / speed;
    const ax = p.x + p.vx * lead - x;
    const az = p.z + p.vz * lead - z;
    const al = Math.hypot(ax, az) || 1;
    const a = (this.rng.next() - 0.5) * 2 * spread;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const dx = ax / al;
    const dz = az / al;
    this.projectiles.push({ id: this.nextId++, kind: 'copBullet', x, z, vx: (dx * ca - dz * sa) * speed, vz: (dx * sa + dz * ca) * speed, life, rival, dmg: rival ? RIVAL_BULLET_DAMAGE : COP_BULLET_DAMAGE });
    if (!rival) this.emit('copShot', x, z, 0);
  }

  private stepProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const b = this.projectiles[i]!;
      // sub-step so a fast bolt cannot tunnel through a pedestrian
      const steps = 3;
      let hit = false;
      for (let k = 0; k < steps && !hit; k++) {
        b.x += (b.vx * dt) / steps;
        b.z += (b.vz * dt) / steps;
        hit = this.projectileHit(b);
      }
      b.life -= dt;
      if (hit || b.life <= 0) {
        if (b.kind === 'rocket' && !hit) this.explode(b.x, b.z);
        else if (b.kind === 'copRocket' && !hit) this.explodeCop(b.x, b.z, b.dmg ?? COP_ROCKET_DAMAGE);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private projectileHit(b: Projectile): boolean {
    if (b.kind === 'laser') {
      if (Math.hypot(this.player.x - b.x, this.player.z - b.z) < 1.4) {
        this.playerHit(b.dmg ?? LASER_DAMAGE);
        return true;
      }
      // a laser meant for the player can catch a rival who is in the way: a spin, no heat
      for (let i = 0; i < this.vehicles.length; i++) {
        if (i === this.playerIndex) continue;
        const car = this.vehicles[i]!;
        if (Math.hypot(car.x - b.x, car.z - b.z) < 1.5) {
          this.emit('ping', car.x, car.z, car.id);
          if (car.stun <= 0) {
            this.spin(car, 0.8);
            this.emit('bonk', car.x, car.z, car.id);
          }
          return true;
        }
      }
      return false;
    }
    if (b.kind === 'copRocket') {
      const d = Math.hypot(this.player.x - b.x, this.player.z - b.z);
      if (d < 2.1) {
        this.explodeCop(b.x, b.z, b.dmg ?? COP_ROCKET_DAMAGE);
        return true;
      }
      return false;
    }
    if (b.kind === 'copBullet') {
      if (Math.hypot(this.player.x - b.x, this.player.z - b.z) < 1.35) {
        this.playerHit(b.dmg ?? COP_BULLET_DAMAGE);
        return true;
      }
      return false;
    }
    if (b.kind === 'bullet') {
      // the machine gun only ever hits vehicles and the mounted officers: no pedestrian is in its way
      for (let i = 0; i < this.vehicles.length; i++) {
        if (i === this.playerIndex) continue;
        const car = this.vehicles[i]!;
        if (Math.hypot(car.x - b.x, car.z - b.z) < 1.5) {
          this.bulletHit(car, null);
          return true;
        }
      }
      for (const pc of this.police) {
        if (pc.active && Math.hypot(pc.v.x - b.x, pc.v.z - b.z) < 1.5) {
          this.bulletHit(pc.v, pc);
          return true;
        }
      }
      for (const bk of this.bikers) {
        if (bk.active && bk.state === 'ride' && Math.hypot(bk.x - b.x, bk.z - b.z) < 1.2) {
          this.emit('ping', bk.x, bk.z, 0);
          this.addHeat(0.8);
          bk.hits++;
          if (bk.hits >= 5) this.koBiker(bk, 3.2);
          return true;
        }
      }
      for (const mc of this.mounted) {
        if (mc.active && mc.state === 'ride' && Math.hypot(mc.x - b.x, mc.z - b.z) < 1.3) {
          this.emit('ping', mc.x, mc.z, 0);
          this.addHeat(0.8);
          mc.hits++;
          if (mc.hits >= 6) this.koMounted(mc, 3.4);
          return true;
        }
      }
      return false;
    }
    const radius = b.kind === 'rocket' ? 1.6 : 1.05;
    for (const ped of this.peds) {
      if (ped.state !== 'walk') continue;
      if (Math.hypot(ped.x - b.x, ped.z - b.z) < radius) {
        if (b.kind === 'rocket') this.explode(b.x, b.z);
        else this.knockOut(ped);
        return true;
      }
    }
    for (let i = 0; i < this.vehicles.length; i++) {
      if (i === this.playerIndex) continue;
      const car = this.vehicles[i]!;
      if (Math.hypot(car.x - b.x, car.z - b.z) < radius + 0.7) {
        if (b.kind === 'rocket') this.explode(b.x, b.z);
        else this.hitCar(car, null, 'bolt');
        return true;
      }
    }
    for (const pc of this.police) {
      if (!pc.active) continue;
      if (Math.hypot(pc.v.x - b.x, pc.v.z - b.z) < radius + 0.7) {
        if (b.kind === 'rocket') this.explode(b.x, b.z);
        else this.hitCar(pc.v, pc, 'bolt');
        return true;
      }
    }
    for (const bk of this.bikers) {
      if (bk.active && bk.state === 'ride' && Math.hypot(bk.x - b.x, bk.z - b.z) < radius + 0.4) {
        if (b.kind === 'rocket') this.explode(b.x, b.z);
        else this.koBiker(bk, KO_SECONDS - 0.8);
        return true;
      }
    }
    for (const mc of this.mounted) {
      if (mc.active && mc.state === 'ride' && Math.hypot(mc.x - b.x, mc.z - b.z) < radius + 0.4) {
        if (b.kind === 'rocket') this.explode(b.x, b.z);
        else this.koMounted(mc, KO_SECONDS - 0.6);
        return true;
      }
    }
    return false;
  }

  /** One machine-gun round on a vehicle: they add up; nine in a short time spin a rival out, three times that stuns a police car. */
  private bulletHit(car: VehicleState, police: PoliceCar | null): void {
    this.emit('ping', car.x, car.z, car.id);
    if (police) {
      this.addHeat(1.1);
      police.hits += 0.34;
      if (police.hits >= 3) {
        police.hits = 0;
        this.spin(car, 3);
        this.emit('bonk', car.x, car.z, car.id);
      }
      return;
    }
    if (car.stun > 0) return;
    const e = this.bulletHits.get(car.id) ?? { n: 0, t: 0 };
    e.n++;
    e.t = 1.6;
    this.bulletHits.set(car.id, e);
    if (e.n >= GUN_HITS_TO_SPIN) {
      e.n = 0;
      this.spin(car, 1.1);
      this.emit('bonk', car.x, car.z, car.id);
      this.shout('rival', car.x, car.z);
    }
  }

  /** A bullet hits the player's car: a little speed and armour are lost; at zero armour the car spins and is patched up (or is destroyed: see `wreckPlayer`). */
  private playerHit(dmg: number): void {
    if (this.destroyed) return;
    const p = this.player;
    this.armor = Math.max(0, this.armor - dmg * this.armourK);
    this.armorT = 0;
    p.vx *= 0.992;
    p.vz *= 0.992;
    p.impact = Math.max(p.impact, 2);
    this.emit('hit', p.x, p.z, Math.round(this.armor));
    if (this.armor <= 0) this.wreckPlayer(1.3, 30);
  }

  /**
   * The armour ran out. Normally the car spins for `spinSeconds`, loses `nitroLoss` of its nitro and is patched up to 55 armour. With
   * `wreckEndsRace` it is destroyed instead: `destroyed` goes true, once, and the game ends the race for the player.
   */
  private wreckPlayer(spinSeconds: number, nitroLoss: number): void {
    const p = this.player;
    this.wrecks++;
    if (this.wreckEnds) {
      this.destroyed = true;
      this.armor = 0;
    } else {
      this.armor = 55;
      this.spin(p, spinSeconds);
      p.nitro = Math.max(0, p.nitro - nitroLoss);
    }
    this.emit('wrecked', p.x, p.z, this.wrecks);
  }

  /** Armour damage that does not come from a weapon in the world (the QA hook and the tests). Wrecks the car at zero like a bullet does. */
  damagePlayer(dmg: number): void {
    this.playerHit(dmg / this.armourK);
  }

  private stepDamage(dt: number): void {
    this.armorT += dt;
    if (this.armorT > 4 && this.armor < ARMOR_MAX && !this.destroyed) this.armor = Math.min(ARMOR_MAX, this.armor + 5 * dt);
    for (const [id, e] of this.bulletHits) {
      e.t -= dt;
      if (e.t <= 0) this.bulletHits.delete(id);
    }
  }

  /** Firework burst: everyone within 6 m is knocked out or spun round. */
  private explode(x: number, z: number): void {
    this.emit('boom', x, z, 1);
    for (const ped of this.peds) if (ped.state === 'walk' && Math.hypot(ped.x - x, ped.z - z) < 6.5) this.knockOut(ped);
    for (let i = 0; i < this.vehicles.length; i++) {
      if (i === this.playerIndex) continue;
      const car = this.vehicles[i]!;
      if (Math.hypot(car.x - x, car.z - z) < 6.5) this.hitCar(car, null, 'rocket');
    }
    for (const pc of this.police) if (pc.active && Math.hypot(pc.v.x - x, pc.v.z - z) < 6.5) this.hitCar(pc.v, pc, 'rocket');
    for (const mc of this.mounted) if (mc.active && mc.state === 'ride' && Math.hypot(mc.x - x, mc.z - z) < 6.5) this.koMounted(mc, KO_SECONDS);
    for (const bk of this.bikers) if (bk.active && bk.state === 'ride' && Math.hypot(bk.x - x, bk.z - z) < 6.5) this.koBiker(bk, KO_SECONDS);
  }

  /** A police rocket bursts: the player within 6 m loses armour (a direct hit also spins the car), bystanders are knocked over (no heat). */
  private explodeCop(x: number, z: number, dmg = COP_ROCKET_DAMAGE): void {
    this.emit('boom', x, z, 1);
    const p = this.player;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < 6.5) {
      this.playerHit(dmg * (1 - d / 8) * 1.3);
      if (d < 3.2) {
        this.spin(p, 1.0);
        p.vx *= 0.8;
        p.vz *= 0.8;
      }
    }
    for (const ped of this.peds) if (ped.state === 'walk' && Math.hypot(ped.x - x, ped.z - z) < 6.5) this.knockOut(ped, false);
  }

  private koMounted(mc: MountedCop, seconds: number): void {
    if (mc.state !== 'ride') return;
    mc.state = 'ko';
    mc.timer = seconds;
    mc.hits = 0;
    mc.burst = 0;
    this.addHeat(HEAT_PER_KO * 0.6);
    this.emit('copKo', mc.x, mc.z, mc.id);
    this.shout('police', mc.x, mc.z, true);
  }

  private koBiker(bk: BikerCop, seconds: number): void {
    if (bk.state !== 'ride') return;
    bk.state = 'ko';
    bk.timer = seconds;
    bk.hits = 0;
    bk.burst = 0;
    bk.zap = 0;
    this.addHeat(HEAT_PER_KO * 0.5);
    this.emit('bikeKo', bk.x, bk.z, bk.id);
    this.shout('police', bk.x, bk.z, true);
  }

  // -------------------------------------------------------------------------------------------------- hits

  private knockOut(ped: Ped, heat = true): void {
    if (ped.state === 'ko') return;
    ped.state = 'ko';
    ped.timer = KO_SECONDS;
    if (heat) {
      this.kos++;
      this.addHeat(HEAT_PER_KO);
    }
    this.emit('ko', ped.x, ped.z, ped.id);
    if (this.rng.next() < 0.75) this.shout('bystander', ped.x, ped.z);
  }

  /** A car is bonked, shot or fireworked: it spins out; police take three bolts but only one rocket or kick. */
  private hitCar(car: VehicleState, police: PoliceCar | null, how: 'bolt' | 'rocket' | 'punch' | 'kick'): void {
    this.emit('bonk', car.x, car.z, car.id);
    if (police) {
      this.addHeat(HEAT_PER_POLICE_HIT);
      police.hits += how === 'bolt' ? 1 : 3;
      if (police.hits >= 3) {
        police.hits = 0;
        this.spin(car, 3);
      }
      return;
    }
    // rivals: the cartoon spin-out costs a couple of seconds, no heat (it is a race)
    this.spin(car, how === 'punch' ? 0.8 : how === 'kick' ? 1.3 : how === 'rocket' ? 2.0 : 0.9);
    this.shout('rival', car.x, car.z);
  }

  private spin(car: VehicleState, seconds: number): void {
    car.stun = Math.max(car.stun, seconds);
    car.yawRate += (car.id % 2 ? 1 : -1) * 6;
    car.impact = Math.max(car.impact, 6);
  }

  private melee(kind: 'punch' | 'kick'): void {
    const p = this.player;
    const reach = kind === 'kick' ? KICK_REACH : PUNCH_REACH;
    this.punchCd = kind === 'kick' ? KICK_COOLDOWN : PUNCH_COOLDOWN;
    // anything to the side or ahead (not behind) within reach; the nearest wins
    const t = this.nearestTarget(reach, -0.25);
    // which side the limb swings to (visual only): positive = right of travel
    const tx = t ? targetX(t) : 0;
    const tz = t ? targetZ(t) : 0;
    const side = t ? Math.sign((tx - p.x) * -Math.cos(p.h) + (tz - p.z) * Math.sin(p.h)) || 1 : 1;
    this.emit(kind, p.x, p.z, side);
    if (!t) {
      this.emit('whiff', p.x, p.z, kind === 'kick' ? 1 : 0);
      return;
    }
    if (t.kind === 'ped') this.knockOut(t.ped!);
    else if (t.kind === 'mounted') this.koMounted(t.mounted!, KO_SECONDS - 0.8);
    else if (t.kind === 'biker') this.koBiker(t.biker!, KO_SECONDS - 0.4);
    else {
      const car = t.car!;
      const nx = (car.x - p.x) / (t.d || 1);
      const nz = (car.z - p.z) / (t.d || 1);
      const shove = kind === 'kick' ? 7 : 4;
      car.vx += nx * shove;
      car.vz += nz * shove;
      this.hitCar(car, t.police ?? null, kind);
    }
  }

  // ------------------------------------------------------------------------------------------ pedestrians

  private stepPeds(dt: number, racing: boolean): void {
    const p = this.player;
    for (const ped of this.peds) {
      ped.shoutCooldown = Math.max(0, ped.shoutCooldown - dt);
      if (ped.state === 'ko') {
        ped.timer -= dt;
        if (ped.timer <= 0) ped.state = 'walk';
        continue;
      }
      ped.crossCd = Math.max(0, ped.crossCd - dt);
      if (ped.cross !== 0) {
        // across the road at a brisk walk; done when the far pavement is reached
        this.track.centerline.at(ped.s, this.tmp);
        ped.lat += ped.cross * 2.3 * dt;
        const far = ped.cross > 0 ? this.tmp.halfR + PED_OFFSET : -(this.tmp.halfL + PED_OFFSET);
        if ((ped.cross > 0 && ped.lat >= far) || (ped.cross < 0 && ped.lat <= far)) {
          ped.lat = far;
          ped.cross = 0;
          ped.crossCd = 25;
        }
        this.place(ped);
        continue;
      }
      // some pedestrians step into the road when a car is coming, a few seconds ahead of it: "people coming between in the street"
      if (racing && ped.crossCd <= 0 && ped.id % 3 === 0 && p.u > 8) {
        const ahead = this.track.deltaS(p.s, ped.s);
        if (ahead > 14 && ahead < 46) {
          ped.cross = ped.lat > 0 ? -1 : 1;
          ped.crossCd = 30;
        }
      }
      ped.s += ped.dir * ped.speed * dt;
      const L = this.track.centerline.length;
      if (ped.s < 0) ped.s += L;
      else if (ped.s >= L) ped.s -= L;
      this.place(ped);
      // a fast car sweeping past makes a pedestrian yell (once in a while)
      if (racing && ped.shoutCooldown <= 0 && p.u > 20) {
        const d = Math.hypot(ped.x - p.x, ped.z - p.z);
        if (d < 5.5) {
          ped.shoutCooldown = 7;
          if (this.rng.next() < 0.45) this.shout('near', ped.x, ped.z);
        }
      }
    }
  }

  private stepCrates(dt: number): void {
    const p = this.player;
    for (const c of this.crates) {
      if (c.cooldown > 0) {
        c.cooldown = Math.max(0, c.cooldown - dt);
        continue;
      }
      if (Math.hypot(c.x - p.x, c.z - p.z) < CRATE_RADIUS) {
        c.cooldown = CRATE_RESPAWN_S;
        this.ammo = Math.min(AMMO_MAX, this.ammo + 14);
        this.rounds = Math.min(ROUNDS_MAX, this.rounds + 90);
        this.rockets = Math.min(ROCKETS_MAX, this.rockets + 1);
        this.emit('crate', c.x, c.z, 0);
      }
    }
  }

  // ----------------------------------------------------------------------------------------- heat & police

  private addHeat(n: number): void {
    this.heat = Math.min(100, this.heat + n);
    this.calm = 0;
  }

  private stepHeat(dt: number, racing: boolean): void {
    if (!racing) return;
    this.calm += dt;
    if (this.calm > HEAT_CALM_S && this.heat > 0) this.heat = Math.max(0, this.heat - HEAT_DECAY * dt);
  }

  private stepPolice(dt: number, racing: boolean): void {
    if (!this.policeOn) return;
    const player = this.player;
    const wanted = this.stars;
    const active = this.activePolice;
    // call the police: one car per star, spawned behind the player
    this.spawnCd = Math.max(0, this.spawnCd - dt);
    if (racing && wanted > 0 && active.filter((c) => c.retreat <= 0).length < wanted && this.spawnCd <= 0) {
      this.spawnPolice(active.length);
      this.spawnCd = 3.5;
    }
    for (const pc of this.police) {
      if (!pc.active) continue;
      const v = pc.v;
      const gap = player.progress - v.progress; // positive: police behind the player
      const dist = Math.hypot(player.x - v.x, player.z - v.z);
      if (wanted === 0 && pc.retreat <= 0) pc.retreat = 8;
      if (pc.retreat > 0) {
        pc.retreat -= dt;
        pc.pilot.speedScale = 0.55;
        pc.pilot.aimLat = 0;
        if (wanted === 0 && (pc.retreat <= 0 || Math.abs(gap) > 150)) {
          pc.active = false;
          this.emit('policeEscaped', v.x, v.z, v.id);
          continue;
        }
        if (wanted > 0 && pc.retreat <= 0) pc.retreat = 0;
      } else {
        // chase: close the gap from behind, pin alongside, let the player pass if they are behind us
        pc.pilot.speedScale = gap > 0 ? clamp(1 + gap / 85, 1, 1.4) : clamp(1 + gap / 55, 0.45, 1);
        pc.pilot.aimLat = Math.abs(gap) < 30 ? clamp(player.lat, -5.5, 5.5) : 0;
      }
      pc.pilot.useNitro = gap > 20;
      v.nitro = Math.min(100, v.nitro + 6 * dt);
      pc.pilot.drive(v, pc.input);
      stepVehicle(v, pc.input, this.track, pc.params, SIM_DT, [], this.tick, this.weatherGrip);
      this.policeFire(pc, dt, wanted, dist, racing);
      // the police cannot leave the race corridor either; bump into other cars like anyone
      for (let i = 0; i < this.vehicles.length; i++) collidePair(v, this.vehicles[i]!, [] as SimEvent[], this.tick);
      for (const other of this.police) if (other !== pc && other.active) collidePair(v, other.v, [] as SimEvent[], this.tick);

      pc.shout = Math.max(0, pc.shout - dt);
      if (pc.retreat <= 0 && pc.shout <= 0 && dist < 60) {
        pc.shout = 4 + this.rng.range(0, 2);
        this.shout('police', v.x, v.z, true);
      }
      // busted: pinned against the player for a moment
      if (pc.retreat <= 0 && this.policeNoBust <= 0 && dist < 3.4 && Math.abs(v.u - player.u) < 14) pc.bust += dt;
      else pc.bust = Math.max(0, pc.bust - dt * 2);
      if (pc.bust >= BUST_SECONDS) this.busted(pc);
    }
  }

  private spawnPolice(index: number): void {
    const cl = this.track.centerline;
    const player = this.player;
    let pc = this.police.find((c) => !c.active);
    const s = player.progress - (110 + index * 22);
    cl.at(s, this.tmp);
    const lat = (index % 2 ? -1 : 1) * 2.4;
    const x = this.tmp.x - Math.cos(this.tmp.h) * lat;
    const z = this.tmp.z + Math.sin(this.tmp.h) * lat;
    if (!pc) {
      const v = makeVehicle(100 + this.police.length);
      const prm = this.policeParams.length > 0 ? this.policeParams[this.police.length % this.policeParams.length]! : this.params;
      pc = {
        v,
        params: prm,
        pilot: new Autopilot(this.track, { skill: 1.02, lateralG: 20, brakeDecel: 23, useNitro: true, drift: 'tight' }, prm),
        fireCd: 2.5,
        burst: 0,
        burstT: 0,
        rocketCd: 6,
        input: makeInput(),
        active: false,
        hits: 0,
        bust: 0,
        shout: 2,
        retreat: 0,
      };
      this.police.push(pc);
    }
    placeVehicle(pc.v, this.track, x, z, this.tmp.h, s);
    const sp = Math.max(8, player.u * 0.85);
    pc.v.vx = Math.sin(this.tmp.h) * sp;
    pc.v.vz = Math.cos(this.tmp.h) * sp;
    pc.v.u = sp;
    pc.v.nitro = 60;
    pc.v.stun = 0;
    pc.active = true;
    pc.hits = 0;
    pc.bust = 0;
    pc.retreat = 0;
    pc.shout = 1.5;
    pc.fireCd = 2.5;
    pc.burst = 0;
    pc.rocketCd = 5 + this.rng.range(0, 3);
    this.emit('policeCall', x, z, pc.v.id);
  }

  /** From two stars up the patrol cars shoot: a burst of four when the player is ahead and close, then a pause. */
  private policeFire(pc: PoliceCar, dt: number, wanted: number, dist: number, racing: boolean): void {
    pc.rocketCd = Math.max(0, pc.rocketCd - dt);
    pc.fireCd = Math.max(0, pc.fireCd - dt);
    pc.burstT = Math.max(0, pc.burstT - dt);
    if (!racing || wanted < 2 || pc.retreat > 0 || pc.v.stun > 0) {
      pc.burst = 0;
      return;
    }
    const v = pc.v;
    const player = this.player;
    if (pc.burst > 0) {
      if (pc.burstT <= 0 && dist < 60) {
        pc.burst--;
        pc.burstT = 0.1;
        this.fireAtPlayer(v.x + Math.sin(v.h) * 2.2, v.z + Math.cos(v.h) * 2.2, COP_BULLET_SPEED, 0.05, COP_BULLET_LIFE);
      }
      return;
    }
    // three stars: a rocket now and then, when the player is ahead in the car's sights and not too close or too far
    if (wanted >= 3 && pc.rocketCd <= 0 && dist > 22 && dist < 85 && pc.burst === 0) {
      const a = Math.abs(wrapAngle(Math.atan2(player.x - v.x, player.z - v.z) - v.h));
      if (a < 0.35) {
        this.fireCopRocket(v.x + Math.sin(v.h) * 2.4, v.z + Math.cos(v.h) * 2.4);
        pc.rocketCd = 8 + this.rng.range(0, 4);
        return;
      }
    }
    if (pc.fireCd > 0 || dist > 48 || dist < 5) return;
    const ang = Math.abs(wrapAngle(Math.atan2(player.x - v.x, player.z - v.z) - v.h));
    if (ang > 0.5) return;
    pc.burst = 4;
    pc.fireCd = 3.0 + this.rng.range(0, 1.4) - (wanted - 2) * 0.5;
  }

  // ----------------------------------------------------------------------------------------- rival racers

  /**
   * The rivals carry the same roof gun and rocket pod and use them on the player: the turret tracks the player while he is within 49 degrees of the rival's
   * heading, so a rival behind or beside him shoots and one far ahead does not. Bursts of five rounds and now and then a rocket, the pace set by the difficulty;
   * never more than two rivals firing at once, and one rocket in the air every few seconds, so a pack of seven is dangerous but not unfair.
   */
  private stepRivals(dt: number, racing: boolean): void {
    if (this.rivalFire <= 0) return;
    const player = this.player;
    this.rivalRocketCd = Math.max(0, this.rivalRocketCd - dt);
    let bursting = 0;
    for (const g of this.rivalGun) if (g.burst > 0) bursting++;
    for (let i = 0; i < this.vehicles.length; i++) {
      if (i === this.playerIndex) continue;
      const v = this.vehicles[i]!;
      const g = this.rivalGun[i]!;
      const aim = this.rivalAim[i]!;
      aim.firing = Math.max(0, aim.firing - dt);
      aim.kick = Math.max(0, aim.kick - dt);
      g.fireCd = Math.max(0, g.fireCd - dt);
      g.rocketCd = Math.max(0, g.rocketCd - dt);
      g.burstT = Math.max(0, g.burstT - dt);
      const dx = player.x - v.x;
      const dz = player.z - v.z;
      const d = Math.hypot(dx, dz);
      const rel = wrapAngle(Math.atan2(dx, dz) - v.h);
      const inCone = Math.abs(rel) < 0.85 && d < 90;
      aim.yaw = inCone ? clamp(rel, -0.85, 0.85) : aim.yaw * Math.max(0, 1 - 6 * dt);
      if (!racing || !inCone || v.stun > 0) {
        g.burst = 0;
        continue;
      }
      const bx = v.x + Math.sin(v.h + rel) * 1.4;
      const bz = v.z + Math.cos(v.h + rel) * 1.4;
      if (g.burst > 0) {
        if (g.burstT <= 0 && d < 62) {
          g.burst--;
          g.burstT = 0.09;
          aim.firing = 0.13;
          this.fireAtPlayer(bx, bz, COP_BULLET_SPEED, 0.055, COP_BULLET_LIFE, true);
          this.emit('rivalShot', v.x, v.z, i);
        }
        continue;
      }
      if (g.fireCd <= 0 && d > 8 && d < 55 && bursting < 2) {
        g.burst = 5;
        g.fireCd = (3.2 + this.rng.range(0, 2.2)) / this.rivalFire;
        bursting++;
      } else if (this.rivalRocketCd <= 0 && g.rocketCd <= 0 && d > 24 && d < 85) {
        this.fireCopRocket(bx, bz, true);
        g.rocketCd = (16 + this.rng.range(0, 8)) / this.rivalFire;
        this.rivalRocketCd = 7;
        aim.kick = 0.2;
        this.emit('rivalRocket', v.x, v.z, i);
      }
    }
  }

  // ------------------------------------------------------------------------------------- mounted police

  private stepMounted(dt: number, racing: boolean): void {
    if (!this.policeOn || !this.enabled) return;
    const player = this.player;
    const wanted = this.stars;
    const want = wanted >= 2 ? Math.min(MOUNTED_MAX, wanted - 1) : 0;
    const live = this.mounted.filter((m) => m.active && m.state !== 'away').length;
    this.mountedCd = Math.max(0, this.mountedCd - dt);
    if (racing && live < want && this.mountedCd <= 0) {
      this.spawnMounted(live);
      this.mountedCd = 7;
    }
    const cl = this.track.centerline;
    for (const mc of this.mounted) {
      if (!mc.active) continue;
      mc.age += dt;
      const gap = mc.ps - player.progress; // positive: ahead of the player
      if (mc.state === 'ride') {
        if (mc.dir === -1) {
          mc.speed += clamp(MOUNTED_RIDE - mc.speed, -20 * dt, 20 * dt);
          if (gap < -9) mc.dir = 1; // the player has gone by: wheel round
        } else {
          mc.speed += clamp(MOUNTED_GALLOP - mc.speed, -20 * dt, 20 * dt);
        }
        // the officers give up once the heat is gone or they are well behind
        if ((wanted === 0 && mc.age > 4) || (mc.dir === 1 && gap < -110) || mc.age > 40) {
          mc.state = 'away';
          mc.timer = 6;
        }
        mc.shootCd = Math.max(0, mc.shootCd - dt);
        mc.burstT = Math.max(0, mc.burstT - dt);
        const d = Math.hypot(player.x - mc.x, player.z - mc.z);
        if (mc.burst > 0) {
          if (mc.burstT <= 0 && d < 70) {
            mc.burst--;
            mc.burstT = 0.12;
            this.fireAtPlayer(mc.x, mc.z, COP_BULLET_SPEED, 0.06, COP_BULLET_LIFE);
          }
        } else if (racing && mc.shootCd <= 0 && d < 58 && d > 4) {
          mc.burst = 3;
          mc.shootCd = 2.0 + this.rng.range(0, 1.2);
        }
        // run into the horse and the officer is bumped off the road: stars, and the player loses a little speed
        if (d < 1.9) {
          player.vx *= 0.9;
          player.vz *= 0.9;
          player.impact = Math.max(player.impact, 4);
          this.emit('bonk', mc.x, mc.z, player.id);
          this.koMounted(mc, KO_SECONDS - 0.5);
        }
      } else if (mc.state === 'ko') {
        mc.speed *= Math.max(0, 1 - 5 * dt);
        mc.timer -= dt;
        if (mc.timer <= 0) {
          mc.state = 'away';
          mc.timer = 6;
        }
      } else {
        mc.speed += clamp(7 - mc.speed, -10 * dt, 10 * dt);
        mc.timer -= dt;
        if (mc.timer <= 0) mc.active = false;
      }
      mc.ps += mc.dir * mc.speed * dt;
      mc.gait += mc.speed * dt * 0.7;
      // keep to the edge of the road, on the side chosen at the start
      cl.at(mc.ps, this.tmp);
      const half = mc.side === 1 ? this.tmp.halfR : this.tmp.halfL;
      mc.lat += clamp(mc.side * Math.max(0.8, half - 1.6) - mc.lat, -2 * dt, 2 * dt);
      mc.x = this.tmp.x - Math.cos(this.tmp.h) * mc.lat;
      mc.z = this.tmp.z + Math.sin(this.tmp.h) * mc.lat;
      mc.h = mc.dir === 1 ? this.tmp.h : this.tmp.h + Math.PI;
    }
  }

  private spawnMounted(index: number): void {
    const player = this.player;
    let mc = this.mounted.find((m) => !m.active);
    if (!mc) {
      mc = { id: 200 + this.mounted.length, active: false, ps: 0, lat: 0, dir: -1, speed: 0, x: 0, z: 0, h: 0, state: 'ride', timer: 0, shootCd: 0, burst: 0, burstT: 0, hits: 0, age: 0, gait: 0, side: 1 };
      this.mounted.push(mc);
    }
    mc.active = true;
    mc.state = 'ride';
    mc.ps = player.progress + 200 + index * 70;
    mc.side = index % 2 === 0 ? 1 : -1;
    mc.lat = mc.side * 3;
    mc.dir = -1;
    mc.speed = MOUNTED_RIDE;
    mc.shootCd = 1.2;
    mc.burst = 0;
    mc.hits = 0;
    mc.age = 0;
    this.track.centerline.at(mc.ps, this.tmp);
    mc.x = this.tmp.x - Math.cos(this.tmp.h) * mc.lat;
    mc.z = this.tmp.z + Math.sin(this.tmp.h) * mc.lat;
    mc.h = this.tmp.h + Math.PI;
    this.emit('horseCall', mc.x, mc.z, mc.id);
    this.shout('police', mc.x, mc.z, true);
  }

  // ------------------------------------------------------------------------------------------ police bikers

  /** One laser bolt from a biker at the player, leading by the player's motion. */
  private fireLaser(bk: BikerCop): void {
    const p = this.player;
    const x = bk.x + Math.sin(bk.h) * 1.2;
    const z = bk.z + Math.cos(bk.h) * 1.2;
    const d = Math.hypot(p.x - x, p.z - z) || 1;
    const lead = d / LASER_SPEED;
    const ax = p.x + p.vx * lead - x;
    const az = p.z + p.vz * lead - z;
    const al = Math.hypot(ax, az) || 1;
    const a = (this.rng.next() - 0.5) * 2 * 0.04;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const dx = ax / al;
    const dz = az / al;
    this.projectiles.push({ id: this.nextId++, kind: 'laser', x, z, vx: (dx * ca - dz * sa) * LASER_SPEED, vz: (dx * sa + dz * ca) * LASER_SPEED, life: LASER_LIFE, dmg: LASER_DAMAGE });
    this.emit('laserShot', x, z, bk.id);
  }

  /**
   * From the first star the police send motorcycles: up to one per star (three at most), spawned a little behind the player. They close in, weave
   * alongside and zap the car with a taser (it drains armour and slows the car while the beam holds), and fire bursts of laser bolts from range.
   */
  private stepBikers(dt: number, racing: boolean): void {
    if (!this.policeOn || !this.enabled) return;
    const player = this.player;
    const wanted = this.stars;
    const want = wanted >= 1 ? Math.min(BIKER_MAX, wanted) : 0;
    const live = this.bikers.filter((b) => b.active && b.state !== 'away').length;
    this.bikerCd = Math.max(0, this.bikerCd - dt);
    if (racing && live < want && this.bikerCd <= 0) {
      this.spawnBiker(live);
      this.bikerCd = 5;
    }
    const cl = this.track.centerline;
    for (const bk of this.bikers) {
      if (!bk.active) continue;
      bk.age += dt;
      const gap = player.progress - bk.ps; // positive: the biker is behind the player
      const dx = player.x - bk.x;
      const dz = player.z - bk.z;
      const dist = Math.hypot(dx, dz);
      const lat0 = bk.lat;
      if (bk.state === 'ride') {
        // close in from behind to sit just off the car's quarter, let it by if the biker has overshot
        const target = clamp(player.u + (gap - 3) * 0.95 + 3, 4, 72);
        bk.speed += clamp(target - bk.speed, -36 * dt, 32 * dt);
        const near = Math.abs(gap) < 28;
        const wantLat = clamp(player.lat + (near ? bk.side * 2.1 : Math.sin(bk.age * 1.4 + bk.weave) * 1.6), -9, 9);
        bk.lat += clamp(wantLat - bk.lat, -7 * dt, 7 * dt);
        // keep clear of the patrol cars: a bike never rides through one
        for (const pc of this.police) {
          if (!pc.active || Math.abs(pc.v.progress - bk.ps) > 5) continue;
          const dl = bk.lat - pc.v.lat;
          if (Math.abs(dl) < 2.7) bk.lat += (dl >= 0 ? 1 : -1) * (2.7 - Math.abs(dl)) * Math.min(1, 7 * dt);
        }
        if ((wanted === 0 && bk.age > 5) || gap > 170 || bk.age > 50) {
          bk.state = 'away';
          bk.timer = 5;
          bk.zap = 0;
          bk.burst = 0;
        }
        // laser bursts from range, when the player is roughly ahead of the bike's nose
        bk.shootCd = Math.max(0, bk.shootCd - dt);
        bk.burstT = Math.max(0, bk.burstT - dt);
        const rel = Math.abs(wrapAngle(Math.atan2(dx, dz) - bk.h));
        if (bk.burst > 0) {
          if (bk.burstT <= 0 && dist < 66) {
            bk.burst--;
            bk.burstT = 0.1;
            this.fireLaser(bk);
          }
        } else if (racing && bk.shootCd <= 0 && dist > 9 && dist < 56 && rel < 0.8 && bk.zap <= 0) {
          bk.burst = 3;
          bk.shootCd = 2.4 + this.rng.range(0, 1.6);
        }
        // the taser: alongside and close, a beam locks on for a moment: armour drains and the car is dragged back
        bk.zapCd = Math.max(0, bk.zapCd - dt);
        if (bk.zap > 0) {
          bk.zap -= dt;
          if (dist > TASER_REACH || !racing || this.destroyed) bk.zap = 0;
          else {
            this.armor = Math.max(0, this.armor - TASER_DPS * dt * this.armourK);
            this.armorT = 0;
            player.vx *= 1 - 0.55 * dt;
            player.vz *= 1 - 0.55 * dt;
            player.impact = Math.max(player.impact, 1.2);
            if (this.armor <= 0) {
              this.wreckPlayer(1.2, 0);
              bk.zap = 0;
            }
          }
          if (bk.zap <= 0) bk.zapCd = 3.8 + this.rng.range(0, 2);
        } else if (racing && bk.zapCd <= 0 && dist < TASER_START && player.u > 3) {
          bk.zap = TASER_SECONDS;
          this.emit('taserZap', bk.x, bk.z, bk.id);
        }
        // ram it: the player bowls the bike over and loses a little speed
        if (dist < 1.8) {
          player.vx *= 0.92;
          player.vz *= 0.92;
          player.impact = Math.max(player.impact, 4);
          this.emit('bonk', bk.x, bk.z, player.id);
          this.koBiker(bk, KO_SECONDS - 0.4);
        }
      } else if (bk.state === 'ko') {
        bk.speed *= Math.max(0, 1 - 2.6 * dt);
        bk.timer -= dt;
        bk.fall = Math.min(1, bk.fall + dt * 4.5);
        if (bk.timer <= 0) {
          bk.state = 'away';
          bk.timer = 5;
        }
      } else {
        bk.fall = Math.max(0, bk.fall - dt * 3);
        bk.speed += clamp(9 - bk.speed, -12 * dt, 12 * dt);
        bk.timer -= dt;
        if (bk.timer <= 0) bk.active = false;
      }
      bk.ps += bk.speed * dt;
      bk.wheel += (bk.speed * dt) / 0.4;
      cl.at(bk.ps, this.tmp);
      bk.lat = clamp(bk.lat, -(this.tmp.halfL - 0.9), this.tmp.halfR - 0.9);
      bk.x = this.tmp.x - Math.cos(this.tmp.h) * bk.lat;
      bk.z = this.tmp.z + Math.sin(this.tmp.h) * bk.lat;
      const latV = dt > 0 ? (bk.lat - lat0) / dt : 0;
      bk.h = this.tmp.h + clamp(latV * 0.04, -0.35, 0.35);
      bk.roll += (clamp(latV * 0.07, -0.5, 0.5) - bk.roll) * Math.min(1, dt * 8);
    }
  }

  private spawnBiker(index: number): void {
    const player = this.player;
    let bk = this.bikers.find((b) => !b.active);
    if (!bk) {
      bk = { id: 300 + this.bikers.length, active: false, ps: 0, lat: 0, speed: 0, x: 0, z: 0, h: 0, state: 'ride', timer: 0, shootCd: 0, burst: 0, burstT: 0, zap: 0, zapCd: 0, hits: 0, age: 0, weave: 0, roll: 0, fall: 0, wheel: 0, side: 1 };
      this.bikers.push(bk);
    }
    bk.active = true;
    bk.state = 'ride';
    bk.ps = player.progress - (70 + index * 24);
    bk.side = index % 2 === 0 ? 1 : -1;
    bk.lat = bk.side * 2.2;
    bk.speed = Math.max(10, player.u * 0.9);
    bk.shootCd = 1.4 + index * 0.5;
    bk.zapCd = 2.2;
    bk.zap = 0;
    bk.burst = 0;
    bk.hits = 0;
    bk.age = 0;
    bk.weave = this.rng.range(0, 6.28);
    bk.roll = 0;
    bk.fall = 0;
    this.track.centerline.at(bk.ps, this.tmp);
    bk.x = this.tmp.x - Math.cos(this.tmp.h) * bk.lat;
    bk.z = this.tmp.z + Math.sin(this.tmp.h) * bk.lat;
    bk.h = this.tmp.h;
    this.emit('bikeCall', bk.x, bk.z, bk.id);
    this.shout('police', bk.x, bk.z, true);
  }

  private busted(pc: PoliceCar): void {
    const player = this.player;
    pc.bust = 0;
    this.bustedFlash = 2.2;
    this.busts++;
    this.policeNoBust = 4;
    // cartoon arrest: the tuk-tuk spins round, loses its nitro, and the heat drops to one star while the police back off
    this.spin(player, 1.2);
    player.nitro = 0;
    this.heat = Math.min(this.heat, STAR_AT[0] + 1);
    this.calm = 0;
    for (const other of this.police) if (other.active) other.retreat = 3;
    this.emit('busted', player.x, player.z, pc.v.id);
    this.shout('busted', player.x, player.z, true);
  }

  // ------------------------------------------------------------------------------------------- wrong way

  private stepWrongWay(): void {
    const p = this.player;
    const cl = this.track.centerline;
    const h = cl.h[p.segIndex]!;
    const along = p.vx * Math.sin(h) + p.vz * Math.cos(h);
    if (along < -3) {
      this.wrongTicks++;
      this.rightTicks = 0;
    } else {
      this.wrongTicks = 0;
      this.rightTicks++;
    }
    if (!this.wrongWay && this.wrongTicks >= 30) {
      this.wrongWay = true;
      this.emit('wrongWay', p.x, p.z, 1);
      this.shout('wrongWay', p.x, p.z, true);
    } else if (this.wrongWay && this.rightTicks >= 12) {
      this.wrongWay = false;
      this.emit('wrongWay', p.x, p.z, 0);
    }
  }

  // ---------------------------------------------------------------------------------------------- misc

  /** Peds knocked down right now (for tests and the HUD). */
  get knockedOut(): number {
    return this.peds.filter((p) => p.state === 'ko').length;
  }

  /** Cheap digest of all mutable state for determinism tests. */
  digest(): number {
    let h = 17;
    const mix = (n: number): void => {
      h = (Math.imul(h, 31) + Math.round(n * 100)) | 0;
    };
    for (const p of this.peds) {
      mix(p.s);
      mix(p.state === 'ko' ? 1 : 0);
    }
    for (const b of this.projectiles) {
      mix(b.x);
      mix(b.z);
    }
    for (const c of this.police) if (c.active) mix(c.v.x + c.v.z);
    for (const m of this.mounted) if (m.active) mix(m.ps);
    for (const b of this.bikers) if (b.active) mix(b.ps + b.lat);
    mix(this.armor);
    mix(this.rockets);
    mix(this.rounds);
    mix(this.heat);
    mix(this.ammo);
    mix(this.kos);
    return h;
  }

  /** Seconds a spin-out lasts at full effect (the visual spin uses this). */
  static readonly SPIN_SECONDS = SPIN_S;
}
