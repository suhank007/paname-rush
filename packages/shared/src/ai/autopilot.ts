import { clamp, wrapPi } from '../math';
import { makeSample } from '../track/centerline';
import type { Track } from '../track/track';
import { DEFAULT_PARAMS, type InputFrame, type VehicleParams, type VehicleState } from '../sim/types';

export type DriftPolicy = 'off' | 'tight' | 'aggressive';

export interface AutopilotOptions {
  /** 0..1+ multiplier on target speed. */
  skill?: number;
  /** Maximum lateral acceleration (m/s²) the planner trusts the tyres with. */
  lateralG?: number;
  /** Planned braking deceleration (m/s²). */
  brakeDecel?: number;
  /** Use nitro on straights when the meter is high. */
  useNitro?: boolean;
  /** When to hold drift through corners. */
  drift?: DriftPolicy;
}

const DRIFT_ENTER: Record<DriftPolicy, number> = { off: Infinity, tight: 0.05, aggressive: 0.035 };
const DRIFT_EXIT = 0.012;

/**
 * Pure-pursuit steering plus a curvature-based speed planner. Emits the same `InputFrame` a human would.
 * Drives the Playwright smoke test and the rival drivers (with lane offset, speed scale and drift policy).
 */
export class Autopilot {
  skill: number;
  lateralG: number;
  brakeDecel: number;
  useNitro: boolean;
  drift: DriftPolicy;
  /** Lateral aim offset from the centreline in metres (positive = right). Set by the race for lanes and avoidance. */
  aimLat = 0;
  /** Extra multiplier on target speed (rubber banding, avoidance braking, cruising after the finish). */
  speedScale = 1;
  private driftOn = false;
  private readonly tmp = makeSample();

  constructor(
    private readonly track: Track,
    opts: AutopilotOptions = {},
    private readonly params: Readonly<VehicleParams> = DEFAULT_PARAMS,
  ) {
    this.skill = opts.skill ?? 1;
    this.lateralG = opts.lateralG ?? 19;
    this.brakeDecel = opts.brakeDecel ?? 22;
    this.useNitro = opts.useNitro ?? true;
    this.drift = opts.drift ?? 'off';
  }

  drive(v: VehicleState, out: InputFrame): void {
    const cl = this.track.centerline;
    const speed = Math.max(v.u, 0);
    const look = clamp(7 + 0.6 * speed, 7, 34);
    cl.at(v.s + look, this.tmp);
    const room = Math.max(0, Math.min(this.tmp.halfL, this.tmp.halfR) - 2.4);
    const aim = clamp(this.aimLat, -room, room);
    const tx = this.tmp.x + -Math.cos(this.tmp.h) * aim;
    const tz = this.tmp.z + Math.sin(this.tmp.h) * aim;
    const hd = Math.atan2(tx - v.x, tz - v.z);
    const err = wrapPi(hd - v.h);
    out.steer = clamp(-err * 2.4, -1, 1);

    // drift policy with hysteresis, decided from the curvature a little way ahead
    cl.at(v.s + 14, this.tmp);
    const k14 = Math.abs(this.tmp.curv);
    if (this.drift === 'off') this.driftOn = false;
    else if (!this.driftOn && k14 > DRIFT_ENTER[this.drift] && v.u > 14) this.driftOn = true;
    else if (this.driftOn && (k14 < DRIFT_EXIT || v.u < 9)) this.driftOn = false;

    // speed plan: slowest speed allowed by upcoming curvature, with a braking-distance margin
    const g = this.driftOn ? this.lateralG * 1.7 : this.lateralG;
    let target = this.params.maxSpeed * this.skill * this.speedScale;
    const cap = target;
    for (let d = 4; d <= 100; d += 6) {
      cl.at(v.s + d, this.tmp);
      const k = Math.abs(this.tmp.curv);
      if (k > 1e-3) {
        const vmax = Math.sqrt(g / k);
        const allowed = Math.sqrt(vmax * vmax + 2 * this.brakeDecel * d);
        if (allowed < target) target = allowed;
      }
    }
    for (const h of this.track.data.ai.hints) {
      const rel = this.track.deltaS(h.s0, v.s);
      if (rel > -60 && rel < h.s1 - h.s0) target = Math.min(target, h.speedCap);
    }

    out.throttle = v.u < target ? 1 : 0;
    out.brake = v.u > target + 1.5 ? clamp((v.u - target) / 6, 0.3, 1) : 0;
    out.drift = this.driftOn;
    out.fire = false;
    out.nitro = this.useNitro && v.nitro > 55 && Math.abs(out.steer) < 0.12 && target >= cap - 0.5;
  }
}
