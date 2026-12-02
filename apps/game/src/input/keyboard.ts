import { makeInput, type InputFrame } from '@paname/shared';

export type Action = 'camera' | 'reset' | 'pause' | 'mute' | 'horn' | 'stats' | 'livery' | 'autopilot';

type ActionHandler = (a: Action) => void;

const HELD = new Set([
  'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown', 'KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'Space', 'KeyB',
  'KeyF', 'ControlLeft', 'KeyJ', 'KeyK', 'KeyQ',
]);

const PRESS: Record<string, Action> = {
  KeyC: 'camera',
  KeyR: 'reset',
  KeyP: 'pause',
  Escape: 'pause',
  KeyM: 'mute',
  KeyH: 'horn',
  F3: 'stats',
  KeyL: 'livery',
  KeyT: 'autopilot',
};

/** Keyboard controller. Edge-triggered actions go to a handler; held keys are sampled into an InputFrame. */
export class KeyboardInput {
  private readonly down = new Set<string>();
  private handler: ActionHandler = () => undefined;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.repeat) {
        if (HELD.has(e.code)) e.preventDefault();
        return;
      }
      if (HELD.has(e.code)) {
        this.down.add(e.code);
        e.preventDefault();
      }
      const action = PRESS[e.code];
      if (action) {
        e.preventDefault();
        this.handler(action);
      }
    });
    target.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    target.addEventListener('blur', () => this.down.clear());
  }

  onAction(handler: ActionHandler): void {
    this.handler = handler;
  }

  get lookBack(): boolean {
    return this.down.has('KeyB');
  }

  has(code: string): boolean {
    return this.down.has(code);
  }

  sample(out: InputFrame = makeInput()): InputFrame {
    const d = this.down;
    const left = d.has('KeyA') || d.has('ArrowLeft');
    const right = d.has('KeyD') || d.has('ArrowRight');
    out.steer = (right ? 1 : 0) - (left ? 1 : 0);
    out.throttle = d.has('KeyW') || d.has('ArrowUp') ? 1 : 0;
    out.brake = d.has('KeyS') || d.has('ArrowDown') ? 1 : 0;
    out.drift = d.has('ShiftLeft') || d.has('ShiftRight');
    out.nitro = d.has('Space');
    out.fire = d.has('KeyF') || d.has('ControlLeft');
    out.punch = d.has('KeyJ');
    out.kick = d.has('KeyK');
    out.swap = d.has('KeyQ');
    return out;
  }
}
