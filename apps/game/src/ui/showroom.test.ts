import { VEHICLES } from '@paname/shared';
import { describe, expect, it } from 'vitest';
import { STRINGS } from '../i18n/i18n';
import { tierKey } from './showroom';

describe('showroom price tiers', () => {
  it('puts a free car in STARTER and the dearest in ELITE', () => {
    expect(tierKey(0)).toBe('home.tier.starter');
    expect(tierKey(350)).toBe('home.tier.street');
    expect(tierKey(500)).toBe('home.tier.street');
    expect(tierKey(900)).toBe('home.tier.pro');
    expect(tierKey(1100)).toBe('home.tier.pro');
    expect(tierKey(1500)).toBe('home.tier.elite');
  });
  it('gives every car a tier that exists in both languages, and the tiers rise with the price', () => {
    const order = ['home.tier.starter', 'home.tier.street', 'home.tier.pro', 'home.tier.elite'];
    let last = -1;
    for (const v of [...VEHICLES].sort((a, b) => a.cost - b.cost)) {
      const key = tierKey(v.cost);
      expect(STRINGS.en[key]).toBeTruthy();
      expect(STRINGS.fr[key]).toBeTruthy();
      const rank = order.indexOf(key);
      expect(rank).toBeGreaterThanOrEqual(last);
      last = rank;
    }
  });
});
