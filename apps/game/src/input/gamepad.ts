import { makeInput, type InputFrame } from '@paname/shared';
import { mapPad, PAD, type PadSnapshot } from './gamepadMap';

export type PadAction = 'pause' | 'camera' | 'horn' | 'reset';

/** Polls the first connected gamepad; edge-triggered buttons (Start, D-pad up/down, Back) become actions. */
export class GamepadInput {
  private handler: (a: PadAction) => void = () => undefined;
  private last: boolean[] = [];
  private lastActive = false;
  /** True once any controller has been used this session (the touch overlay hides itself then). */
  used = false;

  onAction(h: (a: PadAction) => void): void {
    this.handler = h;
  }

  private pad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) if (p && p.connected && p.mapping === 'standard') return p;
    return null;
  }

  get connected(): boolean {
    return this.pad() !== null;
  }

  /** Merges the pad into `out` when it is being used; returns whether it was. */
  sample(out: InputFrame = makeInput()): boolean {
    const p = this.pad();
    if (!p) return false;
    const snap: PadSnapshot = { axes: p.axes, buttons: p.buttons.map((b) => b.value) };
    const pressed = p.buttons.map((b) => b.pressed);
    const edges: Array<[number, PadAction]> = [
      [PAD.START, 'pause'],
      [PAD.UP, 'camera'],
      [PAD.R3, 'camera'],
      [PAD.DOWN, 'horn'],
      [PAD.BACK, 'reset'],
    ];
    for (const [i, action] of edges) if (pressed[i] && !this.last[i]) this.handler(action);
    this.last = pressed;
    const active = mapPad(snap, out);
    if (active) this.used = true;
    this.lastActive = active;
    return active;
  }

  get active(): boolean {
    return this.lastActive;
  }

  /** A short rumble (impacts, knock-outs); silently ignored where unsupported. */
  rumble(strength: number, ms = 120): void {
    const p = this.pad();
    const act = (p as unknown as { vibrationActuator?: { playEffect(type: string, o: object): Promise<unknown> } } | null)?.vibrationActuator;
    void act?.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6) }).catch(() => undefined);
  }
}
