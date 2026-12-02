import type { AudioEngine } from '../audio/engine';

/**
 * The Bivonix Studios ident that opens the game: the logo comes up out of the dark, a light sweeps across it, the studio name spreads
 * in under it, and a boom and a voice say the name. Browsers only allow sound after a key press or a tap, so when the page may not make
 * sound yet the logo waits with a quiet "press any key" and starts on that first press (which also unlocks the game's audio). It runs while
 * the game loads behind it, and the menu appears when both are done.
 */

/** From the start of the animation to the start of the fade-out, milliseconds. */
const HOLD_MS = 3500;
const FADE_MS = 700;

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
    const voice = this.audio.loadVoice(new URL('audio/bivonix-voice.mp3', document.baseURI).href);
    if (!this.audio.running) {
      el.classList.add('gate');
      await this.firstPress();
      await this.audio.resumed();
    }
    el.classList.add('go');
    this.audio.playIdent(await voice);
    await sleep(HOLD_MS);
    el.classList.add('out');
    await sleep(FADE_MS);
    el.classList.add('off');
  }

  /** Waits for the first key, click or tap, and keeps it from reaching the game (an Enter here must not press DRIVE behind the logo). */
  private firstPress(): Promise<void> {
    return new Promise((resolve) => {
      const events = ['keydown', 'pointerdown', 'touchstart'] as const;
      const onPress = (e: Event): void => {
        e.stopImmediatePropagation();
        for (const n of events) window.removeEventListener(n, onPress, true);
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
