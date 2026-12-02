import { BINDINGS, GROUPS, bindingOf, keysToShow, loadKeyLayout, type BindingDef, type BindingId, type KeyLayout } from '../input/bindings';
import { padGuide } from '../input/gamepadMap';
import { onLangChange, t, type StringKey } from '../i18n/i18n';

const SEEN_KEY = 'paname.controlsSeen';
const HINTS_KEY = 'paname.controlsHints';

/** Has this browser already been shown the guide? (A separate key, so the save format stays as it is.) */
export function controlsSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markControlsSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* private mode: the guide will simply show again */
  }
}

/** The reminder line under the countdown is shown for the first few races only. */
export function nextHintAllowed(max = 3): boolean {
  try {
    const n = Number(localStorage.getItem(HINTS_KEY) ?? '0');
    if (n >= max) return false;
    localStorage.setItem(HINTS_KEY, String(n + 1));
    return true;
  } catch {
    return false;
  }
}

const CSS = `
#controls .card { width: min(720px, 100%); gap: 14px; }
#controls h1 { font-size: 30px; }
#controls .goal { font-size: 15px; line-height: 1.45; opacity: .92; }
#controls .sect { display: grid; gap: 6px; }
#controls .sect > label { font-size: 12px; font-weight: 800; letter-spacing: .12em; opacity: .75; }
#controls .rows { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 22px; }
#controls .row { display: grid; grid-template-columns: minmax(104px, auto) 1fr; gap: 10px; align-items: center; font-size: 15px; min-height: 30px; }
#controls .keys { display: flex; flex-wrap: wrap; gap: 4px; }
#controls kbd { min-width: 30px; padding: 3px 8px; border-radius: 8px; text-align: center; background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.28); border-bottom-width: 3px; font: inherit; font-weight: 800; font-size: 14px; line-height: 1.2; }
#controls kbd.pad { background: rgba(25,211,255,.16); border-color: rgba(25,211,255,.45); }
#controls kbd.tap { background: rgba(242,194,48,.2); border-color: rgba(242,194,48,.55); border-radius: 50%; min-width: 44px; padding: 8px 6px; }
#controls .note { font-size: 14px; opacity: .85; line-height: 1.45; }
#controls .again { font-size: 13px; opacity: .7; }
@media (max-width: 640px) { #controls .rows { grid-template-columns: 1fr; } #controls h1 { font-size: 24px; } #controls .row { font-size: 14px; } }
@media (max-height: 520px) { #controls .card { padding: 14px 18px; gap: 8px; } #controls h1 { font-size: 22px; } }
`;

export type GuideMode = 'start' | 'help';

export interface GuideDeps {
  /** True when the on-screen touch buttons are showing. */
  touchVisible(): boolean;
  /** True when a standard gamepad is plugged in. */
  padConnected(): boolean;
}

/**
 * The "how to drive" screen. Every key shown is read from input/bindings.ts (the same table the keyboard handler is built from), the gamepad
 * layout from input/gamepadMap.ts and the touch buttons from the same table, so it cannot disagree with the game. Keys are shown as
 * the player's own keyboard prints them (Z Q S D on a French keyboard).
 */
export class ControlsGuide {
  private readonly root = document.createElement('div');
  private layout: KeyLayout | null = null;
  private opened = false;
  private mode: GuideMode = 'help';
  private onClose: (() => void) | null = null;
  private returnFocus: Element | null = null;

  constructor(private readonly deps: GuideDeps) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root.id = 'controls';
    this.root.className = 'overlay';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'controlsTitle');
    document.body.appendChild(this.root);
    onLangChange(() => this.render());
    void loadKeyLayout().then((l) => {
      this.layout = l;
      this.render();
    });
  }

  get isOpen(): boolean {
    return this.opened;
  }

  /** The keys of one action as text, for hints: "Z / ↑" style, primary key first. */
  keys(id: BindingId): string {
    return keysToShow(bindingOf(id), this.layout).join(' / ');
  }

  show(mode: GuideMode, onClose?: () => void): void {
    this.mode = mode;
    this.onClose = onClose ?? null;
    this.opened = true;
    this.returnFocus = document.activeElement;
    this.render();
    this.root.classList.add('show');
    this.root.querySelector<HTMLElement>('button.btn')?.focus();
  }

  close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.root.classList.remove('show');
    if (this.mode === 'start') markControlsSeen();
    (this.returnFocus as HTMLElement | null)?.focus?.();
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  private render(): void {
    const keyboardRows = (group: (typeof GROUPS)[number]): HTMLElement[] =>
      BINDINGS.filter((b) => b.group === group && !b.hidden).map((b) => this.row(keysToShow(b, this.layout), 'kbd', t(b.label)));

    const card = document.createElement('div');
    card.className = 'card';
    const head = document.createElement('div');
    const h1 = document.createElement('h1');
    h1.id = 'controlsTitle';
    h1.textContent = t('guide.title');
    const goal = document.createElement('p');
    goal.className = 'goal';
    goal.textContent = t('guide.goal', { drift: this.keys('drift') });
    head.append(h1, goal);
    card.appendChild(head);

    const touch = this.deps.touchVisible();
    if (touch) card.appendChild(this.touchSection());
    // the keyboard stays on screen unless the device is touch-only (a phone has no use for a key list)
    if (!touch || window.matchMedia?.('(pointer: fine)').matches) {
      for (const g of GROUPS) {
        const sect = document.createElement('div');
        sect.className = 'sect';
        const label = document.createElement('label');
        label.textContent = `${t('guide.keyboard')} · ${t(`guide.group.${g}` as StringKey)}`;
        const rows = document.createElement('div');
        rows.className = 'rows';
        rows.append(...keyboardRows(g));
        sect.append(label, rows);
        card.appendChild(sect);
      }
    }
    if (this.deps.padConnected()) card.appendChild(this.padSection());

    const again = document.createElement('div');
    again.className = 'again';
    again.textContent = t('guide.again', { help: this.keys('controls') });
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn';
    go.textContent = t(this.mode === 'start' ? 'guide.start' : 'guide.close');
    go.addEventListener('click', () => this.close());
    const btns = document.createElement('div');
    btns.className = 'btns';
    btns.appendChild(go);
    card.append(again, btns);
    this.root.replaceChildren(card);
    if (this.opened) go.focus();
  }

  private row(keys: string[], cls: 'kbd' | 'pad' | 'tap', text: string): HTMLElement {
    const row = document.createElement('div');
    row.className = 'row';
    const k = document.createElement('div');
    k.className = 'keys';
    for (const key of keys) {
      const e = document.createElement('kbd');
      if (cls !== 'kbd') e.className = cls;
      e.textContent = key;
      k.appendChild(e);
    }
    const label = document.createElement('span');
    label.textContent = text;
    row.append(k, label);
    return row;
  }

  private padSection(): HTMLElement {
    const sect = document.createElement('div');
    sect.className = 'sect';
    const label = document.createElement('label');
    label.textContent = t('guide.gamepad');
    const note = document.createElement('div');
    note.className = 'note';
    note.textContent = t('guide.gamepadNote');
    const rows = document.createElement('div');
    rows.className = 'rows';
    for (const p of padGuide()) rows.appendChild(this.row([p.control], 'pad', t(bindingOf(p.id).label)));
    sect.append(label, note, rows);
    return sect;
  }

  private touchSection(): HTMLElement {
    const sect = document.createElement('div');
    sect.className = 'sect';
    const label = document.createElement('label');
    label.textContent = t('guide.touch');
    const note = document.createElement('div');
    note.className = 'note';
    note.textContent = t('guide.touchBody');
    const rows = document.createElement('div');
    rows.className = 'rows';
    const withTouch = BINDINGS.filter((b): b is BindingDef & { touch: string } => b.touch !== undefined);
    for (const b of withTouch) rows.appendChild(this.row([b.touch], 'tap', t(b.label)));
    sect.append(label, note, rows);
    return sect;
  }
}
