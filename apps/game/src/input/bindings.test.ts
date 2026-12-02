import { describe, expect, it } from 'vitest';
import { makeInput } from '@paname/shared';
import { BINDINGS, HELD_CODES, PRESS_CODES, bindingOf, keyLabel, keysToShow, type Action, type HeldInput, type KeyLayout } from './bindings';
import { KeyboardInput } from './keyboard';
import { mapPad, PAD, PAD_EDGES, PAD_HELD, padGuide } from './gamepadMap';
import { STRINGS } from '../i18n/i18n';

/** A keyboard target that needs no browser. */
function fakeWindow(): { target: Window; press(code: string): void; release(code: string): void } {
  const target = new EventTarget();
  const fire = (type: string, code: string): void => {
    const e = Object.assign(new Event(type, { cancelable: true }), { code, repeat: false });
    target.dispatchEvent(e);
  };
  return { target: target as unknown as Window, press: (c) => fire('keydown', c), release: (c) => fire('keyup', c) };
}

const FIELD: Record<Exclude<HeldInput, 'left' | 'right' | 'lookBack'>, 'throttle' | 'brake' | 'drift' | 'nitro' | 'fire' | 'punch' | 'kick' | 'swap' | 'rocket'> = {
  gas: 'throttle',
  brake: 'brake',
  drift: 'drift',
  nitro: 'nitro',
  fire: 'fire',
  punch: 'punch',
  kick: 'kick',
  swap: 'swap',
  rocket: 'rocket',
};

describe('keyboard bindings', () => {
  it('never put one key on two actions', () => {
    const seen = new Map<string, string>();
    for (const b of BINDINGS) {
      for (const k of b.keys) {
        expect(seen.get(k), `${k} is bound to both ${seen.get(k)} and ${b.id}`).toBeUndefined();
        seen.set(k, b.id);
      }
    }
  });

  it('drive the game: every key listed for a held input really sets that input', () => {
    for (const b of BINDINGS.filter((x) => x.kind === 'held')) {
      for (const code of b.keys) {
        const w = fakeWindow();
        const kb = new KeyboardInput(w.target);
        w.press(code);
        const frame = kb.sample(makeInput());
        if (b.id === 'left') expect(frame.steer, code).toBe(-1);
        else if (b.id === 'right') expect(frame.steer, code).toBe(1);
        else if (b.id === 'lookBack') expect(kb.lookBack, code).toBe(true);
        else expect(frame[FIELD[b.id as keyof typeof FIELD]], `${b.id} via ${code}`).toBeTruthy();
        w.release(code);
        expect(kb.sample(makeInput()).steer).toBe(0);
      }
    }
  });

  it('send the right action for every key listed for a one-shot action', () => {
    for (const b of BINDINGS.filter((x) => x.kind === 'press')) {
      for (const code of b.keys) {
        const w = fakeWindow();
        const kb = new KeyboardInput(w.target);
        const got: Action[] = [];
        kb.onAction((a) => got.push(a));
        w.press(code);
        expect(got, `${b.id} via ${code}`).toEqual([b.id]);
      }
    }
  });

  it('ignore keys that are not in the table', () => {
    const w = fakeWindow();
    const kb = new KeyboardInput(w.target);
    const got: Action[] = [];
    kb.onAction((a) => got.push(a));
    w.press('KeyZ');
    w.press('KeyX');
    expect(got).toEqual([]);
    expect(HELD_CODES.has('KeyZ') || PRESS_CODES.has('KeyZ')).toBe(false);
  });

  it('have an English and a French label for everything the guide shows', () => {
    for (const b of BINDINGS) {
      expect(STRINGS.en[b.label], b.label).toBeTruthy();
      expect(STRINGS.fr[b.label], b.label).toBeTruthy();
    }
  });
});

describe('key names', () => {
  it('show what the player\'s keyboard prints: Z for the W key on a French layout', () => {
    const azerty: KeyLayout = new Map([['KeyW', 'z'], ['KeyA', 'q'], ['KeyS', 's'], ['KeyD', 'd']]);
    expect(keyLabel('KeyW', azerty)).toBe('Z');
    expect(keyLabel('KeyA', azerty)).toBe('Q');
    expect(keysToShow(bindingOf('gas'), azerty)).toEqual(['Z', '↑']);
  });

  it('fall back to the key code when the browser cannot say', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('ArrowLeft')).toBe('←');
    expect(keyLabel('ShiftLeft')).toBe('Shift');
    expect(keyLabel('Space')).toBe('Space');
    expect(keyLabel('Escape')).toBe('Esc');
    expect(keysToShow(bindingOf('drift'))).toEqual(['Shift']); // both Shift keys read the same: shown once
    expect(keysToShow(bindingOf('controls'))).toEqual(['?', 'F1']);
  });
});

describe('gamepad layout shown in the guide', () => {
  const press = (button: number): ReturnType<typeof makeInput> => {
    const buttons = new Array<number>(16).fill(0);
    buttons[button] = 1;
    const out = makeInput();
    mapPad({ axes: [0, 0], buttons }, out);
    return out;
  };

  it('is the mapping the game really uses', () => {
    expect(press(PAD_HELD.gas).throttle).toBeGreaterThan(0);
    expect(press(PAD_HELD.brake).brake).toBeGreaterThan(0);
    expect(press(PAD_HELD.nitro).nitro).toBe(true);
    expect(press(PAD_HELD.drift).drift).toBe(true);
    expect(press(PAD_HELD.punch).punch).toBe(true);
    expect(press(PAD_HELD.kick).kick).toBe(true);
    expect(press(PAD_HELD.fire).fire).toBe(true);
    expect(press(PAD_HELD.swap).swap).toBe(true);
    expect(press(PAD_HELD.rocket).rocket).toBe(true);
    expect(PAD_HELD.nitro).toBe(PAD.A);
  });

  it('lists every action the pad can do, with the button it is on', () => {
    const rows = new Map(padGuide().map((r) => [r.id, r.control]));
    expect(rows.get('gas')).toBe('RT');
    expect(rows.get('nitro')).toBe('A');
    expect(rows.get('pause')).toBe('Start');
    expect(rows.get('camera')).toBe('D-pad ↑ / R3');
    for (const [, action] of PAD_EDGES) expect(rows.has(action), action).toBe(true);
    for (const id of rows.keys()) expect(BINDINGS.some((b) => b.id === id), id).toBe(true); // every row has a label to show
  });
});
