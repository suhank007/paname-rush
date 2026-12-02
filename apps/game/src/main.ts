import { readConfig } from './core/config';
import { Game } from './game';
import { detectLang, setLang } from './i18n/i18n';
import { Hud } from './ui/hud';

const cfg = readConfig();
// language first, so every piece of static text is rendered in the right language from the start
setLang(detectLang(cfg.lang), false);
const hud = new Hud();

async function boot(): Promise<void> {
  const game = new Game(cfg, hud);
  await game.init();
  game.start();
  game.announceReady();
}

boot().catch((err: unknown) => {
  console.error(err);
  hud.fatal(err instanceof Error ? err.message : String(err));
});
