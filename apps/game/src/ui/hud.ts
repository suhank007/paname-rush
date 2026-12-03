import { DRIFT_TIERS, type VehicleState } from '@paname/shared';
import { getLang, setLang, type Lang } from '../i18n/i18n';

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`HUD element #${id} is missing from index.html`);
  return e as T;
}

export const formatTime = (s: number): string => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
};

export interface StandingRow {
  pos: number;
  name: string;
  gap: string;
  you: boolean;
}

/** DOM HUD. Only writes to the DOM when a value actually changes. */
export class Hud {
  private readonly speed = el('speedText');
  private readonly speedBox = el('speed');
  private readonly nitroBar = el('nitroBar');
  private readonly nitro = this.nitroBar.querySelector('i') as HTMLElement;
  private readonly drift = el('driftBar').querySelector('i') as HTMLElement;
  private readonly lap = el('lapText');
  private readonly time = el('timeText');
  private readonly best = el('bestText');
  private readonly pos = el('posText');
  private readonly posTotal = el('posTotal');
  private readonly standings = el('standings');
  private readonly cam = el('camText');
  private readonly fps = el('fpsText');
  private readonly toastEl = el('toast');
  private readonly countEl = el('countdown');
  private readonly loading = el('loading');
  private last = { speed: -1, nitro: -1, drift: -1, lap: '', time: '', best: '', pos: '', total: '', standings: '', fps: '' };
  private toastTimer = 0;
  private lastPlace = 0;
  statsVisible = false;

  constructor() {
    el('langEn').addEventListener('click', () => setLang('en'));
    el('langFr').addEventListener('click', () => setLang('fr'));
    this.refreshLangButtons();
  }

  refreshLangButtons(): void {
    const l: Lang = getLang();
    el('langEn').classList.toggle('on', l === 'en');
    el('langFr').classList.toggle('on', l === 'fr');
  }

  /** Forces the next update to rewrite text (used after a language change). */
  invalidate(): void {
    this.last = { speed: -1, nitro: -1, drift: -1, lap: '', time: '', best: '', pos: '', total: '', standings: '', fps: '' };
  }

  setSpeed(v: VehicleState): void {
    const kmh = Math.round(Math.max(0, v.u) * 3.6);
    if (kmh !== this.last.speed) {
      this.last.speed = kmh;
      this.speed.textContent = String(kmh);
      this.speedBox.classList.toggle('fast', kmh >= 170); // the big number warms up to yellow at speed
    }
    const n = Math.round(v.nitro);
    if (n !== this.last.nitro) {
      this.last.nitro = n;
      this.nitro.style.width = `${n}%`;
      this.nitroBar.classList.toggle('full', n >= 99); // a full tank pulses
    }
    const d = Math.round(Math.min(100, (v.driftCharge / DRIFT_TIERS[2]) * 100));
    if (d !== this.last.drift) {
      this.last.drift = d;
      this.drift.style.width = `${d}%`;
    }
  }

  setLap(lapText: string, timeText: string, bestText: string): void {
    if (lapText !== this.last.lap) {
      this.last.lap = lapText;
      this.lap.textContent = lapText;
    }
    if (timeText !== this.last.time) {
      this.last.time = timeText;
      this.time.textContent = timeText;
    }
    if (bestText !== this.last.best) {
      this.last.best = bestText;
      this.best.textContent = bestText;
    }
  }

  setPosition(pos: string, total: string): void {
    if (pos !== this.last.pos) {
      this.last.pos = pos;
      this.pos.textContent = pos;
      // gaining a place pops the number up in green, losing one drops it in red ("7th" / "7e": the digits are the place)
      const place = parseInt(pos, 10);
      if (Number.isFinite(place) && this.lastPlace > 0 && place !== this.lastPlace) {
        this.pos.classList.remove('up', 'down');
        void this.pos.offsetWidth; // restart the CSS animation
        this.pos.classList.add(place < this.lastPlace ? 'up' : 'down');
      }
      if (Number.isFinite(place)) this.lastPlace = place;
    }
    if (total !== this.last.total) {
      this.last.total = total;
      this.posTotal.textContent = total;
    }
  }

  setStandings(rows: StandingRow[]): void {
    const key = rows.map((r) => `${r.pos}|${r.name}|${r.gap}|${r.you ? 1 : 0}`).join(';');
    if (key === this.last.standings) return;
    this.last.standings = key;
    this.standings.replaceChildren(
      ...rows.map((r) => {
        const row = document.createElement('div');
        row.className = r.you ? 'row you' : 'row';
        const p = document.createElement('span');
        p.textContent = String(r.pos);
        const n = document.createElement('span');
        n.textContent = r.name;
        const g = document.createElement('span');
        g.className = 'gap';
        g.textContent = r.gap;
        row.append(p, n, g);
        return row;
      }),
    );
  }

  setCamera(name: string): void {
    this.cam.textContent = name;
  }

  setFps(text: string): void {
    if (!this.statsVisible) {
      if (this.last.fps !== '') {
        this.last.fps = '';
        this.fps.textContent = '';
      }
      return;
    }
    if (text !== this.last.fps) {
      this.last.fps = text;
      this.fps.textContent = text;
    }
  }

  toast(text: string, ms = 1400): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  /** Big centre-screen countdown text. `go` colours it yellow. */
  countdown(text: string, go = false): void {
    this.countEl.textContent = text;
    this.countEl.classList.toggle('go', go);
    this.countEl.classList.remove('pop');
    void this.countEl.offsetWidth; // restart the CSS animation
    this.countEl.classList.add('pop');
  }

  setOsmCredit(visible: boolean): void {
    el('osm').classList.toggle('show', visible);
  }

  setTrackLoading(on: boolean): void {
    el('trackload').classList.toggle('show', on);
  }

  hideLoading(): void {
    this.loading.classList.add('done');
  }

  fatal(message: string): void {
    this.loading.classList.add('done');
    el('fatalMsg').textContent = message;
    el('fatal').classList.add('show');
  }
}
