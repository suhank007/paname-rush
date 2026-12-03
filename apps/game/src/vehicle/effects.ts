import * as THREE from 'three';
import { Rng, type VehicleState } from '@paname/shared';
import type { CarRig } from './car';
import { Cloud } from '../render/particles';
import { flipSheets } from '../render/flipbook';
import type { SkidMarks } from '../render/skidMarks';

const DEFAULT_MAX = 180;

export interface VehicleFxContext {
  /** Where the tyres leave their marks; none means the tyres leave nothing (phones). */
  skids?: SkidMarks | null;
  /** Phones: smaller sprite sheets. */
  lo?: boolean;
}

/** Tyre smoke that billows (a flipbook of puffs), rubber left on the road, and the nitro flame cones, for one vehicle. */
export class VehicleFx {
  readonly group = new THREE.Group();
  private readonly cloud: Cloud;
  private readonly skids: SkidMarks | null;
  private readonly skidKeys: number[] = [];
  /** Seconds of forced rear-tyre smoke (a launch). */
  private forceSmoke = 0;
  private readonly rng = new Rng(99);
  private readonly flames: THREE.Mesh[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly flameMatNitro = new THREE.MeshBasicMaterial({ color: 0x19d3ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly flameMatBoost = new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });

  constructor(
    private readonly rig: CarRig,
    maxParticles = DEFAULT_MAX,
    ctx: VehicleFxContext = {},
  ) {
    this.cloud = new Cloud(maxParticles, flipSheets(ctx.lo ?? false).smoke, false, true, 0.35);
    this.group.add(this.cloud.points);
    this.skids = ctx.skids ?? null;
    if (this.skids) for (let i = 0; i < rig.smoke.length; i++) this.skidKeys.push(this.skids.newKey());

    const coneGeo = new THREE.ConeGeometry(0.11, 0.9, 10);
    coneGeo.rotateX(-Math.PI / 2); // tip points along -Z (behind the car)
    coneGeo.translate(0, 0, -0.45);
    for (const ex of rig.exhaust) {
      const flame = new THREE.Mesh(coneGeo, this.flameMatNitro);
      flame.visible = false;
      ex.add(flame);
      this.flames.push(flame);
    }
  }

  /** A burst of rear-tyre smoke for `seconds` (the Charger's launch). */
  burst(seconds: number): void {
    this.forceSmoke = seconds;
  }

  /** `groundY` is the road under the car (the marks lie on it); `onRoad` false (on the grass, the pavement) leaves smoke but no rubber. */
  update(v: VehicleState, dt: number, groundY = 0, onRoad = true): void {
    const sliding = Math.abs(v.slip) > 0.2 && v.u > 8;
    const braking = v.longAccel < -14 && v.u > 12; // a hard stop leaves a lighter mark
    this.forceSmoke = Math.max(0, this.forceSmoke - dt);
    const smoking = sliding || v.drifting || this.forceSmoke > 0;
    if (smoking) {
      const heavy = Math.min(1, 0.45 + Math.abs(v.slip) * 1.3);
      for (const anchor of this.rig.smoke) {
        anchor.getWorldPosition(this.tmp);
        const n = this.forceSmoke > 0 ? 2 : Math.random() < 0.8 ? 1 : 0;
        for (let k = 0; k < n; k++) {
          this.cloud.emit({
            x: this.tmp.x + this.rng.range(-0.2, 0.2),
            y: this.tmp.y + 0.1,
            z: this.tmp.z + this.rng.range(-0.2, 0.2),
            vx: v.vx * 0.12 + this.rng.range(-0.6, 0.6),
            vy: this.rng.range(0.5, 1.3),
            vz: v.vz * 0.12 + this.rng.range(-0.6, 0.6),
            size: this.rng.range(1.1, 1.8) * (0.8 + heavy * 0.4),
            life: this.rng.range(0.9, 1.5),
            r: 0.86,
            g: 0.86,
            b: 0.88,
            alpha: 0.2 + heavy * 0.22,
            grow: 1.7,
            drag: 0.9,
            rot: this.rng.range(0, 6.28),
            spin: this.rng.range(-1.2, 1.2),
          });
        }
      }
    }
    if (this.skids) {
      const strength = !onRoad ? 0 : this.forceSmoke > 0 ? 0.7 : sliding || v.drifting ? Math.min(0.85, 0.38 + Math.abs(v.slip) * 0.9 + (v.drifting ? 0.12 : 0)) : braking ? 0.45 : 0;
      for (let i = 0; i < this.rig.smoke.length; i++) {
        const key = this.skidKeys[i]!;
        if (strength <= 0) {
          this.skids.lift(key);
          continue;
        }
        this.rig.smoke[i]!.getWorldPosition(this.tmp);
        this.skids.stamp(key, this.tmp.x, groundY, this.tmp.z, strength);
      }
    }
    this.cloud.update(dt);

    const boosting = v.nitroOn || v.boostTime > 0;
    for (const f of this.flames) {
      f.visible = boosting;
      if (boosting) {
        f.material = v.nitroOn ? this.flameMatNitro : this.flameMatBoost;
        const flick = 0.8 + Math.random() * 0.5;
        f.scale.set(1, 1, (v.nitroOn ? 1.6 : 1.0) * flick);
      }
    }
  }
}
