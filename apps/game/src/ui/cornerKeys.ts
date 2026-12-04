import { bindingOf, keysToShow, loadKeyLayout, type BindingId, type KeyLayout } from '../input/bindings';
import { onLangChange, t, type StringKey } from '../i18n/i18n';

const CSS = `
#cornerKeys { display: grid; gap: 6px; padding: 12px 14px 14px; border-radius: 16px; background: rgba(24,31,37,.88); border: 1px solid rgba(239,230,210,.16); box-shadow: 0 18px 50px rgba(0,0,0,.45); backdrop-filter: blur(10px); }
#cornerKeys h3 { margin: 0 0 2px; font-size: 12px; font-weight: 800; letter-spacing: .14em; opacity: .75; }
#cornerKeys .ck-row { display: grid; grid-template-columns: minmax(84px, auto) 1fr; gap: 10px; align-items: center; font-size: 13.5px; min-height: 26px; }
#cornerKeys .ck-keys { display: flex; flex-wrap: nowrap; gap: 4px; }
#cornerKeys kbd { min-width: 26px; padding: 2px 7px; border-radius: 7px; text-align: center; background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.28); border-bottom-width: 3px; font: inherit; font-weight: 800; font-size: 13px; line-height: 1.2; }
#cornerKeys .chip { margin-top: 4px; font-size: 12px; padding: 6px 12px; justify-self: start; }
@media (max-height: 760px) { #cornerKeys .ck-row.minor { display: none; } }
@media (pointer: coarse) { #cornerKeys { display: none; } }
`;

interface Row {
  keys: () => string[];
  label: StringKey;
  /** Hidden first when the screen is short. */
  minor?: boolean;
}

/**
 * The controls card in the bottom-right corner of the home screen. Keys come from input/bindings.ts (the table the keyboard handler is
 * built from) and show as this keyboard prints them, so it cannot disagree with the game. The full list is behind ALL CONTROLS.
 */
export class CornerKeys {
  private layout: KeyLayout | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly onAll: () => void,
  ) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    onLangChange(() => this.render());
    void loadKeyLayout().then((l) => {
      this.layout = l;
      this.render();
    });
    this.render();
  }

  private keysOf(id: BindingId): string[] {
    return keysToShow(bindingOf(id), this.layout);
  }

  render(): void {
    const rows: Row[] = [
      { keys: () => this.keysOf('gas'), label: 'act.gas' },
      { keys: () => this.keysOf('brake'), label: 'act.brake' },
      { keys: () => [this.keysOf('left')[0]!, this.keysOf('right')[0]!], label: 'home.steer' },
      { keys: () => this.keysOf('drift'), label: 'act.drift' },
      { keys: () => this.keysOf('nitro'), label: 'act.nitro' },
      { keys: () => this.keysOf('fire'), label: 'act.fire', minor: true },
      { keys: () => this.keysOf('rocket'), label: 'act.rocket', minor: true },
      { keys: () => this.keysOf('camera'), label: 'act.camera', minor: true },
      { keys: () => this.keysOf('pause'), label: 'act.pause', minor: true },
    ];
    const head = document.createElement('h3');
    head.textContent = t('guide.title');
    const list = rows.map((r) => {
      const row = document.createElement('div');
      row.className = 'ck-row' + (r.minor ? ' minor' : '');
      const keys = document.createElement('div');
      keys.className = 'ck-keys';
      for (const k of r.keys()) {
        const e = document.createElement('kbd');
        e.textContent = k;
        keys.appendChild(e);
      }
      const label = document.createElement('span');
      label.textContent = t(r.label);
      row.append(keys, label);
      return row;
    });
    const all = document.createElement('button');
    all.type = 'button';
    all.className = 'chip';
    all.id = 'btnAllControls';
    all.textContent = t('home.allControls');
    all.addEventListener('click', () => this.onAll());
    this.root.replaceChildren(head, ...list, all);
  }
}
