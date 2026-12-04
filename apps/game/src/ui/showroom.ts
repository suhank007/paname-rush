import { buyPaint, buyVehicle, carStats, CAR_DESC, CAR_NAMES, ownsPaint, ownsVehicle, PAINT_COST, PAINT_HEX, selectVehicle, VEHICLES, vehicleDef, type VehicleDef } from '@paname/shared';
import { getLang, t, type StringKey } from '../i18n/i18n';
import { store } from '../meta/store';

export interface ShowroomHooks {
  /** Shows a car and paint on the grid behind the panel (the player's car swaps live). */
  preview(vehicle: string, paint: string): Promise<void>;
  toast(text: string): void;
  /** Points or the chosen car changed (the points pill on the home screen follows). */
  changed(): void;
}

const CSS = `
#showroom { display: grid; gap: 10px; padding: 14px 16px 16px; border-radius: 18px; background: rgba(24,31,37,.88); border: 1px solid rgba(239,230,210,.16); box-shadow: 0 18px 50px rgba(0,0,0,.45); backdrop-filter: blur(10px); }
#showroom .sr-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; font-weight: 800; letter-spacing: .12em; }
#showroom .sr-top span { opacity: .75; }
#showroom .sr-tier { padding: 3px 10px; border-radius: 999px; background: rgba(242,194,48,.18); border: 1px solid rgba(242,194,48,.55); color: var(--yellow); opacity: 1; }
#showroom .sr-tier.locked { background: rgba(255,255,255,.1); border-color: rgba(255,255,255,.3); color: var(--cream); }
#showroom .sr-name { display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; gap: 6px; }
#showroom .sr-name h2 { margin: 0; min-width: 0; white-space: nowrap; text-align: center; font: 700 calc(40px * var(--fit, 1))/.95 var(--f-display); letter-spacing: .03em; text-transform: uppercase; }
#showroom .sr-nav { width: 44px; height: 44px; border-radius: 50%; border: 2px solid rgba(255,255,255,.25); background: rgba(255,255,255,.1); font-size: 26px; line-height: 1; padding: 0 0 3px; display: grid; place-items: center; transition: background .15s ease, transform .12s ease; }
#showroom .sr-nav:hover { background: var(--yellow); color: var(--ink); transform: scale(1.06); }
#showroom .sr-desc { margin: 0; font-size: 13.5px; line-height: 1.35; opacity: .85; text-align: center; min-height: 2.7em; }
#showroom .sr-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 7px 16px; }
#showroom .sr-stat { font-size: 11px; font-weight: 800; letter-spacing: .1em; opacity: .9; }
#showroom .sr-stat i { display: block; height: 6px; margin-top: 3px; border-radius: 3px; background: rgba(255,255,255,.15); position: relative; overflow: hidden; }
#showroom .sr-stat i::after { content: ''; position: absolute; inset: 0 auto 0 0; width: var(--v); background: var(--yellow); transition: width .35s cubic-bezier(.16,.9,.24,1); }
#showroom .sr-paints { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
#showroom .sr-paints label { font-size: 11px; font-weight: 800; letter-spacing: .12em; opacity: .7; margin-right: 2px; }
#showroom .sw { width: 28px; height: 28px; border-radius: 50%; border: 2px solid rgba(255,255,255,.3); padding: 0; position: relative; }
#showroom .sw.on { border-color: var(--yellow); box-shadow: 0 0 0 3px rgba(242,194,48,.35); }
#showroom .sw.locked::after { content: '🔒'; position: absolute; inset: 0; display: grid; place-items: center; font-size: 12px; background: rgba(0,0,0,.45); border-radius: 50%; }
#showroom .sr-act { display: grid; }
#showroom .sr-act .btn { font-size: 16px; padding: 10px 16px; }
#showroom .sr-act .btn[disabled] { opacity: .5; cursor: default; filter: none; }
#showroom .sr-use { text-align: center; font-weight: 900; letter-spacing: .12em; font-size: 14px; color: var(--yellow); padding: 8px 0 2px; }
#showroom .sr-dots { display: flex; justify-content: center; gap: 8px; flex-wrap: wrap; }
#showroom .sr-dot { width: 12px; height: 12px; border-radius: 50%; padding: 0; border: 2px solid rgba(255,255,255,.4); background: rgba(255,255,255,.4); }
#showroom .sr-dot.locked { background: transparent; }
#showroom .sr-dot.on { border-color: var(--yellow); background: var(--yellow); transform: scale(1.25); }
#showroom .sr-hint { text-align: center; font-size: 12px; opacity: .55; }
@media (max-height: 700px) { #showroom { gap: 8px; padding: 10px 14px 12px; } #showroom .sr-name h2 { font-size: calc(34px * var(--fit, 1)); } #showroom .sr-desc { min-height: 0; font-size: 12.5px; } #showroom .sr-hint { display: none; } }
@media (max-width: 760px) { #showroom .sr-desc, #showroom .sr-hint { display: none; } #showroom .sr-name h2 { font-size: calc(32px * var(--fit, 1)); } }
@media (max-height: 560px) { #showroom .sr-desc, #showroom .sr-dots { display: none; } #showroom .sr-name h2 { font-size: calc(28px * var(--fit, 1)); } #showroom .sr-stats { gap: 4px 14px; } }
`;

/** Which price band a car is in, for the tag on its card. */
export function tierKey(cost: number): StringKey {
  if (cost <= 0) return 'home.tier.starter';
  if (cost <= 500) return 'home.tier.street';
  if (cost <= 1100) return 'home.tier.pro';
  return 'home.tier.elite';
}

const STATS = ['speed', 'accel', 'grip', 'steer', 'drift'] as const;

/**
 * The showroom on the home screen: one car at a time with arrows, its five stat bars, paints and price. Arriving on a car you own
 * chooses it; a car you do not own can be looked at (it turns on the grid behind the panel) and bought with points.
 */
export class Showroom {
  private view: { vehicle: string; paint: string };
  private open = false;
  private want: { vehicle: string; paint: string } | null = null;
  private busy: Promise<void> | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: ShowroomHooks,
  ) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const first = VEHICLES[0]!;
    this.view = { vehicle: first.id, paint: first.paints[0]! };
    window.addEventListener('keydown', (e) => {
      if (!this.open || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
      // another panel (race setup, settings, controls) has the keyboard
      if (document.querySelector('.overlay.show:not(#setup)')) return;
      e.preventDefault();
      this.go(e.code === 'ArrowLeft' ? -1 : 1);
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** The home screen is up: show the chosen car. */
  show(): void {
    const s = store.save;
    const def = vehicleDef(s.vehicle) ?? VEHICLES[0]!;
    this.view = { vehicle: def.id, paint: s.paint[def.id] ?? def.paints[0]! };
    this.open = true;
    this.render();
  }

  hide(): void {
    this.open = false;
  }

  /** Puts the chosen car back on the grid (a race always uses it, never a car that was only looked at) and waits for it. */
  async settle(): Promise<void> {
    const s = store.save;
    const def = vehicleDef(s.vehicle) ?? VEHICLES[0]!;
    this.queue(def.id, s.paint[def.id] ?? def.paints[0]!);
    await this.busy;
  }

  /** Re-renders (language change, purchases). */
  render(): void {
    if (!this.open) return;
    const s = store.save;
    const def = vehicleDef(this.view.vehicle) ?? VEHICLES[0]!;
    const index = VEHICLES.findIndex((v) => v.id === def.id);
    const owned = ownsVehicle(s, def.id);
    const lang = getLang();
    const name = CAR_NAMES[def.id]?.[lang] ?? def.id;
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-roledescription', 'carousel');
    this.root.setAttribute('aria-label', t('garage.title'));

    const top = div('sr-top');
    const count = document.createElement('span');
    count.textContent = t('home.car', { n: index + 1, total: VEHICLES.length });
    const tier = document.createElement('span');
    tier.className = 'sr-tier' + (owned ? '' : ' locked');
    tier.textContent = owned ? t(tierKey(def.cost)) : `🔒 ${t('profile.points', { n: def.cost })}`;
    top.append(count, tier);

    const nameRow = div('sr-name');
    const prev = this.nav('‹', t('home.prev'), -1);
    const next = this.nav('›', t('home.next'), 1);
    const h2 = document.createElement('h2');
    h2.textContent = name;
    h2.setAttribute('aria-live', 'polite');
    nameRow.append(prev, h2, next);

    const desc = document.createElement('p');
    desc.className = 'sr-desc';
    desc.textContent = CAR_DESC[def.id]?.[lang] ?? '';

    const stats = div('sr-stats');
    const st = carStats(def.id);
    for (const k of STATS) {
      const cell = div('sr-stat');
      cell.append(document.createTextNode(t(`garage.stat.${k}` as StringKey)));
      const bar = document.createElement('i');
      bar.style.setProperty('--v', `${st[k]}%`);
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', `${t(`garage.stat.${k}` as StringKey)} ${st[k]}`);
      cell.appendChild(bar);
      stats.appendChild(cell);
    }

    const paints = div('sr-paints');
    const label = document.createElement('label');
    label.textContent = t('garage.paint');
    paints.appendChild(label);
    for (const p of def.paints) {
      const have = ownsPaint(s, def.id, p);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `sw${this.view.paint === p ? ' on' : ''}${have ? '' : ' locked'}`;
      b.style.background = PAINT_HEX[p] ?? '#ffffff';
      b.setAttribute('aria-label', p.replace(/^[a-z0-9]+_/, '').replace(/_/g, ' '));
      b.setAttribute('aria-pressed', String(this.view.paint === p));
      b.title = have ? '' : t('garage.paintBuy', { n: PAINT_COST });
      b.addEventListener('click', () => this.pickPaint(def, p));
      paints.appendChild(b);
    }

    const act = div('sr-act');
    act.appendChild(this.action(def));

    const dots = div('sr-dots');
    VEHICLES.forEach((v, i) => {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'sr-dot' + (i === index ? ' on' : '') + (ownsVehicle(s, v.id) ? '' : ' locked');
      d.setAttribute('aria-label', CAR_NAMES[v.id]?.[lang] ?? v.id);
      d.setAttribute('aria-current', String(i === index));
      d.title = t('home.pick', { n: i + 1 });
      d.addEventListener('click', () => this.pick(v.id));
      dots.appendChild(d);
    });

    const hint = div('sr-hint');
    hint.textContent = t('home.arrows');

    this.root.replaceChildren(top, nameRow, desc, stats, paints, act, dots, hint);
    // a long name shrinks to fit its line instead of wrapping and moving everything below it
    h2.style.removeProperty('--fit');
    if (h2.clientWidth > 0 && h2.scrollWidth > h2.clientWidth) h2.style.setProperty('--fit', String(Math.max(0.5, (h2.clientWidth / h2.scrollWidth) * 0.97)));
  }

  private nav(glyph: string, label: string, delta: number): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sr-nav';
    b.textContent = glyph;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => this.go(delta));
    return b;
  }

  /** The one thing to do about the car in view: nothing (it is yours and in use), buy the car, or buy the paint. */
  private action(def: VehicleDef): HTMLElement {
    const s = store.save;
    const owned = ownsVehicle(s, def.id);
    if (owned && ownsPaint(s, def.id, this.view.paint)) {
      const use = div('sr-use');
      use.textContent = `✓ ${t('garage.selected')}`;
      return use;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    const cost = owned ? PAINT_COST : def.cost;
    const poor = s.points < cost;
    b.textContent = poor ? t('garage.poor', { n: cost - s.points }) : owned ? t('garage.paintBuy', { n: PAINT_COST }) : t('garage.buy', { n: def.cost });
    b.disabled = poor;
    b.addEventListener('click', () => (owned ? this.buyPaintNow(def) : this.buyCarNow(def)));
    return b;
  }

  private go(delta: number): void {
    const i = VEHICLES.findIndex((v) => v.id === this.view.vehicle);
    this.pick(VEHICLES[(i + delta + VEHICLES.length) % VEHICLES.length]!.id);
  }

  /** Shows a car. One you own is chosen at once, with the paint you last used on it. */
  private pick(id: string): void {
    const def = vehicleDef(id);
    if (!def || id === this.view.vehicle) return;
    const s = store.save;
    const paint = s.paint[id] ?? def.paints[0]!;
    this.view = { vehicle: id, paint };
    if (ownsVehicle(s, id) && selectVehicle(s, id, paint)) store.commit();
    this.queue(id, paint);
    this.render();
    this.hooks.changed();
  }

  private pickPaint(def: VehicleDef, paint: string): void {
    const s = store.save;
    this.view.paint = paint;
    if (ownsVehicle(s, def.id) && ownsPaint(s, def.id, paint) && selectVehicle(s, def.id, paint)) store.commit();
    this.queue(def.id, paint);
    this.render();
  }

  private buyCarNow(def: VehicleDef): void {
    const s = store.save;
    if (buyVehicle(s, def.id) !== 'ok') return;
    selectVehicle(s, def.id, def.paints[0]);
    store.commit();
    this.view.paint = def.paints[0]!;
    this.hooks.toast(t('toast.bought'));
    this.hooks.changed();
    this.queue(def.id, this.view.paint);
    this.render();
  }

  private buyPaintNow(def: VehicleDef): void {
    const s = store.save;
    if (buyPaint(s, def.id, this.view.paint) !== 'ok') return;
    selectVehicle(s, def.id, this.view.paint);
    store.commit();
    this.hooks.toast(t('toast.paintBought'));
    this.hooks.changed();
    this.render();
  }

  /** Previews run one at a time and only the newest request matters, so clicking through the cars quickly never leaves an old one on the grid. */
  private queue(vehicle: string, paint: string): void {
    this.want = { vehicle, paint };
    if (this.busy) return;
    this.busy = (async () => {
      while (this.want) {
        const w = this.want;
        this.want = null;
        try {
          await this.hooks.preview(w.vehicle, w.paint);
        } catch {
          /* the car that was on the grid stays */
        }
      }
      this.busy = null;
    })();
  }
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}
