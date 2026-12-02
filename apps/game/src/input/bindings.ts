import type { StringKey } from '../i18n/i18n';

/** One-shot actions (edge triggered): the game decides what each does. */
export type Action = 'camera' | 'reset' | 'pause' | 'mute' | 'horn' | 'stats' | 'livery' | 'autopilot' | 'controls';
/** Inputs that count while the key is held. */
export type HeldInput = 'left' | 'right' | 'gas' | 'brake' | 'drift' | 'nitro' | 'fire' | 'punch' | 'kick' | 'swap' | 'rocket' | 'lookBack';
export type BindingId = Action | HeldInput;
export type Group = 'drive' | 'fight' | 'game';

export interface BindingDef {
  id: BindingId;
  /** `held`: sampled every tick into the input frame. `press`: one event per key press. */
  kind: 'held' | 'press';
  /** KeyboardEvent.code values (physical keys); the first is the one the guide leads with. */
  keys: string[];
  group: Group;
  /** What it does, as a translation key. */
  label: StringKey;
  /** The same action on the on-screen buttons of a phone, when there is one. */
  touch?: string;
  /** Left out of the player-facing guide (debug only). */
  hidden?: boolean;
}

/**
 * Every keyboard control of the game, in one place. The keyboard handler is built from this table, and so is the controls guide,
 * so what the guide shows is exactly what the game listens for. Change a key here and both follow.
 */
export const BINDINGS: readonly BindingDef[] = [
  { id: 'gas', kind: 'held', keys: ['KeyW', 'ArrowUp'], group: 'drive', label: 'act.gas', touch: 'GAS' },
  { id: 'brake', kind: 'held', keys: ['KeyS', 'ArrowDown'], group: 'drive', label: 'act.brake', touch: 'BRK' },
  { id: 'left', kind: 'held', keys: ['KeyA', 'ArrowLeft'], group: 'drive', label: 'act.left', touch: '◀' },
  { id: 'right', kind: 'held', keys: ['KeyD', 'ArrowRight'], group: 'drive', label: 'act.right', touch: '▶' },
  { id: 'drift', kind: 'held', keys: ['ShiftLeft', 'ShiftRight'], group: 'drive', label: 'act.drift', touch: 'DRIFT' },
  { id: 'nitro', kind: 'held', keys: ['Space'], group: 'drive', label: 'act.nitro', touch: 'NOS' },
  { id: 'reset', kind: 'press', keys: ['KeyR'], group: 'drive', label: 'act.reset' },
  { id: 'camera', kind: 'press', keys: ['KeyC'], group: 'drive', label: 'act.camera' },
  { id: 'lookBack', kind: 'held', keys: ['KeyB'], group: 'drive', label: 'act.lookBack' },
  { id: 'horn', kind: 'press', keys: ['KeyH'], group: 'drive', label: 'act.horn' },
  { id: 'fire', kind: 'held', keys: ['KeyF', 'ControlLeft'], group: 'fight', label: 'act.fire', touch: 'FIRE' },
  { id: 'rocket', kind: 'held', keys: ['KeyE'], group: 'fight', label: 'act.rocket', touch: 'ROCKET' },
  { id: 'swap', kind: 'held', keys: ['KeyQ'], group: 'fight', label: 'act.swap', touch: 'SWAP' },
  { id: 'punch', kind: 'held', keys: ['KeyJ'], group: 'fight', label: 'act.punch', touch: 'PUNCH' },
  { id: 'kick', kind: 'held', keys: ['KeyK'], group: 'fight', label: 'act.kick', touch: 'KICK' },
  { id: 'pause', kind: 'press', keys: ['KeyP', 'Escape'], group: 'game', label: 'act.pause', touch: 'II' },
  { id: 'controls', kind: 'press', keys: ['Slash', 'F1'], group: 'game', label: 'act.controls' },
  { id: 'mute', kind: 'press', keys: ['KeyM'], group: 'game', label: 'act.mute' },
  { id: 'livery', kind: 'press', keys: ['KeyL'], group: 'game', label: 'act.livery' },
  { id: 'stats', kind: 'press', keys: ['F3'], group: 'game', label: 'act.stats' },
  { id: 'autopilot', kind: 'press', keys: ['KeyT'], group: 'game', label: 'act.autopilot', hidden: true },
];

export const GROUPS: readonly Group[] = ['drive', 'fight', 'game'];

export const bindingOf = (id: BindingId): BindingDef => {
  const b = BINDINGS.find((x) => x.id === id);
  if (!b) throw new Error(`no binding for ${id}`);
  return b;
};

/** Key code -> the held input it drives. */
export const HELD_CODES: ReadonlyMap<string, HeldInput> = new Map(BINDINGS.filter((b) => b.kind === 'held').flatMap((b) => b.keys.map((k): [string, HeldInput] => [k, b.id as HeldInput])));
/** Key code -> the one-shot action it triggers. */
export const PRESS_CODES: ReadonlyMap<string, Action> = new Map(BINDINGS.filter((b) => b.kind === 'press').flatMap((b) => b.keys.map((k): [string, Action] => [k, b.id as Action])));

/** What a physical key prints on this keyboard (Chrome knows: W is Z on a French layout). */
export type KeyLayout = ReadonlyMap<string, string>;

const NAMED: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  Space: 'Space',
  Escape: 'Esc',
  Slash: '?',
};

/** A short, readable name for a key code: Z for the W key on a French keyboard, Shift, Space, ↑. */
export function keyLabel(code: string, layout?: KeyLayout | null): string {
  const named = NAMED[code];
  if (named) return named;
  const printed = layout?.get(code);
  if (printed && printed.length > 0) return printed.length === 1 ? printed.toUpperCase() : printed;
  if (code.startsWith('Key')) return code.slice(3);
  return code;
}

/** The keys to show for a binding: up to two different labels, the primary key first. */
export function keysToShow(b: BindingDef, layout?: KeyLayout | null): string[] {
  const out: string[] = [];
  for (const c of b.keys) {
    const l = keyLabel(c, layout);
    if (!out.includes(l)) out.push(l);
    if (out.length === 2) break;
  }
  return out;
}

/** Asks the browser for the keyboard layout (Chromium only); resolves to null elsewhere. */
export async function loadKeyLayout(): Promise<KeyLayout | null> {
  const kb = (typeof navigator === 'undefined' ? undefined : (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard);
  if (!kb) return null;
  try {
    return await kb.getLayoutMap();
  } catch {
    return null;
  }
}
