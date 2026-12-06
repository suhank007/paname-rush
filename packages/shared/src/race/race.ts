import { Autopilot, type DriftPolicy } from '../ai/autopilot';
import { carParams, CAR_SPECS } from '../sim/cars';
import { clamp } from '../math';
import { Rng } from '../rng';
import { Sim, SIM_DT, type SimOptions } from '../sim/sim';
import { makeInput, tuneParams, type InputFrame, type SimEvent, type VehicleState, type VehicleTune } from '../sim/types';
import { Systems } from '../systems/systems';
import type { Track } from '../track/track';

export type Difficulty = 'easy' | 'normal' | 'hard';
export type RacePhase = 'countdown' | 'racing' | 'finished';

export const COUNTDOWN_TICKS = 180; // 3 seconds of 3-2-1
export const GO_BANNER_TICKS = 60;
export const RIVAL_NAMES = ['Amélie', 'Baptiste', 'Camille', 'Dominique', 'Étienne', 'Fanny', 'Gaspard', 'Hélène', 'Inès', 'Jules'] as const;

export interface RaceConfig {
  laps: number;
  difficulty: Difficulty;
  seed: number;
  /** Number of AI rivals (default 7, so 8 racers). */
  rivals?: number;
  /** Grid slot of the player (default: last). */
  playerSlot?: number;
  /** Pedestrians, weapons, melee and police (default true; false gives the plain race of Phases 1–4). */
  combat?: boolean;
  /** Free roam: no countdown, no rivals' race, no laps; the player just drives (use with `Track.ground` set). */
  roam?: boolean;
  /** The player's car tuning from the garage (default: stock). Ignored when `playerCar` is given. */
  playerTune?: VehicleTune;
  /** Car ids (sim/cars.ts): the player's car, the rivals' cars (handed out in turn) and the patrol cars (handed out in turn). Each drives with its own constants. */
  playerCar?: string;
  rivalCars?: readonly string[];
  policeCars?: readonly string[];
  /** The rivals shoot at the player with their roof gun and rocket pod (default false: the plain races and the unit tests). */
  rivalsShoot?: boolean;
  /** Zero armour destroys the player's car (`systems.destroyed`) instead of spinning it out and patching it up (default false: the plain races and the unit tests). */
  wreckEndsRace?: boolean;
  sim?: SimOptions;
}

export interface Racer {
  index: number;
  name: string;
  isPlayer: boolean;
  /** Which livery atlas this racer uses (index into the livery list; the game maps it). */
  livery: number;
  /** The car this racer drives (an id of sim/cars.ts; '' = the stock constants). */
  car: string;
  skill: number;
  lane: number;
  finished: boolean;
  finishTick: number;
  lapTimes: number[];
  bestLap: number | null;
  lapStartTick: number;
  nextCheckpoint: number;
}

export interface Standing {
  racer: Racer;
  position: number;
  progress: number;
  finished: boolean;
  /** Seconds behind the leader (approximate while racing, exact once finished). */
  gap: number;
}

export type RaceEventType = 'countdown' | 'go' | 'lap' | 'finish' | 'checkpoint' | 'impact' | 'pickup' | 'driftBoost';

export interface RaceEvent {
  type: RaceEventType;
  racer: number;
  value: number;
  tick: number;
}

interface Tier {
  skill: [number, number];
  /** Cornering grip the planner trusts (m/s²) and planned braking (m/s²). */
  lateralG: number;
  brakeDecel: number;
  catchUp: number;
  slowDown: number;
  drift: DriftPolicy;
  nitro: boolean;
  wobble: number;
}

const TIERS: Record<Difficulty, Tier> = {
  easy: { skill: [0.78, 0.88], lateralG: 16, brakeDecel: 19, catchUp: 0.04, slowDown: 0.1, drift: 'off', nitro: false, wobble: 0.07 },
  normal: { skill: [0.9, 0.98], lateralG: 19.5, brakeDecel: 22, catchUp: 0.05, slowDown: 0.06, drift: 'tight', nitro: true, wobble: 0.03 },
  hard: { skill: [1.0, 1.05], lateralG: 23.5, brakeDecel: 26, catchUp: 0.03, slowDown: 0.02, drift: 'aggressive', nitro: true, wobble: 0 },
};

export const MAX_RIVALS = 7;
/** How eagerly the rivals shoot: a pace multiplier by difficulty. */
const RIVAL_FIRE: Record<Difficulty, number> = { easy: 0.4, normal: 0.75, hard: 1.1 };

/** A race on a track: grid, countdown, laps, finish, standings and the rival drivers. Deterministic given its config. */
export class Race {
  readonly sim: Sim;
  readonly track: Track;
  readonly cfg: Required<Omit<RaceConfig, 'sim' | 'playerTune' | 'playerCar' | 'rivalCars' | 'policeCars' | 'rivalsShoot' | 'wreckEndsRace'>>;
  readonly racers: Racer[] = [];
  readonly playerIndex: number;
  /** Pedestrians, cartoon weapons, melee, heat and police, wrong-way detection. */
  readonly systems: Systems;
  private readonly idleInput = makeInput();
  private readonly playerTune: VehicleTune | null;
  phase: RacePhase = 'countdown';
  /** Ticks elapsed since the race started (countdown included). */
  private raceTick = 0;
  private readonly pilots: Autopilot[] = [];
  private readonly cruisers: Autopilot[] = [];
  private readonly inputs: InputFrame[] = [];
  private readonly stuck: number[] = [];
  private readonly finishOrder: number[] = [];
  private events: RaceEvent[] = [];

  constructor(track: Track, config: RaceConfig) {
    const rivals = clamp(config.rivals ?? MAX_RIVALS, 0, MAX_RIVALS);
    const total = rivals + 1;
    this.cfg = {
      laps: config.laps,
      difficulty: config.difficulty,
      seed: config.seed,
      rivals,
      playerSlot: clamp(config.playerSlot ?? total - 1, 0, total - 1),
      combat: config.combat ?? true,
      roam: config.roam ?? false,
    };
    this.playerTune = config.playerTune ?? null;
    if (this.cfg.roam) {
      this.phase = 'racing';
      this.raceTick = COUNTDOWN_TICKS;
    }
    this.track = track;
    this.sim = new Sim(track, config.sim);
    this.playerIndex = this.cfg.playerSlot;
    const rng = new Rng(config.seed * 7919 + 13);
    const tier = TIERS[config.difficulty];
    const grip = config.sim?.weatherGrip ?? 1; // the AI plans for the grip the road really has

    const rivalCars = config.rivalCars && config.rivalCars.length > 0 ? config.rivalCars : [];
    let rivalNo = 0;
    for (let i = 0; i < total; i++) {
      this.sim.addVehicle(i);
      const isPlayer = i === this.playerIndex;
      const carId = isPlayer ? (config.playerCar ?? '') : (rivalCars[rivalNo % Math.max(1, rivalCars.length)] ?? '');
      const params = carId ? carParams(carId) : this.sim.params;
      if (carId) this.sim.setParams(i, params);
      // a heavier or grippier car also plans its corners and braking with its own tyres
      const gripK = carId ? (CAR_SPECS.find((c) => c.id === carId)?.grip ?? 1) : 1;
      const skill = isPlayer ? 1 : rng.range(tier.skill[0], tier.skill[1]);
      const racer: Racer = {
        index: i,
        name: isPlayer ? '' : (RIVAL_NAMES[rivalNo % RIVAL_NAMES.length] as string),
        isPlayer,
        livery: isPlayer ? 0 : 1 + (rivalNo % 8),
        car: carId,
        skill,
        lane: isPlayer ? 0 : ((i * 5 + rivalNo) % 5) * 1.5 - 3,
        finished: false,
        finishTick: -1,
        lapTimes: [],
        bestLap: null,
        lapStartTick: 0,
        nextCheckpoint: 0,
      };
      if (!isPlayer) rivalNo++;
      this.racers.push(racer);
      this.inputs.push(makeInput());
      this.stuck.push(0);
      this.pilots.push(
        new Autopilot(
          track,
          {
            skill,
            lateralG: tier.lateralG * grip * gripK,
            brakeDecel: tier.brakeDecel * grip * (0.9 + 0.1 * gripK),
            useNitro: tier.nitro,
            drift: tier.drift,
          },
          params,
        ),
      );
      this.cruisers.push(new Autopilot(track, { skill: 0.5, useNitro: false, lateralG: 19 * grip * gripK, brakeDecel: 22 * grip }, params));
    }
    if (this.playerTune && !config.playerCar) this.sim.setParams(this.playerIndex, tuneParams(this.sim.params, this.playerTune));
    this.systems = new Systems(track, this.sim.vehicles, this.playerIndex, {
      seed: config.seed,
      enabled: this.cfg.combat,
      params: this.sim.params,
      weatherGrip: config.sim?.weatherGrip ?? 1,
      policeParams: (config.policeCars ?? []).map((id) => carParams(id)),
      rivalFire: config.rivalsShoot ? RIVAL_FIRE[config.difficulty] : 0,
      wreckEndsRace: config.wreckEndsRace ?? false,
      playerArmoured: config.playerCar ? (CAR_SPECS.find((c) => c.id === config.playerCar)?.armoured ?? false) : false,
    });
  }

  private playerRacerFinished(): boolean {
    return this.racers[this.playerIndex]!.finished;
  }

  get time(): number {
    return Math.max(0, this.raceTick - COUNTDOWN_TICKS) * SIM_DT;
  }

  get countdownSeconds(): number {
    return Math.max(0, COUNTDOWN_TICKS - this.raceTick) * SIM_DT;
  }

  /** Heading of racer `i`'s car (radians). */
  vehicleHeading(i: number): number {
    return this.sim.vehicles[i]?.h ?? 0;
  }

  get player(): VehicleState {
    return this.sim.vehicles[this.playerIndex]!;
  }

  get playerRacer(): Racer {
    return this.racers[this.playerIndex]!;
  }

  get playerFinished(): boolean {
    return this.playerRacer.finished;
  }

  get totalLaps(): number {
    return this.cfg.laps;
  }

  /** Seconds into the racer's current lap (0 during the countdown, frozen once finished). */
  currentLapTime(index: number): number {
    const r = this.racers[index]!;
    if (this.phase === 'countdown') return 0;
    if (r.finished) return 0;
    return Math.max(0, this.raceTick - r.lapStartTick) * SIM_DT;
  }

  /** Completed laps for a racer, capped at the race length. */
  lapsDone(i: number): number {
    return Math.min(this.cfg.laps, this.sim.lapsCompleted(this.sim.vehicles[i]!));
  }

  drainEvents(): RaceEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Advances the whole race one tick. `playerInput` is ignored during the countdown and after the player finishes. */
  step(playerInput: InputFrame): void {
    const vs = this.sim.vehicles;
    const racing = this.phase !== 'countdown';
    for (let i = 0; i < vs.length; i++) {
      const out = this.inputs[i]!;
      const racer = this.racers[i]!;
      if (!racing) {
        out.steer = out.throttle = out.brake = 0;
        out.drift = out.nitro = out.fire = false;
      } else if (racer.finished) {
        this.cruisers[i]!.drive(vs[i]!, out);
      } else if (racer.isPlayer) {
        out.steer = playerInput.steer;
        out.throttle = playerInput.throttle;
        out.brake = playerInput.brake;
        out.drift = playerInput.drift;
        out.nitro = playerInput.nitro;
        out.fire = playerInput.fire;
      } else {
        this.driveRival(i);
      }
    }

    this.sim.step(this.inputs);
    this.systems.step(racing && !this.playerRacerFinished() ? playerInput : this.idleInput, racing);
    const ranTick = this.raceTick;
    this.raceTick++;

    for (const e of this.sim.drainEvents()) this.onSimEvent(e);
    this.updateCountdown(ranTick);
    if (racing && !this.cfg.roam) {
      this.updateCheckpoints();
      this.recoverStuck();
    }
  }

  /** Fast-forwards (no rendering) until every racer has finished or `maxSeconds` pass. */
  finishAll(maxSeconds = 150): void {
    const idle = makeInput();
    const limit = Math.round(maxSeconds / SIM_DT);
    for (let t = 0; t < limit && this.racers.some((r) => !r.finished); t++) this.step(idle);
    this.phase = 'finished';
  }

  /** Sorted standings: finishers by finish time, then everyone else by distance covered. */
  standings(): Standing[] {
    const vs = this.sim.vehicles;
    const list = this.racers.map((racer) => ({ racer, progress: vs[racer.index]!.progress }));
    list.sort((a, b) => {
      if (a.racer.finished && b.racer.finished) return a.racer.finishTick - b.racer.finishTick || a.racer.index - b.racer.index;
      if (a.racer.finished) return -1;
      if (b.racer.finished) return 1;
      return b.progress - a.progress || a.racer.index - b.racer.index;
    });
    const leader = list[0]!;
    return list.map((e, i) => {
      let gap = 0;
      if (i > 0) {
        if (e.racer.finished && leader.racer.finished) gap = (e.racer.finishTick - leader.racer.finishTick) * SIM_DT;
        else gap = Math.max(0, leader.progress - e.progress) / 28;
      }
      return { racer: e.racer, position: i + 1, progress: e.progress, finished: e.racer.finished, gap };
    });
  }

  position(index: number): number {
    return this.standings().find((s) => s.racer.index === index)!.position;
  }

  /** Time in seconds from the green light to the racer's finish, or null if unfinished. */
  finishTime(index: number): number | null {
    const r = this.racers[index]!;
    return r.finished ? (r.finishTick - COUNTDOWN_TICKS + 1) * SIM_DT : null;
  }

  // ----------------------------------------------------------------- internals

  private driveRival(i: number): void {
    const vs = this.sim.vehicles;
    const v = vs[i]!;
    const racer = this.racers[i]!;
    const pilot = this.pilots[i]!;
    const tier = TIERS[this.cfg.difficulty];
    const out = this.inputs[i]!;

    // rubber banding relative to the player: slow down when far ahead, push when far behind
    const delta = this.player.progress - v.progress; // positive: this rival is behind the player
    const band = clamp(delta / 160, -1, 1);
    let scale = 1 + (band > 0 ? band * tier.catchUp : band * tier.slowDown);

    // lane preference and avoidance of cars just ahead
    const lim = 6;
    let want = clamp(racer.lane, -lim, lim);
    let nearest = Infinity;
    for (let j = 0; j < vs.length; j++) {
      if (j === i) continue;
      const o = vs[j]!;
      const ds = this.track.deltaS(v.s, o.s);
      if (ds <= 0 || ds > 16) continue;
      const dl = o.lat - v.lat;
      if (Math.abs(dl) > 2.8) continue;
      if (ds < nearest) {
        nearest = ds;
        const side = dl >= 0 ? -1 : 1;
        want = clamp(o.lat + side * 3.4, -lim, lim);
        if (ds < 7 && v.u > o.u + 2) scale *= 0.88;
      }
    }
    pilot.aimLat += clamp(want - pilot.aimLat, -0.12, 0.12);
    pilot.speedScale = scale;
    pilot.drive(v, out);

    if (tier.wobble > 0) {
      const phase = (this.raceTick * 0.021 + i * 1.7) % (Math.PI * 2);
      out.steer = clamp(out.steer + Math.sin(phase) * tier.wobble, -1, 1);
    }
  }

  private onSimEvent(e: SimEvent): void {
    const racer = this.racers[e.vehicle];
    if (!racer) return;
    if (e.type === 'lap') {
      if (racer.finished) return;
      const lapTime = (e.tick - racer.lapStartTick + 1) * SIM_DT;
      racer.lapStartTick = e.tick + 1;
      racer.lapTimes.push(lapTime);
      if (racer.bestLap === null || lapTime < racer.bestLap) racer.bestLap = lapTime;
      racer.nextCheckpoint = 0;
      this.events.push({ type: 'lap', racer: e.vehicle, value: e.value, tick: e.tick });
      if (e.value >= this.cfg.laps) {
        racer.finished = true;
        racer.finishTick = e.tick;
        this.finishOrder.push(e.vehicle);
        this.events.push({ type: 'finish', racer: e.vehicle, value: this.finishOrder.length, tick: e.tick });
      }
    } else if (e.type === 'impact' || e.type === 'pickup' || e.type === 'driftBoost') {
      this.events.push({ type: e.type, racer: e.vehicle, value: e.value, tick: e.tick });
    }
  }

  /** `ranTick` is the index of the tick that was just simulated (0-based). */
  private updateCountdown(ranTick: number): void {
    if (this.phase !== 'countdown') return;
    if (ranTick % 60 === 0 && ranTick < COUNTDOWN_TICKS) {
      this.events.push({ type: 'countdown', racer: -1, value: 3 - ranTick / 60, tick: ranTick });
    }
    if (this.raceTick >= COUNTDOWN_TICKS) {
      this.phase = 'racing';
      for (const r of this.racers) r.lapStartTick = this.raceTick;
      this.events.push({ type: 'go', racer: -1, value: 0, tick: this.raceTick });
    }
  }

  private updateCheckpoints(): void {
    const cps = this.track.checkpoints;
    for (const r of this.racers) {
      if (r.finished || r.nextCheckpoint >= cps.length) continue;
      const v = this.sim.vehicles[r.index]!;
      const lapBase = Math.floor(v.progress / this.track.length) * this.track.length;
      if (v.progress >= lapBase + cps[r.nextCheckpoint]!) {
        this.events.push({ type: 'checkpoint', racer: r.index, value: r.nextCheckpoint, tick: this.raceTick });
        r.nextCheckpoint++;
      }
    }
  }

  /** Rivals that end up stationary (wedged against a wall or a car) are put back on the road. */
  private recoverStuck(): void {
    for (const r of this.racers) {
      if (r.isPlayer || r.finished) continue;
      const v = this.sim.vehicles[r.index]!;
      if (Math.abs(v.u) < 1.5) this.stuck[r.index]! += 1;
      else this.stuck[r.index] = 0;
      if (this.stuck[r.index]! > 150) {
        this.sim.resetToRoad(v);
        this.stuck[r.index] = 0;
      }
    }
  }
}
