import { describe, expect, it, vi } from 'vitest';
import { createPlatform, type CrazySdk } from './crazygames';

/** A fake SDK that records what the game told it. `init` finishes when `finishInit` is called. */
function fakeSdk(environment = 'crazygames'): { sdk: CrazySdk; log: string[]; finishInit: () => void; failInit: (e: Error) => void } {
  const log: string[] = [];
  let finishInit = (): void => undefined;
  let failInit = (_e: Error): void => undefined;
  const sdk: CrazySdk = {
    environment,
    init: () =>
      new Promise<void>((resolve, reject) => {
        finishInit = resolve;
        failInit = reject;
      }),
    game: { gameplayStart: () => log.push('start'), gameplayStop: () => log.push('stop') },
  };
  return { sdk, log, finishInit: () => finishInit(), failInit: (e) => failInit(e) };
}

describe('the CrazyGames SDK hooks', () => {
  it('do nothing, and never throw, when the page has no SDK', async () => {
    const p = createPlatform(() => undefined);
    await p.start();
    expect(() => {
      p.gameplayStart();
      p.gameplayStop();
    }).not.toThrow();
  });

  it('tell CrazyGames when the player starts and stops playing, once each', async () => {
    const f = fakeSdk();
    const p = createPlatform(() => f.sdk);
    const started = p.start();
    f.finishInit();
    await started;
    p.gameplayStart();
    p.gameplayStart(); // a second start while already playing is not a new event
    p.gameplayStop();
    p.gameplayStop();
    p.gameplayStart(); // resuming after a pause is
    expect(f.log).toEqual(['start', 'stop', 'start']);
  });

  it('hold a race that began while the SDK was still starting, and tell it as soon as it is ready', async () => {
    const f = fakeSdk();
    const p = createPlatform(() => f.sdk);
    const started = p.start();
    p.gameplayStart();
    expect(f.log).toEqual([]); // not initialised yet: a call now would fail
    f.finishInit();
    await started;
    expect(f.log).toEqual(['start']);
  });

  it('say nothing about a race that has already ended by the time the SDK is ready', async () => {
    const f = fakeSdk();
    const p = createPlatform(() => f.sdk);
    const started = p.start();
    p.gameplayStart();
    p.gameplayStop();
    f.finishInit();
    await started;
    expect(f.log).toEqual([]);
  });

  it('leave the SDK alone on a site where it is switched off, because every call there throws', async () => {
    const f = fakeSdk('disabled');
    const p = createPlatform(() => f.sdk);
    const started = p.start();
    f.finishInit();
    await started;
    p.gameplayStart();
    p.gameplayStop();
    expect(f.log).toEqual([]);
  });

  it('keep the game running when the SDK fails to start, and never call it afterwards', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = fakeSdk();
    const p = createPlatform(() => f.sdk);
    const started = p.start();
    f.failInit(new Error('no network'));
    await expect(started).resolves.toBeUndefined();
    p.gameplayStart();
    expect(f.log).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('swallow an error thrown by the SDK, so a race never stops over it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = fakeSdk();
    f.sdk.game.gameplayStart = () => {
      throw new Error('boom');
    };
    const p = createPlatform(() => f.sdk);
    const started = p.start();
    f.finishInit();
    await started;
    expect(() => p.gameplayStart()).not.toThrow();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
