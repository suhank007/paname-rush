/**
 * The CrazyGames SDK, for the build that is hosted there. That build loads the SDK's script before the game
 * (https://sdk.crazygames.com/crazygames-sdk-v3.js, added by tools/ship/crazygames.ts). Every other build has no such script, and then
 * every call here does nothing.
 *
 * Why the game talks to it at all: CrazyGames measures a game's initial download up to its first "gameplay start" event. Without one it
 * falls back to the size of the whole build, and the limit on that is 50 MB (the Paris map alone is 61). So the game says when the
 * player is in a race and when they stop (pause, results, back to the menu).
 */

/** What this game uses of the SDK (https://docs.crazygames.com/sdk/intro/). */
export interface CrazySdk {
  /** 'local' (localhost), 'crazygames', or 'disabled' on any other site, where every call throws. */
  environment?: string;
  init(): Promise<void>;
  game: { gameplayStart(): void; gameplayStop(): void };
}

export interface Platform {
  /** Starts the SDK. Does not wait for the game, and the game does not wait for it. */
  start(): Promise<void>;
  /** The player is in a race. */
  gameplayStart(): void;
  /** The player is no longer in a race. */
  gameplayStop(): void;
}

export function createPlatform(find: () => CrazySdk | undefined): Platform {
  /** The SDK is initialised and allows calls. */
  let usable = false;
  /** The player is in a race now. */
  let wanted = false;
  /** What CrazyGames was last told. */
  let told = false;

  const sync = (): void => {
    if (!usable || wanted === told) return;
    told = wanted;
    try {
      const game = find()?.game;
      if (wanted) game?.gameplayStart();
      else game?.gameplayStop();
    } catch (err) {
      console.warn('[crazygames]', err instanceof Error ? err.message : err);
    }
  };

  return {
    async start() {
      const sdk = find();
      if (!sdk) return;
      try {
        await sdk.init();
        // on any other site the SDK is switched off and its calls throw: leave it alone
        if (sdk.environment === 'disabled') return;
        usable = true;
      } catch (err) {
        console.warn('[crazygames] could not start:', err instanceof Error ? err.message : err);
        return;
      }
      // a race that began while the SDK was still starting is told now
      sync();
    },
    gameplayStart() {
      wanted = true;
      sync();
    },
    gameplayStop() {
      wanted = false;
      sync();
    },
  };
}

/** The game's own: bound to the SDK on the page, if the page has one. */
export const platform: Platform = createPlatform(() => (globalThis as { CrazyGames?: { SDK?: CrazySdk } }).CrazyGames?.SDK);
