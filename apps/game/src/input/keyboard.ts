import { makeInput, type InputFrame } from '@paname/shared';
import { HELD_CODES, PRESS_CODES, bindingOf, type Action, type HeldInput } from './bindings';

export type { Action } from './bindings';

type ActionHandler = (a: Action) => void;

const KEYS: Record<HeldInput, string[]> = {
  left: bindingOf('left').keys,
  right: bindingOf('right').keys,
  gas: bindingOf('gas').keys,
  brake: bindingOf('brake').keys,
  drift: bindingOf('drift').keys,
  nitro: bindingOf('nitro').keys,
  fire: bindingOf('fire').keys,
  punch: bindingOf('punch').keys,
  kick: bindingOf('kick').keys,
  swap: bindingOf('swap').keys,
  rocket: bindingOf('rocket').keys,
  lookBack: bindingOf('lookBack').keys,
};

/** Keyboard controller. Edge-triggered actions go to a handler; held keys are sampled into an InputFrame. Every key comes from input/bindings.ts. */
export class KeyboardInput {
  private readonly down = new Set<string>();
  private handler: ActionHandler = () => undefined;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.repeat) {
        if (HELD_CODES.has(e.code)) e.preventDefault();
        return;
      }
      if (HELD_CODES.has(e.code)) {
        this.down.add(e.code);
        e.preventDefault();
      }
      const action = PRESS_CODES.get(e.code);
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

  private held(id: HeldInput): boolean {
    for (const c of KEYS[id]) if (this.down.has(c)) return true;
    return false;
  }

  get lookBack(): boolean {
    return this.held('lookBack');
  }

  has(code: string): boolean {
    return this.down.has(code);
  }

  sample(out: InputFrame = makeInput()): InputFrame {
    out.steer = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    out.throttle = this.held('gas') ? 1 : 0;
    out.brake = this.held('brake') ? 1 : 0;
    out.drift = this.held('drift');
    out.nitro = this.held('nitro');
    out.fire = this.held('fire');
    out.punch = this.held('punch');
    out.kick = this.held('kick');
    out.swap = this.held('swap');
    out.rocket = this.held('rocket');
    return out;
  }
}
