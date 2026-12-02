import { buyPaint, buyVehicle, ownsPaint, ownsVehicle, PAINT_COST, selectVehicle, VEHICLES, type VehicleDef } from '@paname/shared';
import { t, type StringKey } from '../i18n/i18n';
import { store } from '../meta/store';
import { toyPaintHex } from '../vehicle/paints';

export interface GarageHooks {
  /** Shows a vehicle and paint on the grid behind the panel (the player's car swaps live). */
  preview(vehicle: string, paint: string): Promise<void>;
  /** Display names for the tuk-tuk liveries (id -> name). */
  liveryName(id: string): string;
  toast(text: string): void;
  onClose(): void;
}

const CSS = `
#garage { position: fixed; inset: 0; z-index: 6; display: none; pointer-events: none; font-family: inherit; }
#garage.show { display: block; }
#garage .panel { position: absolute; right: 14px; top: 14px; bottom: 14px; width: min(400px, 94vw); overflow: auto; pointer-events: auto; background: rgba(28,36,42,.94); border: 1px solid rgba(239,230,210,.14); border-radius: 18px; padding: 16px; display: grid; align-content: start; gap: 12px; box-shadow: 0 20px 60px rgba(0,0,0,.5); }
#garage h2 { margin: 0; font-size: 22px; letter-spacing: .08em; display: flex; justify-content: space-between; align-items: center; }
#garage h2 b { color: var(--yellow); font-size: 18px; }
#garage .car { display: grid; gap: 8px; padding: 10px 12px; border-radius: 14px; border: 2px solid transparent; background: rgba(255,255,255,.07); cursor: pointer; }
#garage .car:hover { background: rgba(255,255,255,.12); }
#garage .car.view { border-color: var(--yellow); }
#garage .car .name { font-weight: 900; letter-spacing: .06em; display: flex; justify-content: space-between; }
#garage .car .name small { opacity: .7; font-weight: 700; }
#garage .car p { margin: 0; font-size: 12.5px; opacity: .8; line-height: 1.3; }
#garage .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; }
#garage .stat { font-size: 10.5px; letter-spacing: .08em; opacity: .85; }
#garage .stat i { display: block; height: 5px; margin-top: 2px; border-radius: 3px; background: rgba(255,255,255,.15); position: relative; overflow: hidden; }
#garage .stat i::after { content: ''; position: absolute; inset: 0 auto 0 0; width: var(--v); background: var(--yellow); }
#garage .paints { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
#garage .paints label { font-size: 10.5px; letter-spacing: .1em; opacity: .7; margin-right: 4px; }
#garage .sw { width: 24px; height: 24px; border-radius: 50%; border: 2px solid rgba(255,255,255,.3); padding: 0; position: relative; }
#garage .sw.on { border-color: var(--yellow); box-shadow: 0 0 0 2px rgba(242,194,48,.35); }
#garage .sw.locked::after { content: '🔒'; position: absolute; inset: 0; display: grid; place-items: center; font-size: 11px; background: rgba(0,0,0,.45); border-radius: 50%; }
#garage .chipl { padding: 3px 8px; border-radius: 10px; font-size: 11px; font-weight: 800; background: rgba(255,255,255,.1); border: 2px solid transparent; }
#garage .chipl.on { border-color: var(--yellow); }
#garage .chipl.locked { opacity: .55; }
#garage .row { display: flex; gap: 8px; }
#garage .btn { flex: 1; }
#garage .btn[disabled] { opacity: .45; cursor: default; filter: none; }
@media (max-width: 720px) { #garage .panel { top: auto; height: 62vh; left: 8px; right: 8px; bottom: 8px; width: auto; } }
`;

/** The garage: pick a car and paint, buy with points. The car is previewed live on the grid behind the panel. */
export class Garage {
  private readonly root: HTMLElement;
  private view = { vehicle: 'tuktuk', paint: 'default_cobalt' };
  private open = false;

  constructor(
    private readonly hooks: GarageHooks,
    private readonly liveryIds: readonly string[],
  ) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'garage';
    document.body.appendChild(this.root);
    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Escape') {
        e.preventDefault();
        this.close();
      }
    });
  }

  get isOpen(): boolean {
    return this.open;
  }

  show(): void {
    const s = store.save;
    this.view = { vehicle: s.vehicle, paint: s.paint[s.vehicle] ?? VEHICLES.find((v) => v.id === s.vehicle)!.paints[0]! };
    this.open = true;
    this.root.classList.add('show');
    this.render();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.root.classList.remove('show');
    const s = store.save;
    void this.hooks.preview(s.vehicle, s.paint[s.vehicle] ?? VEHICLES.find((v) => v.id === s.vehicle)!.paints[0]!);
    this.hooks.onClose();
  }

  /** Re-renders (language change, purchases). */
  render(): void {
    if (!this.open) return;
    const s = store.save;
    const panel = document.createElement('div');
    panel.className = 'panel';
    const head = document.createElement('h2');
    head.innerHTML = `<span>${t('garage.title')}</span><b>${t('profile.points', { n: s.points })}</b>`;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', t('garage.title'));
    panel.appendChild(head);
    for (const def of VEHICLES) panel.appendChild(this.card(def));
    const back = document.createElement('button');
    back.className = 'btn secondary';
    back.type = 'button';
    back.textContent = t('garage.back');
    back.addEventListener('click', () => this.close());
    panel.appendChild(back);
    this.root.replaceChildren(panel);
  }

  private card(def: VehicleDef): HTMLElement {
    const s = store.save;
    const owned = ownsVehicle(s, def.id);
    const viewing = this.view.vehicle === def.id;
    const el = document.createElement('div');
    el.className = 'car' + (viewing ? ' view' : '');
    const name = document.createElement('div');
    name.className = 'name';
    const state = s.vehicle === def.id ? t('garage.selected') : owned ? '' : t('profile.points', { n: def.cost });
    name.innerHTML = `<span>${t(`vehicle.${def.id}` as StringKey)}</span><small>${state}</small>`;
    el.appendChild(name);
    el.addEventListener('click', () => {
      if (this.view.vehicle !== def.id) {
        this.view = { vehicle: def.id, paint: s.paint[def.id] ?? def.paints[0]! };
        void this.hooks.preview(this.view.vehicle, this.view.paint);
        this.render();
      }
    });
    if (!viewing) return el;

    const desc = document.createElement('p');
    desc.textContent = t(`vehicle.${def.id}.desc` as StringKey);
    el.appendChild(desc);
    const stats = document.createElement('div');
    stats.className = 'stats';
    const bar = (k: 'speed' | 'accel' | 'grip' | 'steer'): string => {
      const v = def.tune[k === 'speed' ? 'maxSpeed' : k];
      const pct = Math.max(8, Math.min(100, 55 + (v - 1) * 450));
      return `<div class="stat">${t(`garage.stat.${k}` as StringKey)}<i style="--v:${pct}%"></i></div>`;
    };
    stats.innerHTML = (['speed', 'accel', 'grip', 'steer'] as const).map(bar).join('');
    el.appendChild(stats);

    // paints
    const paints = document.createElement('div');
    paints.className = 'paints';
    const label = document.createElement('label');
    label.textContent = t('garage.paint');
    paints.appendChild(label);
    for (const p of def.paints) {
      const have = ownsPaint(s, def.id, p);
      const on = this.view.paint === p;
      const b = document.createElement('button');
      b.type = 'button';
      if (def.id === 'tuktuk') {
        b.className = `chipl${on ? ' on' : ''}${have ? '' : ' locked'}`;
        b.textContent = this.hooks.liveryName(p);
      } else {
        b.className = `sw${on ? ' on' : ''}${have ? '' : ' locked'}`;
        b.style.background = toyPaintHex(p);
        b.setAttribute('aria-label', p);
      }
      b.title = have ? '' : t('garage.paintBuy', { n: PAINT_COST });
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.view.paint = p;
        void this.hooks.preview(def.id, p);
        this.render();
      });
      paints.appendChild(b);
    }
    el.appendChild(paints);

    // actions
    const row = document.createElement('div');
    row.className = 'row';
    const act = document.createElement('button');
    act.type = 'button';
    act.className = 'btn';
    const paintOwned = ownsPaint(s, def.id, this.view.paint);
    if (!owned) {
      const poor = s.points < def.cost;
      act.textContent = poor ? t('garage.poor', { n: def.cost - s.points }) : t('garage.buy', { n: def.cost });
      act.disabled = poor;
      act.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (buyVehicle(s, def.id) === 'ok') {
          selectVehicle(s, def.id, def.paints[0]);
          store.commit();
          this.hooks.toast(t('toast.bought'));
          this.render();
        }
      });
    } else if (!paintOwned) {
      const poor = s.points < PAINT_COST;
      act.textContent = poor ? t('garage.poor', { n: PAINT_COST - s.points }) : t('garage.paintBuy', { n: PAINT_COST });
      act.disabled = poor;
      act.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (buyPaint(s, def.id, this.view.paint) === 'ok') {
          selectVehicle(s, def.id, this.view.paint);
          store.commit();
          this.hooks.toast(t('toast.paintBought'));
          this.render();
        }
      });
    } else {
      const current = s.vehicle === def.id && (s.paint[def.id] ?? def.paints[0]) === this.view.paint;
      act.textContent = current ? t('garage.selected') : t('garage.select');
      act.disabled = current;
      act.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (selectVehicle(s, def.id, this.view.paint)) {
          store.commit();
          this.render();
        }
      });
    }
    row.appendChild(act);
    el.appendChild(row);
    void this.liveryIds;
    return el;
  }
}
