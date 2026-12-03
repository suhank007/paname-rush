import type { SurfaceType } from '../track/schema';

/** One tick of controller input. Humans, AI rivals, the Playwright autopilot and (later) network clients all produce this. */
export interface InputFrame {
  /** -1 (left) .. +1 (right). */
  steer: number;
  throttle: number;
  brake: number;
  drift: boolean;
  nitro: boolean;
  /** Fire the selected weapon (held). */
  fire: boolean;
  /** Melee: held keys; the systems act on the press (rising edge). */
  punch: boolean;
  kick: boolean;
  /** Cycle the primary weapon: machine gun / stun blaster (rising edge). */
  swap: boolean;
  /** Fire a rocket from the launcher (its own button, so the gun and a rocket can go off together). */
  rocket: boolean;
}

export const makeInput = (): InputFrame => ({ steer: 0, throttle: 0, brake: 0, drift: false, nitro: false, fire: false, punch: false, kick: false, swap: false, rocket: false });

export interface VehicleParams {
  wheelbase: number;
  maxSpeed: number;
  reverseMax: number;
  accel: number;
  reverseAccel: number;
  brake: number;
  coast: number;
  drag: number;
  overspeedDecay: number;
  steerRate: number;
  steerReturn: number;
  turnRadiusLow: number;
  turnRadiusHigh: number;
  maxYawRate: number;
  yawAccel: number;
  gripNormal: number;
  gripDrift: number;
  kLatNormal: number;
  kLatDrift: number;
  driftRadiusScale: number;
  driftMinSpeed: number;
  driftEndSpeed: number;
  driftScrub: number;
  steerDrag: number;
  steerDragDrift: number;
  driftChargeRate: number;
  slipSoft: number;
  slipHard: number;
  slipAlign: number;
  nitroUse: number;
  nitroSpeed: number;
  nitroAccel: number;
  boostSpeed: number;
  boostAccel: number;
  bodyRadius: number;
  bodyOffset: number;
  restitution: number;
  wallFriction: number;
  /** Pull of gravity along a slope, m/s² per unit of grade (9.81 would be physical; the arcade value makes hills felt). */
  slopeGravity: number;
}

export const DEFAULT_PARAMS: Readonly<VehicleParams> = {
  wheelbase: 1.95,
  maxSpeed: 34, // 122 km/h
  reverseMax: 9,
  accel: 14,
  reverseAccel: 8,
  brake: 32,
  coast: 3.5,
  drag: 0.0006,
  overspeedDecay: 1.6,
  steerRate: 5.5,
  steerReturn: 8,
  turnRadiusLow: 5.2,
  turnRadiusHigh: 23,
  maxYawRate: 2.5,
  yawAccel: 15,
  gripNormal: 27,
  gripDrift: 33,
  kLatNormal: 12,
  kLatDrift: 7,
  driftRadiusScale: 0.8,
  driftMinSpeed: 11,
  driftEndSpeed: 7,
  driftScrub: 0.15,
  steerDrag: 0.11,
  steerDragDrift: 0.035,
  driftChargeRate: 85,
  slipSoft: 0.5,
  slipHard: 0.9,
  slipAlign: 2.4,
  nitroUse: 28,
  nitroSpeed: 1.38,
  nitroAccel: 2.3,
  boostSpeed: 1.18,
  boostAccel: 1.5,
  bodyRadius: 0.78,
  bodyOffset: 0.9,
  restitution: 0.25,
  wallFriction: 0.1,
  slopeGravity: 22,
};

export const SURFACE_GRIP: Readonly<Record<SurfaceType, number>> = {
  asphalt: 1,
  cobble: 0.8,
  tram: 0.88,
  paint: 0.92,
};

/** Drift charge thresholds (tiers 1..3) and the boost each tier grants, in seconds. */
export const DRIFT_TIERS = [25, 55, 90] as const;
export const DRIFT_BOOST_SECONDS = [0, 0.7, 1.2, 1.8] as const;

export interface VehicleState {
  id: number;
  // pose (world)
  x: number;
  z: number;
  h: number;
  // previous-step pose for render interpolation
  px: number;
  pz: number;
  ph: number;
  vx: number;
  vz: number;
  yawRate: number;
  // derived each step
  u: number; // forward speed (m/s)
  v: number; // lateral speed, positive = to the right
  slip: number; // slip angle (rad)
  latAccel: number;
  longAccel: number;
  steer: number; // smoothed steering, -1..1 (+ right)
  // drift / boost
  drifting: boolean;
  driftDir: number;
  driftCharge: number;
  driftTier: number;
  nitro: number;
  nitroOn: boolean;
  boostTime: number;
  // track progress
  s: number;
  lat: number;
  progress: number;
  segIndex: number;
  surface: SurfaceType;
  // presentation
  impact: number;
  wheelSpin: number;
  /** Seconds left in a cartoon spin-out: controls are ignored and the car scrubs speed. */
  stun: number;
  /** Presentation only: speed along the wall (m/s) while the car grinds against one this step, else 0; and which side of the car the wall is on (+1 right of travel, -1 left). */
  scrape: number;
  scrapeSide: number;
}

export type SimEventType = 'impact' | 'pickup' | 'driftBoost' | 'lap' | 'checkpoint';

export interface SimEvent {
  type: SimEventType;
  vehicle: number;
  value: number;
  tick: number;
}

/** Garage tuning: small multipliers around 1 applied to the player's own car (rivals always drive stock). */
export interface VehicleTune {
  maxSpeed: number;
  accel: number;
  grip: number;
  steer: number;
}

export function tuneParams(base: Readonly<VehicleParams>, t: VehicleTune): VehicleParams {
  return {
    ...base,
    maxSpeed: base.maxSpeed * t.maxSpeed,
    accel: base.accel * t.accel,
    gripNormal: base.gripNormal * t.grip,
    gripDrift: base.gripDrift * t.grip,
    // a sharper-steering car turns in a smaller radius
    turnRadiusLow: base.turnRadiusLow / t.steer,
    turnRadiusHigh: base.turnRadiusHigh / t.steer,
  };
}
