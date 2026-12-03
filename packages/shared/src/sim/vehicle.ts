import { clamp, lerp, wrapPi } from '../math';
import { makeProjection, type Projection } from '../track/centerline';
import type { Contact, Track } from '../track/track';
import {
  DRIFT_BOOST_SECONDS,
  DRIFT_TIERS,
  SURFACE_GRIP,
  type InputFrame,
  type SimEvent,
  type VehicleParams,
  type VehicleState,
} from './types';

export function makeVehicle(id: number): VehicleState {
  return {
    id,
    x: 0,
    z: 0,
    h: 0,
    px: 0,
    pz: 0,
    ph: 0,
    vx: 0,
    vz: 0,
    yawRate: 0,
    u: 0,
    v: 0,
    slip: 0,
    latAccel: 0,
    longAccel: 0,
    steer: 0,
    drifting: false,
    driftDir: 1,
    driftCharge: 0,
    driftTier: 0,
    nitro: 0,
    nitroOn: false,
    boostTime: 0,
    s: 0,
    lat: 0,
    progress: 0,
    segIndex: 0,
    surface: 'asphalt',
    impact: 0,
    wheelSpin: 0,
    stun: 0,
    scrape: 0,
    scrapeSide: 1,
  };
}

const proj: Projection = makeProjection();
const contact: Contact = { nx: 0, nz: 0, depth: 0 };

/** Places a vehicle at a pose on the track, at rest, and syncs track-progress state. */
export function placeVehicle(v: VehicleState, track: Track, x: number, z: number, h: number, sUnwrapped: number): void {
  v.x = v.px = x;
  v.z = v.pz = z;
  v.h = v.ph = h;
  v.vx = v.vz = 0;
  v.yawRate = 0;
  v.u = v.v = v.slip = 0;
  v.steer = 0;
  v.drifting = false;
  v.driftCharge = 0;
  v.driftTier = 0;
  v.nitroOn = false;
  v.boostTime = 0;
  v.impact = 0;
  v.scrape = 0;
  v.s = track.centerline.wrapS(sUnwrapped);
  v.progress = sUnwrapped;
  v.segIndex = track.centerline.indexAt(sUnwrapped);
  v.lat = 0;
  v.surface = track.surfaceAt(v.s);
}

function endDrift(v: VehicleState, events: SimEvent[], tick: number): void {
  const tier = driftTierOf(v.driftCharge);
  if (tier > 0) {
    v.boostTime = Math.max(v.boostTime, DRIFT_BOOST_SECONDS[tier]!);
    events.push({ type: 'driftBoost', vehicle: v.id, value: tier, tick });
  }
  v.nitro = Math.min(100, v.nitro + v.driftCharge * 0.1);
  v.drifting = false;
  v.driftCharge = 0;
  v.driftTier = 0;
}

export function driftTierOf(charge: number): number {
  let t = 0;
  for (let i = 0; i < DRIFT_TIERS.length; i++) if (charge >= DRIFT_TIERS[i]!) t = i + 1;
  return t;
}

/** Advances one vehicle by `dt` seconds. Pure function of (state, input, track, params): fully deterministic. */
const STUNNED: InputFrame = { steer: 0, throttle: 0, brake: 0, drift: false, nitro: false, fire: false, punch: false, kick: false, swap: false, rocket: false };

export function stepVehicle(
  v: VehicleState,
  rawInput: InputFrame,
  track: Track,
  P: Readonly<VehicleParams>,
  dt: number,
  events: SimEvent[],
  tick: number,
  weatherGrip = 1,
): void {
  v.px = v.x;
  v.pz = v.z;
  v.ph = v.h;
  v.impact *= 0.9;
  v.scrape = 0;
  // a spin-out ignores the controls and scrubs speed (cartoon KO of a car)
  let input = rawInput;
  if (v.stun > 0) {
    v.stun = Math.max(0, v.stun - dt);
    input = STUNNED;
    v.vx *= 0.985;
    v.vz *= 0.985;
    v.drifting = false;
  }
  const u0 = v.u;
  const r0 = v.yawRate;

  let sinH = Math.sin(v.h);
  let cosH = Math.cos(v.h);
  let u = v.vx * sinH + v.vz * cosH;
  let lat = -v.vx * cosH + v.vz * sinH;
  const speedAbs = Math.abs(u);

  // --- steering input smoothing ---
  const steerIn = clamp(input.steer, -1, 1);
  const rate = Math.abs(steerIn) < Math.abs(v.steer) ? P.steerReturn : P.steerRate;
  v.steer += clamp(steerIn - v.steer, -rate * dt, rate * dt);

  // --- surface ---
  const ground = track.ground;
  // a car far from the player (a rival, a police car) may be outside the streamed part of the city: there the route's own slope stands in for the ground's
  const onGround = ground !== null && (!track.routeRace || ground.covers(v.x, v.z));
  v.surface = ground ? ground.surfaceAt(v.x, v.z) : track.surfaceAt(v.s);
  const grip = SURFACE_GRIP[v.surface] * weatherGrip;

  // --- drift state machine ---
  if (!v.drifting) {
    if (input.drift && u > P.driftMinSpeed && Math.abs(v.steer) > 0.3) {
      v.drifting = true;
      v.driftDir = v.steer < 0 ? -1 : 1;
      v.driftCharge = 0;
    }
  } else if (!input.drift || u < P.driftEndSpeed) {
    endDrift(v, events, tick);
  }

  // --- yaw ---
  let steerEff = v.steer;
  if (v.drifting) steerEff = clamp(v.driftDir * 0.5 + v.steer * 0.7, -1, 1);
  const t = clamp(speedAbs / P.maxSpeed, 0, 1);
  let rMin = lerp(P.turnRadiusLow, P.turnRadiusHigh, t);
  if (v.drifting) rMin *= P.driftRadiusScale;
  let rTarget = (-steerEff * u) / rMin;
  rTarget *= clamp(speedAbs / 1.5, 0, 1);
  const yawCap = P.maxYawRate * (v.drifting ? 1.25 : 1);
  rTarget = clamp(rTarget, -yawCap, yawCap);

  const slip = u > 1 ? Math.atan2(lat, u) : 0;
  const sa = Math.abs(slip);
  const lim = clamp((sa - P.slipSoft) / (P.slipHard - P.slipSoft), 0, 1);
  if (rTarget * slip > 0) rTarget *= 1 - lim;
  rTarget += -slip * P.slipAlign * lim;

  const yawAccel = P.yawAccel * (v.drifting ? 0.8 : 1);
  v.yawRate += clamp(rTarget - v.yawRate, -yawAccel * dt, yawAccel * dt);
  v.h = wrapPi(v.h + v.yawRate * dt);

  // re-express the (unchanged) world velocity in the rotated body frame: this is what creates slip
  sinH = Math.sin(v.h);
  cosH = Math.cos(v.h);
  u = v.vx * sinH + v.vz * cosH;
  lat = -v.vx * cosH + v.vz * sinH;

  // steering drag: hard cornering without drifting costs speed (understeer), drifting costs far less
  u -= Math.sign(u) * (v.drifting ? P.steerDragDrift : P.steerDrag) * Math.abs(v.yawRate) * Math.abs(u) * dt;

  // --- longitudinal ---
  v.nitroOn = input.nitro && v.nitro > 0 && u > -1;
  if (v.nitroOn) v.nitro = Math.max(0, v.nitro - P.nitroUse * dt);
  const boosting = v.boostTime > 0;
  if (boosting) v.boostTime = Math.max(0, v.boostTime - dt);
  const uMax = P.maxSpeed * (v.nitroOn ? P.nitroSpeed : boosting ? P.boostSpeed : 1);
  const accel = P.accel * (v.nitroOn ? P.nitroAccel : boosting ? P.boostAccel : 1);
  const throttle = v.nitroOn ? 1 : clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);

  if (throttle > 0) {
    const k = 1 - Math.pow(clamp(u / uMax, 0, 1), 2);
    u += accel * throttle * k * dt * (u < 0 ? 2.5 : 1);
  }
  if (brake > 0) {
    // braking needs grip too: a wet or cobbled surface stops the car later
    if (u > 0.3) u = Math.max(0, u - P.brake * brake * Math.min(1, 0.55 + 0.45 * grip) * dt);
    else u = Math.max(-P.reverseMax, u - P.reverseAccel * brake * dt);
  }
  if (throttle <= 0 && brake <= 0) {
    const c = P.coast * dt;
    u = Math.abs(u) <= c ? 0 : u - Math.sign(u) * c;
  }
  u -= P.drag * u * Math.abs(u) * dt;
  // hills: gravity along the road's grade, resolved onto the car's heading (zero on flat tracks)
  const cl = track.centerline;
  if (onGround) {
    const grade = ground!.gradeAt(v.x, v.z, v.h);
    if (grade !== 0) u -= P.slopeGravity * grade * dt;
  } else {
    const grade = cl.slope[v.segIndex]!;
    if (grade !== 0) u -= P.slopeGravity * grade * Math.cos(v.h - cl.h[v.segIndex]!) * dt;
  }
  if (u > uMax) u -= (u - uMax) * P.overspeedDecay * dt;

  // --- lateral grip ---
  const mu = (v.drifting ? P.gripDrift : P.gripNormal) * grip;
  const kLat = (v.drifting ? P.kLatDrift : P.kLatNormal) * grip;
  const a = Math.min(mu, kLat * Math.abs(lat));
  lat -= Math.sign(lat) * Math.min(Math.abs(lat), a * dt);
  if (v.drifting) {
    u -= Math.abs(lat) * P.driftScrub * dt;
    // charge while sliding hard enough
    const sl = Math.abs(slip);
    if (sl > 0.12 && u > 9) {
      v.driftCharge = Math.min(100, v.driftCharge + P.driftChargeRate * (sl / 0.5) * (u / 30) * dt);
    }
    v.driftTier = driftTierOf(v.driftCharge);
  }

  v.vx = sinH * u - cosH * lat;
  v.vz = cosH * u + sinH * lat;

  // --- integrate ---
  v.x += v.vx * dt;
  v.z += v.vz * dt;

  // --- walls / obstacles ---
  collideWalls(v, track, P, events, tick);

  // --- track progress (a free-roam city has no race line: nothing to measure along, nothing to be kept inside) ---
  if (!ground || track.routeRace) {
    track.centerline.project(v.x, v.z, v.segIndex, proj);
    v.segIndex = proj.index;
    v.progress += track.deltaS(v.s, proj.s);
    v.s = proj.s;
    v.lat = proj.lat;
    if (!ground) containToCorridor(v, track); // a race on the open city has no corridor: its buildings are the walls
  }

  // --- derived telemetry ---
  sinH = Math.sin(v.h);
  cosH = Math.cos(v.h);
  v.u = v.vx * sinH + v.vz * cosH;
  v.v = -v.vx * cosH + v.vz * sinH;
  v.slip = v.u > 1 ? Math.atan2(v.v, v.u) : 0;
  v.longAccel = (v.u - u0) / dt;
  v.latAccel = (v.u * (v.yawRate + r0)) / 2;
  v.wheelSpin += (v.u * dt) / 0.3;
}

function collideWalls(v: VehicleState, track: Track, P: Readonly<VehicleParams>, events: SimEvent[], tick: number): void {
  const sinH = Math.sin(v.h);
  const cosH = Math.cos(v.h);
  let worst = 0;
  for (let c = -1; c <= 1; c++) {
    for (let iter = 0; iter < 2; iter++) {
      const cx = v.x + sinH * P.bodyOffset * c;
      const cz = v.z + cosH * P.bodyOffset * c;
      if (!track.queryCircle(cx, cz, P.bodyRadius, contact)) break;
      v.x += contact.nx * contact.depth;
      v.z += contact.nz * contact.depth;
      const along = Math.abs(-v.vx * contact.nz + v.vz * contact.nx);
      if (along > 2.5 && along > v.scrape) {
        // grinding along a wall (presentation only): which side it is on; the wall lies against the push-out direction, the car's right is (-cos h, sin h)
        v.scrape = along;
        v.scrapeSide = contact.nx * cosH - contact.nz * sinH >= 0 ? 1 : -1;
      }
      const vn = v.vx * contact.nx + v.vz * contact.nz;
      if (vn < 0) {
        v.vx -= (1 + P.restitution) * vn * contact.nx;
        v.vz -= (1 + P.restitution) * vn * contact.nz;
        const tx = -contact.nz;
        const tz = contact.nx;
        const vt = v.vx * tx + v.vz * tz;
        v.vx -= vt * P.wallFriction * tx;
        v.vz -= vt * P.wallFriction * tz;
        worst = Math.max(worst, -vn);
        // nudge heading towards the wall tangent so the car scrapes along instead of sticking
        const wallHeading = Math.atan2(tx, tz);
        const dh = wrapPi(wallHeading - v.h);
        const alt = wrapPi(wallHeading + Math.PI - v.h);
        v.yawRate += (Math.abs(dh) < Math.abs(alt) ? dh : alt) * 0.5 * Math.min(1, -vn / 6);
      }
    }
  }
  if (worst > 0.5) {
    v.impact = Math.max(v.impact, worst);
    if (worst > 3) events.push({ type: 'impact', vehicle: v.id, value: worst, tick });
    if (v.drifting && worst > 6) endDrift(v, events, tick);
  }
}

/** Safety net: a car that tunnels through a thin wall is put back inside the playable corridor. */
function containToCorridor(v: VehicleState, track: Track): void {
  const cl = track.centerline;
  const i = proj.index;
  const j = cl.closed ? (i + 1) % cl.count : Math.min(i + 1, cl.count - 1);
  const hw = lat2(cl.halfL[i]!, cl.halfL[j]!);
  const hr = lat2(cl.halfR[i]!, cl.halfR[j]!);
  const limitR = hr + 2.2;
  const limitL = hw + 2.2;
  const excess = v.lat > limitR ? v.lat - limitR : v.lat < -limitL ? v.lat + limitL : 0;
  if (excess !== 0) {
    const sinH = Math.sin(cl.h[i]!);
    const cosH = Math.cos(cl.h[i]!);
    const rx = -cosH;
    const rz = sinH;
    v.x -= rx * excess;
    v.z -= rz * excess;
    v.lat -= excess;
    const vOut = v.vx * rx * Math.sign(excess) + v.vz * rz * Math.sign(excess);
    if (vOut > 0) {
      v.vx -= rx * Math.sign(excess) * vOut;
      v.vz -= rz * Math.sign(excess) * vOut;
    }
  }
}

const lat2 = (a: number, b: number): number => (a + b) / 2;
