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
#combat { position: fixed; inset: 0; pointer-events: none; z-index: 3; font-family: var(--f-ui); font-synthesis: none; }
#combat .hidden { display: none; }
#cWeapon, #cRocket { position: absolute; right: max(16px, env(safe-area-inset-right)); text-align: right; min-width: 176px; padding: 5px 14px 4px 28px; background: rgba(16,22,27,.86); border-right: 6px solid var(--acc, #7fe8ff); clip-path: polygon(16px 0, 100% 0, 100% 100%, 0 100%); }
#cWeapon { bottom: 78px; --acc: #7fe8ff; }
#cRocket { bottom: 148px; --acc: #ffb347; }
#cWeapon small, #cRocket small { display: block; font: 800 12px/1.15 var(--f-ui); letter-spacing: .1em; color: rgba(255,255,255,.74); }
#cWeapon b, #cRocket b { display: block; font: 700 40px/.92 var(--f-display); letter-spacing: .03em; color: var(--acc); }
#cRocket b { font-size: 32px; }
#cWeapon.rocket { --acc: #ffb347; }
#cWeapon.gun { --acc: #ffe27a; }
#cWeapon.dry, #cRocket.dry { --acc: #ff6b6b; }
#cArmor { position: absolute; right: max(20px, env(safe-area-inset-right)); bottom: 28px; width: 176px; font: 700 17px/1 var(--f-display); letter-spacing: .14em; color: #fff; text-shadow: 0 1px 0 rgba(0,0,0,.7), 1px 0 0 rgba(0,0,0,.7), -1px 0 0 rgba(0,0,0,.7); }
#cArmor i { display: block; margin-top: 4px; height: 16px; border: 3px solid #10161b; border-radius: 4px; background: rgba(16,22,27,.82); box-shadow: 0 0 0 2px rgba(255,255,255,.88), 0 5px 0 rgba(0,0,0,.4); position: relative; overflow: hidden; transform: skewX(-18deg); }
#cArmor i::after { content: ''; position: absolute; inset: 0 auto 0 0; width: var(--a, 100%); background: linear-gradient(180deg, #b9f4ff, #7fe8ff 45%, #3aa9c8); transition: width .12s; }
#cArmor.low i::after { background: linear-gradient(180deg, #ffb1a8, #ff6b6b 45%, #c2342e); }
#cArmor.low { animation: pnBlink2 .5s steps(2) infinite; }
body.hurt::after { content: ''; position: fixed; inset: 0; pointer-events: none; z-index: 4; box-shadow: inset 0 0 90px 22px rgba(255, 60, 40, .55); }
#cWanted { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); text-align: center; font: 700 22px/1 var(--f-display); letter-spacing: .22em; color: #fff; text-shadow: 0 2px 0 #10161b, 1px 0 0 #10161b, -1px 0 0 #10161b; }
#cWanted .stars { font-family: system-ui, 'Segoe UI Symbol', sans-serif; font-size: 42px; letter-spacing: .06em; line-height: 1; }
#cWanted .stars i { font-style: normal; color: rgba(255,255,255,.2); -webkit-text-stroke: 3px #10161b; paint-order: stroke fill; }
#cWanted .stars i.on { color: #ffd84a; text-shadow: 0 4px 0 #7a4d00, 0 0 16px rgba(255,200,40,.85); }
#cWanted small { display: block; font-size: 22px; opacity: .95; }
#cWanted.flash .stars i.on { animation: pnBlink .5s steps(2) infinite; }
@keyframes pnBlink { 50% { color: #ff4040; } }
#cKos { position: absolute; top: 96px; left: 50%; transform: translateX(-50%) skewX(-10deg); font: 700 28px/1 var(--f-display); letter-spacing: .14em; color: #fff; -webkit-text-stroke: 5px #10161b; paint-order: stroke fill; text-shadow: 0 3px 0 #10161b; }
#cBanner { position: absolute; left: 50%; top: 24%; transform: translateX(-50%) skewX(-8deg); font: 400 clamp(52px, 9vw, 108px)/1 var(--f-comic); letter-spacing: .06em; color: #ff4b3e; -webkit-text-stroke: 4px #10161b; paint-order: stroke fill; text-shadow: 0 6px 0 #10161b, 0 0 30px rgba(255,60,60,.6); white-space: nowrap; }
#cBanner.busted { color: #5aaeff; text-shadow: 0 6px 0 #10161b, 0 0 30px rgba(60,140,255,.75); }
#cBanner.blink { animation: pnBlink2 .45s steps(2) infinite; }
@keyframes pnBlink2 { 50% { opacity: .35; } }
#cMini { position: absolute; left: max(16px, env(safe-area-inset-left)); top: var(--mini-top); width: var(--mini-size); height: var(--mini-size); border-radius: 18px; background: rgba(16,22,27,.84); border: 3px solid rgba(255,255,255,.9); box-shadow: 0 0 0 3px #10161b, 0 7px 0 rgba(0,0,0,.38); }
.cBubble { position: absolute; transform: translate(-50%, -100%); width: max-content; max-width: 240px; padding: 6px 12px; border-radius: 14px; background: #fffdf6; color: #1b2128; font: 800 16px/1.12 var(--f-ui); text-align: center; box-shadow: 0 0 0 3px #10161b, 0 6px 0 3px #10161b; }
.cBubble::after { content: ''; position: absolute; left: 50%; bottom: -8px; transform: translateX(-50%); border: 8px solid transparent; border-top-color: #fffdf6; border-bottom: 0; }
.cBubble small { display: block; font-weight: 800; font-size: 11px; opacity: .6; margin-top: 2px; }
.cBubble.police { background: #e8f0ff; }
.cBubble.police::after { border-top-color: #e8f0ff; }
.cPow { position: absolute; transform: translate(-50%, -50%) rotate(-8deg); font: 400 44px/1 var(--f-comic); color: #ffe14a; -webkit-text-stroke: 3px #b3210f; paint-order: stroke fill; text-shadow: 0 4px 0 #7a1409; letter-spacing: .05em; }
body.touch #cWeapon { right: 14px; top: 92px; bottom: auto; min-width: 0; padding: 3px 12px 2px 22px; }
body.touch #cWeapon b { font-size: 28px; }
body.touch #cArmor { right: 18px; top: 148px; bottom: auto; width: 120px; font-size: 14px; }
body.touch #cArmor i { height: 12px; margin-top: 2px; }
body.touch #cRocket { right: 14px; top: 190px; bottom: auto; min-width: 0; padding: 3px 12px 2px 22px; }
body.touch #cRocket b { font-size: 24px; }
body.touch #cWanted { top: 56px; }
body.touch #cWanted .stars { font-size: 30px; }
body.touch #cWanted small { font-size: 17px; }
body.touch #cKos { top: 126px; }
/* a phone held sideways: the right-hand column is taken by the buttons, so the weapon, armour and rocket plates sit in the top-right corner, left of the camera and language buttons */
@media (orientation: landscape) {
  body.touch #cWeapon { right: 152px; top: 12px; }
  body.touch #cArmor { right: 158px; top: 62px; }
  body.touch #cRocket { right: 152px; top: 92px; }
}
@media (max-width: 720px) { #cWeapon { bottom: 120px; } #cRocket { bottom: 186px; } }
@media (max-width: 720px), (max-height: 560px) { #cKos { top: 78px; font-size: 22px; } }
`;

/** Weapon, wanted level, KO count, wrong-way / busted banner, speech bubbles and the minimap. Self-contained DOM. */
export class CombatHud {
  private readonly root: HTMLElement;
  private readonly weapon: HTMLElement;
  private readonly armor: HTMLElement;
  private readonly rocketBox: HTMLElement;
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
  private last = { weapon: '', rocket: '', armor: '', wanted: '', kos: '', banner: '' };
  private readonly tmp = makeSample();

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'combat';
    this.root.innerHTML = `<div id="cWeapon"></div><div id="cRocket"></div><div id="cArmor"></div><div id="cWanted" class="hidden"></div><div id="cKos" class="hidden"></div><div id="cBanner" class="hidden"></div><canvas id="cMini" width="360" height="360"></canvas>`;
    document.body.appendChild(this.root);
    this.weapon = this.root.querySelector('#cWeapon') as HTMLElement;
    this.armor = this.root.querySelector('#cArmor') as HTMLElement;
    this.rocketBox = this.root.querySelector('#cRocket') as HTMLElement;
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
    this.last = { weapon: '', rocket: '', armor: '', wanted: '', kos: '', banner: '' };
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
    const size = this.mini.width - 56; // room for the thick outline and the player arrow at the edge
    const scale = size / Math.max(maxX - minX, maxZ - minZ, 1);
    this.bounds = { minX, minZ, scale, ox: 28 + (size - (maxX - minX) * scale) / 2, oz: 28 + (size - (maxZ - minZ) * scale) / 2 };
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

  /** A speech bubble over a spot in the world, for scenery that reacts to the player (no combat needed). */
  say(x: number, z: number, text: { fr: string; en: string }, police: boolean): void {
    this.shout(x, z, text, police);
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
    const gun = sys.weapon === 'gun';
    const count = rocket ? sys.rockets : gun ? sys.rounds : sys.ammo;
    const rKey = `${sys.rockets}:${getLang()}`;
    if (rKey !== this.last.rocket) {
      this.last.rocket = rKey;
      this.rocketBox.className = sys.rockets <= 0 ? 'dry' : '';
      this.rocketBox.innerHTML = `<small>${t('hud.rocket')} · E</small><b>${sys.rockets}</b>`;
    }
    const wKey = `${sys.weapon}:${count}:${getLang()}`;
    if (wKey !== this.last.weapon) {
      this.last.weapon = wKey;
      this.weapon.className = (rocket ? 'rocket ' : gun ? 'gun ' : '') + (count <= 0 ? 'dry' : '');
      this.weapon.innerHTML = `<small>${t(rocket ? 'hud.rocket' : gun ? 'hud.gun' : 'hud.blaster')} · F</small><b>${count}</b>`;
    }
    const armor = Math.round(sys.armor);
    const aKey = `${armor}:${getLang()}`;
    if (aKey !== this.last.armor) {
      this.last.armor = aKey;
      this.armor.className = armor < 35 ? 'low' : '';
      this.armor.style.setProperty('--a', `${armor}%`);
      this.armor.innerHTML = `${t('hud.armor')}<i></i>`;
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
      // a bubble near the edge of the screen slides in so it is never squeezed against it
      const half = b.el.classList.contains('cBubble') ? (b.el.offsetWidth || 160) / 2 + 8 : 0;
      b.el.style.left = `${half > 0 ? Math.min(Math.max(p.x, half), window.innerWidth - half) : p.x}px`;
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
    // the route: a dark outline under a light road line, thick enough to read at a glance (the canvas is drawn at about half size)
    ctx.strokeStyle = 'rgba(0,0,0,.7)';
    ctx.lineWidth = 21;
    ctx.beginPath();
    this.route.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), pz(z)) : ctx.moveTo(px(x), pz(z))));
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = 'rgb(240,232,210)';
    ctx.lineWidth = 12;
    ctx.stroke();
    // start / finish: a chequered bar across the road
    const s0 = this.route[0];
    if (s0) {
      const x0 = px(s0[0]);
      const z0 = pz(s0[1]);
      ctx.fillStyle = '#10161b';
      ctx.fillRect(x0 - 13, z0 - 5, 26, 10);
      ctx.fillStyle = '#fff';
      for (let k = 0; k < 6; k++) ctx.fillRect(x0 - 12 + k * 4, z0 - 4 + (k % 2) * 4, 4, 4);
    }
    // ammo crates
    ctx.fillStyle = '#ffc928';
    for (const c of sys.crates) if (c.cooldown <= 0) ctx.fillRect(px(c.x) - 5, pz(c.z) - 5, 10, 10);
    // rivals: white dots with a dark ring, so they show on the road line and on the panel
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#10161b';
    ctx.fillStyle = '#ffffff';
    for (const v of racers) {
      if (v === player) continue;
      ctx.beginPath();
      ctx.arc(px(v.x), pz(v.z), 6.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
    }
    // police (flashing)
    const blink = Math.floor(timeS * 6) % 2 === 0;
    for (const pc of sys.police) {
      if (!pc.active) continue;
      ctx.fillStyle = blink ? '#ff3b3b' : '#3b7bff';
      ctx.beginPath();
      ctx.arc(px(pc.v.x), pz(pc.v.z), 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
    }
    // the police bikers: smaller, diamond-shaped, flashing the other way round
    for (const bk of sys.bikers) {
      if (!bk.active) continue;
      ctx.fillStyle = bk.state === 'ko' ? '#9aa6b2' : blink ? '#3b7bff' : '#ff3b3b';
      const bx = px(bk.x);
      const bz = pz(bk.z);
      ctx.beginPath();
      ctx.moveTo(bx, bz - 8);
      ctx.lineTo(bx + 6.5, bz);
      ctx.lineTo(bx, bz + 8);
      ctx.lineTo(bx - 6.5, bz);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
    // the player: a big yellow arrow pointing where the car points, in a soft halo
    ctx.save();
    ctx.translate(px(player.x), pz(player.z));
    ctx.fillStyle = 'rgba(255,210,63,.32)';
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(Math.PI - player.h);
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = '#10161b';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(13, 15);
    ctx.lineTo(0, 8);
    ctx.lineTo(-13, 15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
