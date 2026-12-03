import { describe, expect, it } from 'vitest';
import { LoadGate } from './loadGate';

describe('the wait for the map around the car', () => {
  it('lets the sim run whenever the map is there', () => {
    const g = new LoadGate(5);
    for (let i = 0; i < 10; i++) expect(g.open(true, 0.016)).toBe(true);
  });

  it('holds the sim while the map is missing, then lets it run once the wait is used up', () => {
    const g = new LoadGate(5);
    let t = 0;
    while (t < 4.9) {
      expect(g.open(false, 0.1)).toBe(false);
      t += 0.1;
    }
    expect(g.open(false, 0.2)).toBe(true); // 5.1 s: a chunk that never came must not freeze the race
    expect(g.open(false, 0.016)).toBe(true); // and it stays open while the map is still missing
  });

  it('starts the count again once the map has arrived', () => {
    const g = new LoadGate(5);
    expect(g.open(false, 4)).toBe(false);
    expect(g.open(true, 0.016)).toBe(true);
    expect(g.open(false, 4)).toBe(false); // a fresh 5 s for the next gap in the map
    expect(g.open(false, 1.5)).toBe(true);
  });

  it('starts the count again after a reset (a new race, a pause)', () => {
    const g = new LoadGate(5);
    expect(g.open(false, 6)).toBe(true);
    g.reset();
    expect(g.open(false, 1)).toBe(false);
  });
});
