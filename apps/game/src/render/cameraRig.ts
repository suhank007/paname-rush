import * as THREE from 'three';
import { clamp, lerpAngle, type VehicleState } from '@paname/shared';
import type { CarRig } from '../vehicle/car';

export const CAMERA_MODES = ['CHASE', 'FAR CHASE', 'HOOD', 'TOP-DOWN'] as const;

/** Four camera modes (C cycles, B looks back). Smoothing is frame-rate independent. */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode = 0;
  lookBack = false;
  private heading = 0;
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private shake = 0;
  private fov = 62;
  private initialised = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.3, 1200);
  }

  cycle(): string {
    this.mode = (this.mode + 1) % CAMERA_MODES.length;
    this.initialised = false;
    return CAMERA_MODES[this.mode]!;
  }

  setMode(mode: number): void {
    this.mode = ((mode % CAMERA_MODES.length) + CAMERA_MODES.length) % CAMERA_MODES.length;
    this.initialised = false;
  }

  /** Jump straight to the target pose on the next update (after a teleport or a fast-forward). */
  snap(): void {
    this.initialised = false;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  addShake(amount: number): void {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  /** `carPos`/`carHeading` are the interpolated render pose of the player's car. */
  update(v: VehicleState, carPos: THREE.Vector3, carHeading: number, rig: CarRig, dt: number): void {
    const speed = Math.max(v.u, 0);
    const boosting = v.nitroOn || v.boostTime > 0;
    const velDir = speed > 4 ? Math.atan2(v.vx, v.vz) : carHeading;
    // blend towards the velocity direction so drifts are visible from the chase cams
    const target = lerpAngle(carHeading, velDir, this.mode <= 1 ? 0.45 : 0);
    if (!this.initialised) {
      this.heading = target;
    } else {
      this.heading = lerpAngle(this.heading, target, 1 - Math.exp(-5.5 * dt));
    }
    const hx = Math.sin(this.heading);
    const hz = Math.cos(this.heading);
    const dir = this.lookBack ? -1 : 1;

    // the chase camera keeps a car's length in frame: a 5.8 m Wingback sits further back than a 4.3 m Rally Four
    const size = clamp(rig.spec.length / 4.4, 0.92, 1.4);
    let dist = 6.6 * size;
    let height = 2.9 + (size - 1) * 1.5;
    let ahead = 7;
    let fovTarget = 62 + clamp(speed / 34, 0, 1.2) * 12 + (boosting ? 8 : 0);
    let stiff = 8;

    switch (this.mode) {
      case 1:
        dist = 12 * size;
        height = 5.6 + (size - 1) * 2;
        ahead = 10;
        break;
      case 2: {
        const hood = rig.camHood;
        if (hood) {
          hood.getWorldPosition(this.desired);
        } else {
          this.desired.copy(carPos).add(this.tmp.set(hx * 0.15, 1.3, hz * 0.15));
        }
        this.look.copy(carPos).add(this.tmp.set(hx * 30 * dir, 1.2, hz * 30 * dir));
        stiff = 40;
        fovTarget += 8;
        break;
      }
      case 3:
        height = 30 + speed * 0.4;
        dist = 0.001;
        ahead = 8;
        fovTarget = 52;
        break;
      default:
        break;
    }

    if (this.mode !== 2) {
      this.desired.set(carPos.x - hx * dist * dir, carPos.y + height, carPos.z - hz * dist * dir);
      this.look.set(carPos.x + hx * ahead * dir, carPos.y + (this.mode === 3 ? 0 : 1.2), carPos.z + hz * ahead * dir);
      if (this.lookBack && this.mode !== 3) this.look.set(carPos.x - hx * ahead, carPos.y + 1.2, carPos.z - hz * ahead);
      if (this.mode === 3) this.desired.set(carPos.x + hx * ahead * 0.6, carPos.y + height, carPos.z + hz * ahead * 0.6);
    }

    if (!this.initialised) {
      this.pos.copy(this.desired);
      this.initialised = true;
    } else {
      this.pos.lerp(this.desired, 1 - Math.exp(-stiff * dt));
    }
    this.camera.position.copy(this.pos);

    this.shake *= Math.exp(-6 * dt);
    if (this.shake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.5;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.5;
      this.camera.position.z += (Math.random() - 0.5) * this.shake * 0.5;
    }

    if (this.mode === 3) {
      this.camera.up.set(hx, 0, hz);
    } else {
      this.camera.up.set(0, 1, 0);
    }
    this.camera.lookAt(this.look);

    this.fov += (fovTarget - this.fov) * (1 - Math.exp(-4 * dt));
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
