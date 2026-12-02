import { makeSample, type SystemEvent, type Systems, type Track, type VehicleState } from '@paname/shared';
import { shoutText } from '../i18n/shouts';
import { getLang, t } from '../i18n/i18n';

export type Project = (x: number, y: number, z: number) => { x: number; y: number; visible: boolean };

interface Bubble {
  el: HTMLElement;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
}

const CSS = `
#combat { position: fixed; inset: 0; pointer-events: none; z-index: 3; font-family: inherit; }
#combat .hidden { display: none; }
#cWeapon { position: absolute; right: 18px; bottom: 96px; text-align: right; padding: 8px 12px; border-radius: 12px; background: rgba(20,28,34,.55); backdrop-filter: blur(4px); font-weight: 800; letter-spacing: .06em; min-width: 150px; }
#cWeapon small { display: block; font-size: 11px; opacity: .65; letter-spacing: .08em; }
#cWeapon b { font-size: 24px; color: #7fe8ff; }
#cWeapon.rocket b { color: #ffb347; }
#cWeapon.dry b { color: #ff6b6b; }
#cWanted { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); text-align: center; font-weight: 900; letter-spacing: .12em; text-shadow: 0 2px 6px rgba(0,0,0,.6); }
#cWanted .stars { font-size: 28px; letter-spacing: .15em; }
#cWanted .stars i { font-style: normal; color: rgba(255,255,255,.28); }
#cWanted .stars i.on { color: #ffd84a; text-shadow: 0 0 10px rgba(255,200,40,.8); }
#cWanted small { display: block; font-size: 12px; opacity: .85; }
#cWanted.flash .stars i.on { animation: pnBlink .5s steps(2) infinite; }
@keyframes pnBlink { 50% { color: #ff4040; } }
#cKos { position: absolute; top: 74px; left: 50%; transform: translateX(-50%); font-weight: 900; font-size: 15px; letter-spacing: .12em; text-shadow: 0 2px 6px rgba(0,0,0,.6); }
#cBanner { position: absolute; left: 50%; top: 24%; transform: translateX(-50%); font-size: clamp(34px, 6vw, 64px); font-weight: 900; letter-spacing: .12em; color: #ff3b3b; text-shadow: 0 3px 0 #5b0d0d, 0 0 24px rgba(255,60,60,.6); white-space: nowrap; }
#cBanner.busted { color: #4aa3ff; text-shadow: 0 3px 0 #0b2a5b, 0 0 24px rgba(60,140,255,.7); }
#cBanner.blink { animation: pnBlink2 .45s steps(2) infinite; }
@keyframes pnBlink2 { 50% { opacity: .35; } }
#cMini { position: absolute; left: 14px; top: 196px; width: 150px; height: 150px; border-radius: 14px; background: rgba(20,28,34,.5); backdrop-filter: blur(4px); }
.cBubble { position: absolute; transform: translate(-50%, -100%); max-width: 240px; padding: 6px 10px; border-radius: 14px; background: #fffdf6; color: #1b2128; font-weight: 800; font-size: 15px; line-height: 1.15; text-align: center; box-shadow: 0 4px 14px rgba(0,0,0,.35); }
.cBubble::after { content: ''; position: absolute; left: 50%; bottom: -7px; transform: translateX(-50%); border: 7px solid transparent; border-top-color: #fffdf6; border-bottom: 0; }
.cBubble small { display: block; font-weight: 600; font-size: 11px; opacity: .6; margin-top: 2px; }
.cBubble.police { background: #e8f0ff; }
.cBubble.police::after { border-top-color: #e8f0ff; }
.cPow { position: absolute; transform: translate(-50%, -50%) rotate(-8deg); font-weight: 900; font-size: 34px; color: #ffe14a; -webkit-text-stroke: 2px #b3210f; text-shadow: 0 3px 0 #7a1409; letter-spacing: .04em; }
body.touch #cMini { top: 176px; width: 96px; height: 96px; }
body.touch #cWeapon { right: 14px; top: 70px; bottom: auto; min-width: 0; padding: 5px 9px; }
body.touch #cWeapon b { font-size: 18px; }
@media (max-width: 720px) { #cMini { top: 150px; width: 110px; height: 110px; } #cWeapon { bottom: 130px; } }
`;

/** Weapon, wanted level, KO count, wrong-way / busted banner, speech bubbles and the minimap. Self-contained DOM. */
export class CombatHud {
  private readonly root: HTMLElement;
  private readonly weapon: HTMLElement;
  private readonly wanted: HTMLElement;
  private readonly kos: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly mini: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bubbles: Bubble[] = [];
  private route: Array<[number, number]> = [];
  private bounds = { minX: 0, minZ: 0, scale: 1, ox: 0, oz: 0 };
  private frame = 0;
  private enabled = true;
  private last = { weapon: '', wanted: '', kos: '', banner: '' };
  private readonly tmp = makeSample();

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'combat';
    this.root.innerHTML = `<div id="cWeapon"></div><div id="cWanted" class="hidden"></div><div id="cKos" class="hidden"></div><div id="cBanner" class="hidden"></div><canvas id="cMini" width="300" height="300"></canvas>`;
    document.body.appendChild(this.root);
    this.weapon = this.root.querySelector('#cWeapon') as HTMLElement;
    this.wanted = this.root.querySelector('#cWanted') as HTMLElement;
    this.kos = this.root.querySelector('#cKos') as HTMLElement;
    this.banner = this.root.querySelector('#cBanner') as HTMLElement;
    this.mini = this.root.querySelector('#cMini') as HTMLCanvasElement;
    const ctx = this.mini.getContext('2d');
    if (!ctx) throw new Error('2D canvas is not available');
    this.ctx = ctx;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.root.style.display = on ? '' : 'none';
    if (!on) this.clearBubbles();
  }

  /** Re-renders language-dependent text on the next update. */
  invalidate(): void {
    this.last = { weapon: '', wanted: '', kos: '', banner: '' };
  }

  /** Builds the minimap outline of a track (north up). */
  setTrack(track: Track): void {
    const cl = track.centerline;
    const pts: Array<[number, number]> = [];
    for (let s = 0; s < cl.length; s += 7) {
      cl.at(s, this.tmp);
      pts.push([this.tmp.x, this.tmp.z]);
    }
    this.route = pts;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of pts) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const size = this.mini.width - 36;
    const scale = size / Math.max(maxX - minX, maxZ - minZ, 1);
    this.bounds = { minX, minZ, scale, ox: 18 + (size - (maxX - minX) * scale) / 2, oz: 18 + (size - (maxZ - minZ) * scale) / 2 };
  }

  private clearBubbles(): void {
    for (const b of this.bubbles) b.el.remove();
    this.bubbles.length = 0;
  }

  // ---------------------------------------------------------------------------------------------- events

  /** Turns systems events into callouts, toasts and bubbles. `toast` shows a message in the main HUD. */
  handleEvents(events: SystemEvent[], strong: boolean, toast: (text: string, ms?: number) => void): void {
    if (!this.enabled) return;
    for (const e of events) {
      switch (e.type) {
        case 'ko':
          this.pow(e.x, e.z, ['POW!', 'BAM!', 'KO!', 'WHAM!'][e.a % 4]!);
          break;
        case 'bonk':
          this.pow(e.x, e.z, 'BONK!');
          break;
        case 'boom':
          this.pow(e.x, e.z, 'BOOM!');
          break;
        case 'policeCall':
          toast(t('toast.policeCall'), 2200);
          break;
        case 'policeEscaped':
          toast(t('toast.policeEscaped'), 2000);
          break;
        case 'crate':
          toast(t('toast.crate'), 1200);
          break;
        case 'dry':
          toast(t('toast.dry'), 900);
          break;
        case 'shout':
          if (e.cat) this.shout(e.x, e.z, shoutText(e.cat, e.line ?? 0, strong), e.cat === 'police' || e.cat === 'busted');
          break;
        default:
          break;
      }
    }
  }

  private pow(x: number, z: number, text: string): void {
    const el = document.createElement('div');
    el.className = 'cPow';
    el.textContent = text;
    this.root.appendChild(el);
    this.bubbles.push({ el, x, y: 1.9, z, age: 0, life: 0.7 });
  }

  private shout(x: number, z: number, text: { fr: string; en: string }, police: boolean): void {
    if (this.bubbles.filter((b) => b.el.classList.contains('cBubble')).length >= 3) return;
    const el = document.createElement('div');
    el.className = police ? 'cBubble police' : 'cBubble';
    el.textContent = text.fr;
    if (getLang() === 'en') {
      const small = document.createElement('small');
      small.textContent = text.en;
      el.appendChild(small);
    }
    this.root.appendChild(el);
    this.bubbles.push({ el, x, y: 2.5, z, age: 0, life: 2.6 });
  }

  // ------------------------------------------------------------------------------------------------ frame

  update(
    sys: Systems,
    player: VehicleState,
    racers: readonly VehicleState[],
    project: Project,
    playerY: number,
    dt: number,
    timeS: number,
  ): void {
    if (!this.enabled) return;
    // weapon box
    const rocket = sys.weapon === 'rocket';
    const count = rocket ? sys.rockets : sys.ammo;
    const wKey = `${sys.weapon}:${count}:${getLang()}`;
    if (wKey !== this.last.weapon) {
      this.last.weapon = wKey;
      this.weapon.className = (rocket ? 'rocket ' : '') + (count <= 0 ? 'dry' : '');
      this.weapon.innerHTML = `<small>${t(rocket ? 'hud.rocket' : 'hud.blaster')} · F</small><b>${count}</b>`;
    }
    // wanted level
    const stars = sys.stars;
    const police = sys.activePolice.length;
    const wantedKey = `${stars}:${police}:${getLang()}`;
    if (wantedKey !== this.last.wanted) {
      this.last.wanted = wantedKey;
      this.wanted.classList.toggle('hidden', stars === 0);
      this.wanted.classList.toggle('flash', police > 0);
      this.wanted.innerHTML = `<div class="stars">${[1, 2, 3].map((n) => `<i class="${n <= stars ? 'on' : ''}">★</i>`).join('')}</div><small>${t('hud.wanted')}</small>`;
    }
    const kosKey = `${sys.kos}:${getLang()}`;
    if (kosKey !== this.last.kos) {
      this.last.kos = kosKey;
      this.kos.classList.toggle('hidden', sys.kos === 0);
      this.kos.textContent = `${t('hud.ko')} ×${sys.kos}`;
    }
    // banner: busted beats wrong way
    const bannerKey = sys.bustedFlash > 0 ? 'busted' : sys.wrongWay ? 'wrong' : '';
    if (bannerKey + getLang() !== this.last.banner) {
      this.last.banner = bannerKey + getLang();
      this.banner.classList.toggle('hidden', bannerKey === '');
      this.banner.classList.toggle('busted', bannerKey === 'busted');
      this.banner.classList.toggle('blink', bannerKey === 'wrong');
      this.banner.textContent = bannerKey === 'busted' ? t('hud.busted') : t('hud.wrongWay');
    }

    // bubbles follow their world position
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i]!;
      b.age += dt;
      if (b.age >= b.life) {
        b.el.remove();
        this.bubbles.splice(i, 1);
        continue;
      }
      const p = project(b.x, playerY + b.y + b.age * 0.6, b.z);
      b.el.style.display = p.visible ? '' : 'none';
      b.el.style.left = `${p.x}px`;
      b.el.style.top = `${p.y}px`;
      const k = b.age / b.life;
      b.el.style.opacity = String(k > 0.8 ? (1 - k) / 0.2 : 1);
    }

    if (++this.frame % 3 === 0) this.drawMap(sys, player, racers, timeS);
  }

  private drawMap(sys: Systems, player: VehicleState, racers: readonly VehicleState[], timeS: number): void {
    const { ctx } = this;
    const w = this.mini.width;
    ctx.clearRect(0, 0, w, w);
    const { minX, minZ, scale, ox, oz } = this.bounds;
    const px = (x: number): number => ox + (x - minX) * scale;
    const pz = (z: number): number => oz + (z - minZ) * scale;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.lineWidth = 11;
    ctx.beginPath();
    this.route.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), pz(z)) : ctx.moveTo(px(x), pz(z))));
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(236,226,200,.92)';
    ctx.lineWidth = 6;
    ctx.stroke();
    // start / finish
    const s0 = this.route[0];
    if (s0) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(px(s0[0]) - 6, pz(s0[1]) - 2, 12, 4);
    }
    // ammo crates
    ctx.fillStyle = '#ffc928';
    for (const c of sys.crates) if (c.cooldown <= 0) ctx.fillRect(px(c.x) - 3, pz(c.z) - 3, 6, 6);
    // rivals
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    for (const v of racers) {
      if (v === player) continue;
      ctx.beginPath();
      ctx.arc(px(v.x), pz(v.z), 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // police (flashing)
    const blink = Math.floor(timeS * 6) % 2 === 0;
    for (const pc of sys.police) {
      if (!pc.active) continue;
      ctx.fillStyle = blink ? '#ff3b3b' : '#3b7bff';
      ctx.beginPath();
      ctx.arc(px(pc.v.x), pz(pc.v.z), 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // the player: a yellow arrow pointing where the car points
    ctx.save();
    ctx.translate(px(player.x), pz(player.z));
    ctx.rotate(Math.PI - player.h);
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#1b2128';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
