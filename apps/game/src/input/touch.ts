import type { InputFrame } from '@paname/shared';
import { bindingOf, type HeldInput } from './bindings';

const CSS = `
#touch { position: fixed; inset: 0; z-index: 4; display: none; pointer-events: none; touch-action: none; -webkit-user-select: none; user-select: none; }
#touch.show { display: block; }
#touch .tb { position: absolute; pointer-events: auto; touch-action: none; border-radius: 50%; border: 3px solid rgba(255,255,255,.85); background: rgba(16,22,27,.58); box-shadow: 0 5px 0 rgba(0,0,0,.4); color: #fff; font: 700 20px/1 var(--f-display); letter-spacing: .1em; display: grid; place-items: center; }
#touch .tb.down { background: rgba(242,194,48,.92); color: #10161b; border-color: #fff; translate: 0 3px; box-shadow: 0 2px 0 rgba(0,0,0,.4); }
#touch .steer { width: 22vmin; height: 22vmin; max-width: 128px; max-height: 128px; bottom: calc(12px + env(safe-area-inset-bottom)); font-size: 28px; }
#touch .gas { width: 24vmin; height: 24vmin; max-width: 140px; max-height: 140px; right: calc(14px + env(safe-area-inset-right)); bottom: calc(14px + env(safe-area-inset-bottom)); }
#touch .brake { width: 17vmin; height: 17vmin; max-width: 96px; max-height: 96px; right: calc(166px + env(safe-area-inset-right)); bottom: calc(14px + env(safe-area-inset-bottom)); }
#touch .small { width: 14vmin; height: 14vmin; max-width: 72px; max-height: 72px; }
#touch .pause { top: calc(10px + env(safe-area-inset-top)); left: 50%; transform: translateX(-50%); width: 44px; height: 44px; border-radius: 12px; }
`;

interface Spec {
  key: HeldInput;
  cls: string;
  style?: string;
}

const LAYOUT: Spec[] = [
  { key: 'left', cls: 'steer', style: 'left: calc(14px + env(safe-area-inset-left));' },
  { key: 'right', cls: 'steer', style: 'left: calc(26vmin + 20px + env(safe-area-inset-left));' },
  { key: 'gas', cls: 'gas' },
  { key: 'brake', cls: 'brake' },
  { key: 'nitro', cls: 'small', style: 'right: calc(14px + env(safe-area-inset-right)); bottom: calc(30vmin + 18px);' },
  { key: 'drift', cls: 'small', style: 'right: calc(92px + env(safe-area-inset-right)); bottom: calc(30vmin + 18px);' },
  { key: 'fire', cls: 'small', style: 'right: calc(14px + env(safe-area-inset-right)); bottom: calc(46vmin + 22px);' },
  { key: 'punch', cls: 'small', style: 'right: calc(92px + env(safe-area-inset-right)); bottom: calc(46vmin + 22px);' },
  { key: 'kick', cls: 'small', style: 'right: calc(170px + env(safe-area-inset-right)); bottom: calc(46vmin + 22px);' },
  { key: 'rocket', cls: 'small', style: 'right: calc(92px + env(safe-area-inset-right)); bottom: calc(62vmin + 26px);' },
  { key: 'swap', cls: 'small', style: 'right: calc(170px + env(safe-area-inset-right)); bottom: calc(30vmin + 18px);' },
];

/**
 * On-screen controls for phones and tablets: steer left/right, gas, brake, nitro, drift and the combat buttons, plus a
 * pause button. Multi-touch (steer and gas at once); each button tracks its own pointer. Shown automatically on a touch
 * device, or when the settings say so; hidden once a gamepad is used.
 */
export class TouchControls {
  private readonly root: HTMLElement;
  private readonly down = new Set<string>();
  private pauseHandler: () => void = () => undefined;
  private shown = false;

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'touch';
    for (const spec of LAYOUT) {
      const b = document.createElement('div');
      b.className = `tb ${spec.cls}`;
      b.dataset['key'] = spec.key;
      b.textContent = bindingOf(spec.key).touch ?? spec.key; // the label is the one the controls guide shows
      if (spec.style) b.style.cssText = spec.style;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        this.down.add(spec.key);
        b.classList.add('down');
      });
      const up = (e: PointerEvent): void => {
        e.preventDefault();
        this.down.delete(spec.key);
        b.classList.remove('down');
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', () => {
        this.down.delete(spec.key);
        b.classList.remove('down');
      });
      this.root.appendChild(b);
    }
    const pause = document.createElement('div');
    pause.className = 'tb pause';
    pause.textContent = bindingOf('pause').touch ?? 'II';
    pause.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.pauseHandler();
    });
    this.root.appendChild(pause);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    document.body.appendChild(this.root);
  }

  onPause(h: () => void): void {
    this.pauseHandler = h;
  }

  /** `mode` from the settings; `touchDevice` is the browser's own report. */
  setVisible(on: boolean): void {
    this.shown = on;
    this.root.classList.toggle('show', on);
    document.body.classList.toggle('touch', on);
    if (!on) {
      this.down.clear();
      this.root.querySelectorAll('.down').forEach((n) => n.classList.remove('down'));
    }
  }

  get visible(): boolean {
    return this.shown;
  }

  /** Merges held buttons into `out` (only when something is held, so the keyboard keeps working). */
  sample(out: InputFrame): boolean {
    const d = this.down;
    if (d.size === 0) return false;
    out.steer = (d.has('right') ? 1 : 0) - (d.has('left') ? 1 : 0) || out.steer;
    if (d.has('gas')) out.throttle = 1;
    if (d.has('brake')) out.brake = 1;
    if (d.has('nitro')) out.nitro = true;
    if (d.has('drift')) out.drift = true;
    if (d.has('fire')) out.fire = true;
    if (d.has('punch')) out.punch = true;
    if (d.has('kick')) out.kick = true;
    if (d.has('swap')) out.swap = true;
    if (d.has('rocket')) out.rocket = true;
    return true;
  }
}
