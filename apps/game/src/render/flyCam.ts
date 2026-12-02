import * as THREE from 'three';

/**
 * A fly-around camera for looking at a city map (`?fly=1`): drag to look, W A S D to move, Space to rise, F to descend, Shift to go fast,
 * mouse wheel to change the base speed. It exists so a map can be inspected before free-roam driving exists; it never touches the race.
 */
export class FlyCam {
  readonly pos = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private speed = 60;
  private dragging = false;

  constructor(
    el: HTMLElement,
    private readonly keys: { has(code: string): boolean },
  ) {
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointerup', () => (this.dragging = false));
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.yaw -= e.movementX * 0.0035;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * 0.0035));
    });
    el.addEventListener('wheel', (e) => {
      this.speed = Math.max(8, Math.min(600, this.speed * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
      e.preventDefault();
    }, { passive: false });
  }

  /** Puts the camera at `pos` looking at `target`. */
  lookFrom(pos: THREE.Vector3, target: THREE.Vector3): void {
    this.pos.copy(pos);
    const d = target.clone().sub(pos);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  }

  /** Moves for `dt` seconds and returns where the camera looks. */
  update(dt: number, target: THREE.Vector3): void {
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 4 : 1;
    const v = this.speed * fast * dt;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.pos.addScaledVector(fwd, v);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.pos.addScaledVector(fwd, -v);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.pos.addScaledVector(right, v);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.pos.addScaledVector(right, -v);
    if (this.keys.has('Space')) this.pos.y += v;
    if (this.keys.has('KeyF')) this.pos.y -= v;
    target.copy(this.pos).add(fwd);
  }
}
