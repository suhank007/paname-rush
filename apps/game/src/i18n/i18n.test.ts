import { describe, expect, it } from 'vitest';
import { ordinal, STRINGS, type StringKey } from './i18n';

const keys = Object.keys(STRINGS.en) as StringKey[];
const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

/** Strings that are legitimately identical in both languages (brand, units, loanwords). */
const SAME_IN_BOTH = new Set<StringKey>(['loading.text', 'setup.title', 'hud.kmh', 'hud.nitro', 'hud.drift', 'diff.normal', 'help.nitro', 'help.pause', 'help.stats', 'toast.nitro', 'finish.pos', 'hud.ko', 'setup.action', 'profile.points', 'garage.open', 'daily.reward', 'garage.title', 'quality.auto', 'touch.auto', 'vehicle.montmartre_mini', 'vehicle.paname_rocket', 'vehicle.metro_muscle', 'vehicle.seine_streak', 'credits.version']);

describe('translations', () => {
  it('every English string has a non-empty French string', () => {
    for (const k of keys) expect(STRINGS.fr[k], k).toBeTruthy();
    expect(Object.keys(STRINGS.fr).sort()).toEqual([...keys].sort());
  });

  it('placeholders match between languages', () => {
    for (const k of keys) expect(placeholders(STRINGS.fr[k]), k).toEqual(placeholders(STRINGS.en[k]));
  });

  it('French is actually translated (not copied English) except for brand names and loanwords', () => {
    for (const k of keys) {
      if (SAME_IN_BOTH.has(k)) continue;
      expect(STRINGS.fr[k], `"${k}" looks untranslated`).not.toBe(STRINGS.en[k]);
    }
  });

  it('French uses a no-break space before ! (typography)', () => {
    for (const k of keys) {
      const fr = STRINGS.fr[k];
      if (fr.includes('!')) expect(fr, k).toMatch(/\u00A0!/);
    }
  });

  it('ordinals read correctly in both languages', () => {
    expect([1, 2, 3, 4, 8, 11, 12, 13, 21, 22].map((n) => ordinal(n, 'en'))).toEqual(['1st', '2nd', '3rd', '4th', '8th', '11th', '12th', '13th', '21st', '22nd']);
    expect([1, 2, 3, 8].map((n) => ordinal(n, 'fr'))).toEqual(['1er', '2e', '3e', '8e']);
  });
});
