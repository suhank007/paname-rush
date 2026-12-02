import { speedLinesLevel } from './motionMath';

/**
 * Motion graphics over the 3D view: speed lines that streak in from the edges as the car gets fast, a cyan vignette while the nitro burns,
 * an animated title card when a drive starts, and a lower-third banner that slides in when the car passes a landmark. Plain DOM and one 2D
 * canvas; nothing here touches the simulation. Everything stands down for people who ask for reduced motion.
 */

const LINES = 46;

export const prefersReducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Deterministic per-line randomness, so the streaks do not flicker between frames. */
const rand = (i: number, k: number): number => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class MotionFx {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d');
  private readonly vignette = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly banner = document.createElement('div');
  private readonly speedEl = document.getElementById('speed');
  private level = 0;
  private drawn = false;
  private boost = 0;
  private time = 0;
  private titleUntil = 0;
  private bannerUntil = 0;
  private pending: { kicker: string; name: string } | null = null;
  private bannerText: string | null = null;

  constructor() {
    this.canvas.id = 'speedFx';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.vignette.id = 'boostVignette';
    this.vignette.setAttribute('aria-hidden', 'true');
    this.title.id = 'titleCard';
    this.title.setAttribute('aria-hidden', 'true');
    this.banner.id = 'landmarkBanner';
    this.banner.setAttribute('role', 'status');
    document.body.append(this.canvas, this.vignette, this.title, this.banner);
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize(): void {
    // the lines are soft and fast: a quarter-resolution canvas is plenty and costs nothing on a phone
    this.canvas.width = Math.max(2, Math.round(window.innerWidth / 3));
    this.canvas.height = Math.max(2, Math.round(window.innerHeight / 3));
    this.drawn = true; // clear on the next frame
  }

  /** Called every frame while a drive or race is on. `speed` in m/s. */
  update(dt: number, speed: number, boosting: boolean, now: number): void {
    this.time += dt;
    if (prefersReducedMotion()) {
      this.level = 0;
      this.boost = 0;
    } else {
      const target = speedLinesLevel(speed, boosting);
      this.level += (target - this.level) * (1 - Math.exp(-6 * dt));
      this.boost += ((boosting ? 1 : 0) - this.boost) * (1 - Math.exp(-9 * dt));
    }
    this.vignette.style.opacity = this.boost > 0.01 ? String(this.boost.toFixed(3)) : '0';
    this.speedEl?.classList.toggle('boost', boosting && !prefersReducedMotion());
    this.draw();
    if (this.titleUntil && now > this.titleUntil) {
      this.titleUntil = 0;
      this.title.classList.remove('show');
    }
    if (this.bannerUntil && now > this.bannerUntil) {
      this.bannerUntil = 0;
      this.bannerText = null;
      this.banner.classList.remove('show');
    }
    // a banner waits for the title card to finish, then plays
    if (this.pending && !this.titleUntil && !this.bannerUntil) {
      const p = this.pending;
      this.pending = null;
      this.showBanner(p.kicker, p.name, now);
    }
  }

  /** Stops all effects (paused, menus). */
  idle(): void {
    this.level = 0;
    this.boost = 0;
    this.vignette.style.opacity = '0';
    this.speedEl?.classList.remove('boost');
    this.draw();
  }

  private draw(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (this.level < 0.02) {
      if (this.drawn) {
        ctx.clearRect(0, 0, w, h);
        this.drawn = false;
      }
      return;
    }
    ctx.clearRect(0, 0, w, h);
    this.drawn = true;
    const cx = w / 2;
    const cy = h * 0.52;
    const reach = Math.hypot(cx, cy);
    const boosting = this.boost > 0.3;
    const lvl = this.level;
    const count = Math.round(LINES * (0.35 + 0.65 * lvl));
    ctx.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const ang = rand(i, 1) * Math.PI * 2;
      // each streak travels outward from near the middle to past the edge, on its own clock
      const speedK = 0.7 + rand(i, 2) * 1.1;
      const phase = (this.time * speedK * (0.7 + lvl) + rand(i, 3)) % 1;
      const r0 = reach * (0.32 + 0.78 * phase * phase);
      const len = reach * (0.05 + 0.2 * lvl) * (0.5 + rand(i, 4));
      const r1 = r0 + len;
      const a = Math.sin(phase * Math.PI) * (0.1 + 0.5 * lvl);
      ctx.strokeStyle = boosting ? `rgba(170, 238, 255, ${a.toFixed(3)})` : `rgba(255, 255, 255, ${(a * 0.8).toFixed(3)})`;
      ctx.lineWidth = 0.6 + rand(i, 5) * 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0 * 0.82);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1 * 0.82);
      ctx.stroke();
    }
  }

  /** The big title: each letter rises out of a blur in turn, a rule draws across, the line under it fades in, then it all lifts away. */
  titleCard(name: string, sub: string, now: number, seconds = 2.6): void {
    this.title.replaceChildren();
    const letters = document.createElement('div');
    letters.className = 'tc-name';
    [...name].forEach((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch === ' ' ? ' ' : ch;
      s.style.setProperty('--i', String(i));
      letters.append(s);
    });
    const rule = document.createElement('div');
    rule.className = 'tc-rule';
    const subEl = document.createElement('div');
    subEl.className = 'tc-sub';
    subEl.textContent = sub;
    this.title.append(letters, rule, subEl);
    this.title.classList.remove('show');
    void this.title.offsetWidth; // restart the animation
    this.title.classList.add('show');
    this.titleUntil = now + seconds * 1000;
  }

  /** A lower-third that wipes in from the left and out again; queued behind the title card if one is playing. */
  announce(kicker: string, name: string, now: number): void {
    if (this.titleUntil || this.bannerUntil) {
      this.pending = { kicker, name };
      return;
    }
    this.showBanner(kicker, name, now);
  }

  private showBanner(kicker: string, name: string, now: number): void {
    this.banner.replaceChildren();
    const k = document.createElement('small');
    k.textContent = kicker;
    const n = document.createElement('b');
    n.textContent = name;
    this.banner.append(k, n);
    this.banner.classList.remove('show');
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
    this.bannerText = name;
    this.bannerUntil = now + 3400;
  }

  /** A read-out for tests. */
  state(): { level: number; boost: number; title: boolean; banner: string | null } {
    return { level: this.level, boost: this.boost, title: this.titleUntil > 0, banner: this.bannerText };
  }
}
