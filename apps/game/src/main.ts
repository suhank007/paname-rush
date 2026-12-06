import { readConfig } from './core/config';
import { Game } from './game';
import { detectLang, setLang } from './i18n/i18n';
import { platform } from './platform/crazygames';
import { Hud } from './ui/hud';
import { Splash } from './ui/splash';

const cfg = readConfig();
// language first, so every piece of static text is rendered in the right language from the start
setLang(detectLang(cfg.lang), false);
const hud = new Hud();

async function boot(): Promise<void> {
  // the CrazyGames SDK, only where the page has loaded it (see platform/crazygames.ts); it starts beside the game, not before it
  void platform.start();
  const game = new Game(cfg, hud);
  // the studio ident plays while the game loads behind it; the menu shows when both are done
  const ident = new Splash(game.studioAudio, cfg.splash).run();
  await game.init();
  game.start();
  game.announceReady();
  await ident;
}

boot().catch((err: unknown) => {
  console.error(err);
  document.getElementById('splash')?.classList.add('off'); // the error screen must not hide behind the logo
  hud.fatal(err instanceof Error ? err.message : String(err));
});
