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
export type WeaponKind = 'blaster' | 'rocket';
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
}

export interface Projectile {
  id: number;
  kind: WeaponKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  life: number;
}

export interface Crate {
  s: number;
  lat: number;
  x: number;
  z: number;
  cooldown: number;
}

export interface PoliceCar {
  v: VehicleState;
  pilot: Autopilot;
  input: InputFrame;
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
  | 'wrongWay';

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
  kind: 'ped' | 'car';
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
}

// tuning --------------------------------------------------------------------------------------------------------
const PED_SPACING: readonly [number, number] = [34, 62];
const PED_MAX = 90;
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
const ROCKETS_MAX = 3;
const CRATE_COUNT = 5;
const CRATE_RESPAWN_S = 12;
const CRATE_RADIUS = 2.6;
const BUST_SECONDS = 1.6;
const SPIN_S = 1.2;

/** The pedestrian spot just outside the race barrier. */
const PED_OFFSET = 1.2 + 0.5;

export class Systems {
  readonly peds: Ped[] = [];
  readonly projectiles: Projectile[] = [];
  readonly crates: Crate[] = [];
  readonly police: PoliceCar[] = [];
  weapon: WeaponKind = 'blaster';
  ammo = 24;
  rockets = 1;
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
  private spawnCd = 0;
  private policeNoBust = 0;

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
        };
        this.place(ped);
        this.peds.push(ped);
        at += this.rng.range(PED_SPACING[0], PED_SPACING[1]);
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
    this.punchCd = Math.max(0, this.punchCd - dt);
    this.shoutCd = Math.max(0, this.shoutCd - dt);
    this.bustedFlash = Math.max(0, this.bustedFlash - dt);
    this.policeNoBust = Math.max(0, this.policeNoBust - dt);

    if (racing) {
      const swap = input.swap && !this.lastSwap;
      if (swap) {
        this.weapon = this.weapon === 'blaster' ? 'rocket' : 'blaster';
        this.emit('swap', player.x, player.z, this.weapon === 'blaster' ? 0 : 1);
      }
      this.lastSwap = input.swap;
      if (input.fire && this.cooldown <= 0) this.fire();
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
  private nearestTarget(maxDist: number, coneCos: number): Target | null {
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
    for (const ped of this.peds) if (ped.state === 'walk') consider(ped.x, ped.z, (d) => ({ kind: 'ped', ped, d }));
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
      const tx = t.kind === 'ped' ? t.ped!.x : t.car!.x;
      const tz = t.kind === 'ped' ? t.ped!.z : t.car!.z;
      const d = Math.hypot(tx - p.x, tz - p.z) || 1;
      dx = (tx - p.x) / d;
      dz = (tz - p.z) / d;
    }
    const speed = this.weapon === 'blaster' ? BOLT_SPEED : ROCKET_SPEED;
    this.projectiles.push({
      id: this.nextId++,
      kind: this.weapon,
      x: p.x + Math.sin(p.h) * 1.7,
      z: p.z + Math.cos(p.h) * 1.7,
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
        this.projectiles.splice(i, 1);
      }
    }
  }

  private projectileHit(b: Projectile): boolean {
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
    return false;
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
  }

  // -------------------------------------------------------------------------------------------------- hits

  private knockOut(ped: Ped): void {
    if (ped.state === 'ko') return;
    ped.state = 'ko';
    ped.timer = KO_SECONDS;
    this.kos++;
    this.addHeat(HEAT_PER_KO);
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
    const side = t ? Math.sign((t.kind === 'ped' ? t.ped!.x - p.x : t.car!.x - p.x) * -Math.cos(p.h) + (t.kind === 'ped' ? t.ped!.z - p.z : t.car!.z - p.z) * Math.sin(p.h)) || 1 : 1;
    this.emit(kind, p.x, p.z, side);
    if (!t) {
      this.emit('whiff', p.x, p.z, kind === 'kick' ? 1 : 0);
      return;
    }
    if (t.kind === 'ped') this.knockOut(t.ped!);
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
      stepVehicle(v, pc.input, this.track, this.params, SIM_DT, [], this.tick, this.weatherGrip);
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
      pc = {
        v,
        pilot: new Autopilot(this.track, { skill: 1.02, lateralG: 20, brakeDecel: 23, useNitro: true, drift: 'tight' }, this.params),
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
    this.emit('policeCall', x, z, pc.v.id);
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
    mix(this.heat);
    mix(this.ammo);
    mix(this.kos);
    return h;
  }

  /** Seconds a spin-out lasts at full effect (the visual spin uses this). */
  static readonly SPIN_SECONDS = SPIN_S;
}
