import { clamp } from '../math';
import { makeSample } from '../track/centerline';
import type { GridPose, Track } from '../track/track';
import { DEFAULT_PARAMS, makeInput, type InputFrame, type SimEvent, type VehicleParams, type VehicleState } from './types';
import { makeVehicle, placeVehicle, stepVehicle } from './vehicle';

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

const PICKUP_RESPAWN_S = 10;
const PICKUP_NITRO = 34;
const PICKUP_RADIUS = 2.6;
const CAR_RADIUS = 1.15;

/** Separates two overlapping cars and trades momentum (restitution 0.35); `impact` events for hard hits. */
export function collidePair(a: VehicleState, b: VehicleState, events: SimEvent[], tick: number): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d2 = dx * dx + dz * dz;
  const rr = CAR_RADIUS * 2;
  if (d2 >= rr * rr) return;
  const d = Math.sqrt(d2) || 1e-6;
  const nx = d2 > 1e-10 ? dx / d : 1;
  const nz = d2 > 1e-10 ? dz / d : 0;
  const push = (rr - d) / 2;
  a.x -= nx * push;
  a.z -= nz * push;
  b.x += nx * push;
  b.z += nz * push;
  const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (rv < 0) {
    const jImp = (-(1 + 0.35) * rv) / 2;
    a.vx -= jImp * nx;
    a.vz -= jImp * nz;
    b.vx += jImp * nx;
    b.vz += jImp * nz;
    const imp = -rv;
    a.impact = Math.max(a.impact, imp);
    b.impact = Math.max(b.impact, imp);
    if (imp > 3) {
      events.push({ type: 'impact', vehicle: a.id, value: imp, tick });
      events.push({ type: 'impact', vehicle: b.id, value: imp, tick });
    }
  }
}

export interface SimOptions {
  params?: Partial<VehicleParams>;
  weatherGrip?: number;
}

/**
 * The deterministic world simulation. Fixed 60 Hz step; same inputs in, same state out.
 * Contains no rendering, DOM or wall-clock dependencies, so a Colyseus server can run it unchanged.
 */
export class Sim {
  readonly track: Track;
  readonly params: Readonly<VehicleParams>;
  readonly vehicles: VehicleState[] = [];
  readonly pickupCooldown: Float32Array;
  readonly inputs: InputFrame[] = [];
  /** Per-vehicle parameter overrides (the player's garage tuning). */
  private readonly paramsByVehicle = new Map<number, Readonly<VehicleParams>>();
  tick = 0;
  weatherGrip: number;
  private events: SimEvent[] = [];
  private readonly checkpointNext: number[] = [];
  private readonly lapsDone: number[] = [];

  constructor(track: Track, opts: SimOptions = {}) {
    this.track = track;
    this.params = { ...DEFAULT_PARAMS, ...opts.params };
    this.weatherGrip = opts.weatherGrip ?? 1;
    this.pickupCooldown = new Float32Array(track.pickups.length);
  }

  get time(): number {
    return this.tick * SIM_DT;
  }

  /** Gives one vehicle its own parameters (null restores the shared ones). */
  setParams(index: number, p: Readonly<VehicleParams> | null): void {
    if (p) this.paramsByVehicle.set(index, p);
    else this.paramsByVehicle.delete(index);
  }

  /** Adds a vehicle on the given grid slot (0 = pole position). */
  addVehicle(slot: number): VehicleState {
    const v = makeVehicle(this.vehicles.length);
    const pose: GridPose = this.track.gridPose(slot);
    placeVehicle(v, this.track, pose.x, pose.z, pose.h, pose.s);
    this.vehicles.push(v);
    this.inputs.push(makeInput());
    this.checkpointNext.push(0);
    this.lapsDone.push(0);
    return v;
  }

  /** Puts a vehicle back on the centreline at its current progress, stationary (the "R" key). */
  resetToRoad(v: VehicleState): void {
    const c = this.track.centerline.at(v.s, makeSample());
    placeVehicle(v, this.track, c.x, c.z, c.h, v.progress);
    v.nitro = Math.min(v.nitro, 100);
  }

  /** Completed laps (0 before crossing the line the first time). */
  lapsCompleted(v: VehicleState): number {
    return Math.max(0, Math.floor(v.progress / this.track.length));
  }

  /** Returns and clears events produced since the last call. */
  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  step(inputs: readonly InputFrame[] = this.inputs): void {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i]!;
      stepVehicle(v, inputs[i] ?? makeInput(), this.track, this.paramsByVehicle.get(i) ?? this.params, SIM_DT, this.events, this.tick, this.weatherGrip);
    }
    this.collideVehicles();
    this.updatePickups();
    this.updateLaps();
    this.tick++;
  }

  private collideVehicles(): void {
    const vs = this.vehicles;
    for (let i = 0; i < vs.length; i++) {
      for (let j = i + 1; j < vs.length; j++) collidePair(vs[i]!, vs[j]!, this.events, this.tick);
    }
  }

  private updatePickups(): void {
    const pickups = this.track.pickups;
    for (let k = 0; k < pickups.length; k++) {
      const cd = this.pickupCooldown[k]!;
      if (cd > 0) {
        this.pickupCooldown[k] = Math.max(0, cd - SIM_DT);
        continue;
      }
      const p = pickups[k]!;
      for (const v of this.vehicles) {
        const dx = v.x - p.x;
        const dz = v.z - p.z;
        if (dx * dx + dz * dz < PICKUP_RADIUS * PICKUP_RADIUS) {
          v.nitro = clamp(v.nitro + PICKUP_NITRO, 0, 100);
          this.pickupCooldown[k] = PICKUP_RESPAWN_S;
          this.events.push({ type: 'pickup', vehicle: v.id, value: k, tick: this.tick });
          break;
        }
      }
    }
  }

  private updateLaps(): void {
    for (let i = 0; i < this.vehicles.length; i++) {
      const done = this.lapsCompleted(this.vehicles[i]!);
      if (done > this.lapsDone[i]!) {
        this.lapsDone[i] = done;
        this.events.push({ type: 'lap', vehicle: i, value: done, tick: this.tick });
      }
    }
  }
}
