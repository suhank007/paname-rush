import { describe, expect, it } from 'vitest';
import { Autopilot } from '../ai/autopilot';
import { Race } from '../race/race';
import { SIM_DT } from '../sim/sim';
import { makeInput, type InputFrame } from '../sim/types';
import { buildTestTrack } from '../track/testTrack';
import { parseTrack } from '../track/schema';
import { Track } from '../track/track';

const track = new Track(parseTrack(buildTestTrack()));

/** A race advanced past the countdown with the player parked next to the first pedestrian. */
function setup(seed = 3): { race: Race; input: InputFrame } {
  const race = new Race(track, { laps: 3, difficulty: 'normal', seed });
  const idle = makeInput();
  for (let i = 0; i < 200; i++) race.step(idle);
  return { race, input: makeInput() };
}

/** Parks the player beside a pedestrian, facing along the track, at rest. */
function parkBeside(race: Race, distance: number): { x: number; z: number } {
  const ped = race.systems.peds.find((p) => p.state === 'walk')!;
  const p = race.player;
  // stand on the road beside the pedestrian: one step toward the centreline from the pavement spot
  const cl = track.centerline;
  const c = cl.at(ped.s, { x: 0, y: 0, z: 0, h: 0, halfL: 0, halfR: 0, curv: 0, slope: 0, s: 0 });
  const side = ped.lat >= 0 ? 1 : -1;
  const lat = side * (Math.abs(ped.lat) - distance);
  p.x = p.px = c.x - Math.cos(c.h) * lat;
  p.z = p.pz = c.z + Math.sin(c.h) * lat;
  p.h = p.ph = c.h;
  p.vx = p.vz = 0;
  p.u = 0;
  return { x: ped.x, z: ped.z };
}

describe('pedestrians', () => {
  it('spawn deterministically just outside the barrier, on both sides', () => {
    const a = new Race(track, { laps: 1, difficulty: 'normal', seed: 9 }).systems.peds;
    const b = new Race(track, { laps: 1, difficulty: 'normal', seed: 9 }).systems.peds;
    expect(a.length).toBeGreaterThan(10);
    expect(a.length).toBeLessThanOrEqual(90);
    expect(a.map((p) => [p.s, p.lat])).toEqual(b.map((p) => [p.s, p.lat]));
    expect(a.some((p) => p.lat > 0)).toBe(true);
    expect(a.some((p) => p.lat < 0)).toBe(true);
    for (const p of a) {
      const c = track.centerline.at(p.s, { x: 0, y: 0, z: 0, h: 0, halfL: 0, halfR: 0, curv: 0, slope: 0, s: 0 });
      expect(Math.abs(p.lat)).toBeGreaterThan((p.lat > 0 ? c.halfR : c.halfL) + 1.2); // outside the barrier
    }
    const c = new Race(track, { laps: 1, difficulty: 'normal', seed: 10 }).systems.peds;
    expect(c.map((p) => p.s)).not.toEqual(a.map((p) => p.s));
  });

  it('can be switched off for a plain race', () => {
    const r = new Race(track, { laps: 1, difficulty: 'normal', seed: 1, combat: false });
    expect(r.systems.peds).toHaveLength(0);
    expect(r.systems.crates).toHaveLength(0);
  });
});

describe('weapons', () => {
  it('a bolt knocks out a pedestrian, who stands up again after a few seconds', () => {
    const { race, input } = setup();
    parkBeside(race, 6);
    const sys = race.systems;
    const ped = sys.peds.find((p) => Math.hypot(p.x - race.player.x, p.z - race.player.z) < 8 && p.state === 'walk');
    expect(ped).toBeDefined();
    // aim straight at it: face the pedestrian
    race.player.h = Math.atan2(ped!.x - race.player.x, ped!.z - race.player.z);
    input.fire = true;
    let ko = false;
    for (let i = 0; i < 60 && !ko; i++) {
      race.step(input);
      ko = sys.drainEvents().some((e) => e.type === 'ko');
    }
    expect(ko).toBe(true);
    expect(sys.kos).toBe(1);
    expect(sys.ammo).toBeLessThan(24);
    input.fire = false;
    for (let i = 0; i < Math.round(5 / SIM_DT); i++) race.step(input);
    expect(ped!.state).toBe('walk');
  });

  it('is limited by ammo and cooldown, and swaps to rockets', () => {
    const { race, input } = setup();
    const sys = race.systems;
    input.fire = true;
    for (let i = 0; i < 30; i++) race.step(input);
    // 0.2 s cooldown: at most ~3 shots in half a second
    expect(24 - sys.ammo).toBeLessThanOrEqual(3);
    expect(24 - sys.ammo).toBeGreaterThanOrEqual(2);
    input.fire = false;
    input.swap = true;
    race.step(input);
    input.swap = false;
    race.step(input);
    expect(sys.weapon).toBe('rocket');
    input.fire = true;
    for (let i = 0; i < 10; i++) race.step(input);
    expect(sys.rockets).toBe(0);
    for (let i = 0; i < 80; i++) race.step(input);
    expect(sys.drainEvents().some((e) => e.type === 'dry')).toBe(true);
  });

  it('a rocket burst knocks out everyone nearby', () => {
    const { race, input } = setup();
    const sys = race.systems;
    parkBeside(race, 5);
    // put two more pedestrians next to the first
    const walkers = sys.peds.filter((p) => Math.hypot(p.x - race.player.x, p.z - race.player.z) < 20);
    const target = walkers[0]!;
    for (const w of walkers.slice(1, 3)) {
      w.s = target.s + 2;
      w.dir = target.dir;
      w.lat = target.lat;
    }
    sys.weapon = 'rocket';
    race.player.h = Math.atan2(target.x - race.player.x, target.z - race.player.z);
    input.fire = true;
    for (let i = 0; i < 100; i++) race.step(input);
    expect(sys.kos).toBeGreaterThanOrEqual(1);
    expect(sys.drainEvents().some((e) => e.type === 'boom')).toBe(true);
  });
});

describe('melee', () => {
  it('a punch knocks out a pedestrian within reach and whiffs on empty air', () => {
    const { race, input } = setup();
    const sys = race.systems;
    parkBeside(race, 2.6);
    input.punch = true;
    race.step(input);
    input.punch = false;
    const events = sys.drainEvents();
    expect(events.some((e) => e.type === 'ko')).toBe(true);
    expect(events.some((e) => e.type === 'punch')).toBe(true);
    // far from anyone: whiff
    const p = race.player;
    const cl = track.centerline;
    const spot = cl.at(cl.length * 0.5, { x: 0, y: 0, z: 0, h: 0, halfL: 0, halfR: 0, curv: 0, slope: 0, s: 0 });
    for (const ped of sys.peds) ped.s = (ped.s + 400) % cl.length;
    p.x = spot.x;
    p.z = spot.z;
    for (let i = 0; i < 40; i++) race.step(input);
    sys.drainEvents();
    input.kick = true;
    race.step(input);
    expect(sys.drainEvents().some((e) => e.type === 'whiff')).toBe(true);
  });

  it('is rate limited: holding the key does not machine-gun', () => {
    const { race, input } = setup();
    parkBeside(race, 2.6);
    input.punch = true;
    for (let i = 0; i < 120; i++) race.step(input);
    const punches = race.systems.drainEvents().filter((e) => e.type === 'punch').length;
    expect(punches).toBe(1); // a held key is one press
  });

  it('a kick spins out a rival car beside the player', () => {
    const { race, input } = setup();
    const rival = race.sim.vehicles.find((v) => v.id !== race.playerIndex)!;
    const p = race.player;
    rival.x = p.x + Math.cos(p.h) * 2.6;
    rival.z = p.z - Math.sin(p.h) * 2.6;
    input.kick = true;
    race.step(input);
    expect(rival.stun).toBeGreaterThan(0.5);
  });
});

describe('heat and police', () => {
  it('knocking out pedestrians raises the heat and calls a police car that chases the player', () => {
    const { race, input } = setup();
    const sys = race.systems;
    expect(sys.stars).toBe(0);
    sys.heat = 50; // two stars
    for (let i = 0; i < 90; i++) race.step(input);
    expect(sys.activePolice.length).toBeGreaterThanOrEqual(1);
    expect(sys.drainEvents().some((e) => e.type === 'policeCall')).toBe(true);
    const cop = sys.activePolice[0]!;
    // the chaser stays on the road and keeps moving
    for (let i = 0; i < 600; i++) {
      const pilot = new Autopilot(track, { skill: 0.9 });
      pilot.drive(race.player, input);
      race.step(input);
    }
    expect(cop.v.u).toBeGreaterThan(5);
    expect(Math.abs(cop.v.lat)).toBeLessThan(15);
  });

  it('three bolts stun a police car, and the heat fades so the police give up', () => {
    const { race, input } = setup();
    const sys = race.systems;
    sys.heat = 20;
    for (let i = 0; i < 90; i++) race.step(input);
    const cop = sys.activePolice[0]!;
    expect(cop).toBeDefined();
    // park the cop in front of the player and shoot it
    const p = race.player;
    cop.v.x = p.x + Math.sin(p.h) * 14;
    cop.v.z = p.z + Math.cos(p.h) * 14;
    cop.v.vx = cop.v.vz = 0;
    input.fire = true;
    sys.ammo = 20;
    let stunned = false;
    for (let i = 0; i < 90 && !stunned; i++) {
      cop.v.x = p.x + Math.sin(p.h) * 14;
      cop.v.z = p.z + Math.cos(p.h) * 14;
      race.step(input);
      stunned = cop.v.stun > 1;
    }
    expect(stunned).toBe(true);
    input.fire = false;
    // let the heat run out: calm for 5 s, then it decays at 3.2/s, then the cops retreat and vanish
    sys.heat = 5;
    const pilot = new Autopilot(track, { skill: 0.8 });
    for (let i = 0; i < 60 * 40 && sys.activePolice.length > 0; i++) {
      pilot.drive(race.player, input);
      race.step(input);
    }
    expect(sys.stars).toBe(0);
    expect(sys.activePolice).toHaveLength(0);
  });

  it('being pinned by a police car for a moment is a cartoon arrest: spin, no nitro, heat drops', () => {
    const { race, input } = setup();
    const sys = race.systems;
    sys.heat = 90; // three stars
    for (let i = 0; i < 100; i++) race.step(input);
    const cop = sys.activePolice[0]!;
    const p = race.player;
    p.nitro = 80;
    let busted = false;
    for (let i = 0; i < 300 && !busted; i++) {
      cop.v.x = p.x + 1.6;
      cop.v.z = p.z - 1.6;
      cop.v.vx = p.vx;
      cop.v.vz = p.vz;
      cop.retreat = 0;
      race.step(input);
      busted = sys.drainEvents().some((e) => e.type === 'busted');
    }
    expect(busted).toBe(true);
    expect(p.nitro).toBe(0);
    expect(sys.heat).toBeLessThan(40);
    expect(sys.bustedFlash).toBeGreaterThan(0);
  });
});

describe('wrong way', () => {
  it('flags the player after driving against the traffic for half a second, and clears when turned round', () => {
    const { race, input } = setup();
    const p = race.player;
    const cl = track.centerline;
    const h = cl.h[p.segIndex]!;
    p.h = h + Math.PI;
    p.vx = Math.sin(p.h) * 12;
    p.vz = Math.cos(p.h) * 12;
    input.throttle = 1;
    let flagged = false;
    for (let i = 0; i < 40 && !flagged; i++) {
      p.vx = Math.sin(p.h) * 12;
      p.vz = Math.cos(p.h) * 12;
      race.step(input);
      flagged = race.systems.wrongWay;
    }
    expect(flagged).toBe(true);
    // facing the right way again, rolling forward
    for (let i = 0; i < 60; i++) {
      const hh = cl.h[p.segIndex]!;
      p.h = hh;
      p.vx = Math.sin(hh) * 12;
      p.vz = Math.cos(hh) * 12;
      race.step(input);
    }
    expect(race.systems.wrongWay).toBe(false);
  });

  it('does not flag a normal lap', () => {
    const race = new Race(track, { laps: 1, difficulty: 'normal', seed: 2 });
    const pilot = new Autopilot(track, { skill: 0.95 });
    const input = makeInput();
    let flagged = false;
    for (let i = 0; i < 60 * 60 && !race.playerFinished; i++) {
      pilot.drive(race.player, input);
      race.step(input);
      flagged ||= race.systems.wrongWay;
    }
    expect(flagged).toBe(false);
  });
});

describe('determinism and the plain race', () => {
  it('the same inputs give the same systems state', () => {
    const run = (): number => {
      const race = new Race(track, { laps: 1, difficulty: 'normal', seed: 4 });
      const pilot = new Autopilot(track, { skill: 0.9 });
      const input = makeInput();
      for (let i = 0; i < 60 * 25; i++) {
        pilot.drive(race.player, input);
        input.fire = i % 40 < 20;
        input.punch = i % 90 === 0;
        race.step(input);
      }
      return race.systems.digest();
    };
    expect(run()).toBe(run());
  });

  it('combat off leaves the Phase 2 race untouched (same finish order)', () => {
    const finish = (combat: boolean): string => {
      const race = new Race(track, { laps: 1, difficulty: 'normal', seed: 6, combat });
      race.finishAll(120);
      return race.standings().map((s) => s.racer.index).join(',');
    };
    expect(finish(true)).toBe(finish(false));
  });
});

describe('garage tuning', () => {
  it('a faster car reaches a higher top speed than stock, and neutral tuning changes nothing', () => {
    const topSpeed = (tune?: { maxSpeed: number; accel: number; grip: number; steer: number }): number => {
      const race = new Race(track, { laps: 3, difficulty: 'normal', seed: 5, combat: false, ...(tune ? { playerTune: tune } : {}) });
      const input = makeInput();
      input.throttle = 1;
      let top = 0;
      for (let i = 0; i < 60 * 14; i++) {
        // hold the car on the road with a simple pursuit so the wall does not cap its speed
        const pilot = new Autopilot(track, { skill: 1, drift: 'off' });
        pilot.drive(race.player, input);
        input.throttle = 1;
        race.step(input);
        top = Math.max(top, race.player.u);
      }
      return top;
    };
    const stock = topSpeed();
    expect(topSpeed({ maxSpeed: 1, accel: 1, grip: 1, steer: 1 })).toBeCloseTo(stock, 6);
    expect(topSpeed({ maxSpeed: 1.07, accel: 1.02, grip: 0.95, steer: 0.97 })).toBeGreaterThan(stock + 0.5);
  });
});
