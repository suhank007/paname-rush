import type { AudioEngine } from '../audio/engine';

/**
 * The Bivonix Studios ident that opens the game: the logo comes up out of the dark, a light sweeps across it, the studio name spreads
 * in under it, and a boom and a voice say the name. Browsers only allow sound after a key press or a tap, so when the page may not make
 * sound yet the logo waits with a quiet "press any key" and starts on that first press (which also unlocks the game's audio). It runs while
 * the game loads behind it, and the menu appears when both are done. When `brand/cover.jpg` exists the ident then dissolves into the game's cover
 * picture (a slow push-in) before the menu; without the file the splash ends right after the ident, as before.
 */

/** From the start of the animation to the start of the fade-out, milliseconds. */
const HOLD_MS = 3500;
const FADE_MS = 700;
/** How long the cover picture stays after the studio ident, milliseconds. */
const COVER_MS = 3600;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class Splash {
  private readonly el = document.getElementById('splash');

  constructor(
    private readonly audio: AudioEngine,
    private readonly enabled: boolean,
  ) {
    // a link that goes straight into a drive, and the automated tests, never see it
    if (!enabled) this.el?.classList.add('off');
  }

  /** Plays the ident. Resolves once it has faded away. */
  async run(): Promise<void> {
    const el = this.el;
    if (!el || !this.enabled) return;
    this.audio.unlock();
    const cover = this.loadCover();
    const voice = this.audio.loadVoice(new URL('audio/bivonix-voice.mp3', document.baseURI).href);
    if (!this.audio.running) {
      el.classList.add('gate');
      await this.firstPress();
      // a phone can leave the audio context pending for good (a silent switch, an "interrupted" state): never wait on it for long
      await Promise.race([this.audio.resumed(), sleep(1500)]);
    }
    el.classList.add('go');
    this.audio.playIdent(await Promise.race([voice, sleep(2500).then(() => null)]));
    await sleep(HOLD_MS);
    const showCover = await cover;
    if (showCover) {
      el.classList.add('cover');
      await sleep(COVER_MS);
    }
    el.classList.add('out');
    await sleep(showCover ? 0 : FADE_MS);
    el.classList.add('off');
  }

  /** Preloads the cover picture into the splash; resolves true when it is there and decoded (a missing file or a slow link means no cover). */
  private loadCover(): Promise<boolean> {
    const img = this.el?.querySelector<HTMLImageElement>('#spCover img');
    if (!img) return Promise.resolve(false);
    return new Promise((resolve) => {
      const done = (ok: boolean): void => {
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), 6000);
      const href = new URL('brand/cover.jpg', document.baseURI).href;
      img.onload = () => {
        // the same picture, blurred, fills the bars when a tall screen shows it whole (index.html)
        img.parentElement?.style.setProperty('--cover', `url("${href}")`);
        done(img.naturalWidth > 0);
      };
      img.onerror = () => done(false);
      img.src = href;
    });
  }

  /**
   * Waits for the first key, click or tap, and keeps it from reaching the game (an Enter here must not press DRIVE behind the logo).
   * iPhone Safari only lets sound start from a finished tap (touchend, click) or a key press, never from touchstart or pointerdown, and
   * the audio must be unlocked inside that very handler: so those are the events used, and the unlock happens synchronously in them.
   */
  private firstPress(): Promise<void> {
    return new Promise((resolve) => {
      const events = ['keydown', 'pointerup', 'touchend', 'click'] as const;
      const onPress = (e: Event): void => {
        e.stopImmediatePropagation();
        for (const n of events) window.removeEventListener(n, onPress, true);
        this.audio.unlock();
        resolve();
      };
      for (const n of events) window.addEventListener(n, onPress, true);
    });
  }

  /** For tests: whether the splash is still on screen. */
  get visible(): boolean {
    return !!this.el && !this.el.classList.contains('off');
  }
}
