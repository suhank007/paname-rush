import { t, type StringKey } from '../i18n/i18n';
import { store } from '../meta/store';

export interface SettingsHooks {
  /** Volumes changed (live preview). */
  onVolumes(): void;
  /** Touch mode or reduce-motion changed. */
  onInput(): void;
  onClose(): void;
}

const CSS = `
#settings { position: fixed; inset: 0; z-index: 7; display: none; place-items: center; padding: 16px; background: rgba(10,14,18,.62); backdrop-filter: blur(6px); }
#settings.show { display: grid; }
#settings .card { width: min(520px, 100%); }
#settings .rng { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 4px 10px; }
#settings .rng label { font-size: 12px; font-weight: 800; letter-spacing: .12em; opacity: .7; }
#settings .rng output { font-weight: 800; font-size: 13px; min-width: 3ch; text-align: right; }
#settings input[type=range] { grid-column: 1 / -1; width: 100%; accent-color: var(--yellow); }
#settings .help { font-size: 12.5px; line-height: 1.45; opacity: .8; display: grid; gap: 4px; }
#settings .note { font-size: 12px; opacity: .65; min-height: 1.2em; }
`;

/** Volume sliders, graphics and touch options, and a controls cheat-sheet whose key labels follow the keyboard layout (AZERTY). */
export class SettingsPanel {
  private readonly root: HTMLElement;
  private open = false;
  private keys = 'W A S D';

  constructor(private readonly hooks: SettingsHooks) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'settings';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    document.body.appendChild(this.root);
    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
    // Chrome reports what the physical W/A/S/D keys print on this layout (Z/Q/S/D on a French keyboard)
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    void kb?.getLayoutMap().then((m) => {
      this.keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((c) => (m.get(c) ?? c.slice(3)).toUpperCase()).join(' ');
      this.render();
    }).catch(() => undefined);
  }

  get isOpen(): boolean {
    return this.open;
  }

  show(): void {
    this.open = true;
    this.root.classList.add('show');
    this.render();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.root.classList.remove('show');
    store.commit();
    this.hooks.onClose();
  }

  render(): void {
    if (!this.open) return;
    const s = store.save.settings;
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('h1');
    h.textContent = t('settings.title');
    this.root.setAttribute('aria-label', t('settings.title'));
    card.appendChild(h);

    const slider = (key: 'master' | 'sfx' | 'music', label: StringKey): HTMLElement => {
      const wrap = document.createElement('div');
      wrap.className = 'rng';
      const l = document.createElement('label');
      l.textContent = t(label);
      const out = document.createElement('output');
      out.textContent = `${Math.round(s[key] * 100)}`;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.value = String(Math.round(s[key] * 100));
      input.addEventListener('input', () => {
        s[key] = Number(input.value) / 100;
        out.textContent = input.value;
        this.hooks.onVolumes();
      });
      input.addEventListener('change', () => store.commit());
      wrap.append(l, out, input);
      return wrap;
    };
    card.append(slider('master', 'settings.master'), slider('sfx', 'settings.sfx'), slider('music', 'settings.music'));

    const chips = <T extends string>(label: StringKey, current: T, items: ReadonlyArray<[T, StringKey]>, set: (v: T) => void, note?: StringKey): HTMLElement => {
      const g = document.createElement('div');
      g.className = 'group';
      const l = document.createElement('label');
      l.textContent = t(label);
      const box = document.createElement('div');
      box.className = 'chips';
      for (const [value, text] of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = value === current ? 'chip on' : 'chip';
        b.textContent = t(text);
        b.addEventListener('click', () => {
          set(value);
          store.commit();
          this.render();
        });
        box.appendChild(b);
      }
      g.append(l, box);
      if (note) {
        const n = document.createElement('div');
        n.className = 'note';
        n.textContent = t(note);
        g.appendChild(n);
      }
      return g;
    };
    card.appendChild(chips('settings.quality', s.quality, [['auto', 'quality.auto'], ['high', 'quality.high'], ['low', 'quality.low']], (v) => (s.quality = v), 'settings.reload'));
    card.appendChild(chips('settings.touch', s.touchControls, [['auto', 'touch.auto'], ['on', 'touch.on'], ['off', 'touch.off']], (v) => {
      s.touchControls = v;
      this.hooks.onInput();
    }));
    card.appendChild(chips('settings.motion', s.reduceMotion ? 'on' : 'off', [['off', 'touch.off'], ['on', 'touch.on']], (v) => {
      s.reduceMotion = v === 'on';
      this.hooks.onInput();
    }));

    const help = document.createElement('div');
    help.className = 'group';
    const hl = document.createElement('label');
    hl.textContent = t('settings.controls');
    const hb = document.createElement('div');
    hb.className = 'help';
    for (const line of [t('controls.keyboard', { keys: this.keys }), t('controls.pad'), t('controls.touch')]) {
      const d = document.createElement('div');
      d.textContent = line;
      hb.appendChild(d);
    }
    help.append(hl, hb);
    card.appendChild(help);

    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn';
    done.textContent = t('settings.close');
    done.addEventListener('click', () => this.close());
    card.appendChild(done);
    this.root.replaceChildren(card);
  }
}
