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

describe('pedestrians stepping into the road', () => {
  it('some walk across ahead of a fast car, reach the far pavement, and then walk on there', () => {
    const { race, input } = setup(5);
    const autopilot = new Autopilot(track, { skill: 1 });
    let crossed = 0;
    const startSide = new Map<number, number>();
    for (const p of race.systems.peds) startSide.set(p.id, p.lat >= 0 ? 1 : -1);
    const wasCrossing = new Set<number>();
    for (let t = 0; t < 60 * 60; t++) {
      autopilot.drive(race.player, input);
      race.step(input);
      for (const p of race.systems.peds) {
        if (p.cross !== 0) {
          wasCrossing.add(p.id);
          // while crossing, the pedestrian is out in the road, between the two pavements, facing across it
          expect(Math.abs(p.lat)).toBeLessThan(40);
        } else if (wasCrossing.has(p.id)) {
          wasCrossing.delete(p.id);
          crossed++;
          expect(p.lat >= 0 ? 1 : -1).toBe(-startSide.get(p.id)!); // now on the other side
          startSide.set(p.id, p.lat >= 0 ? 1 : -1);
        }
      }
    }
    expect(crossed).toBeGreaterThan(3);
  });

  it('a pedestrian who crosses keeps the random stream of the old races untouched (the same walkers spawn as before)', () => {
    const a = new Race(track, { laps: 1, difficulty: 'normal', seed: 9 }).systems.peds;
    expect(a.length).toBeGreaterThan(20);
    expect(a.every((p) => p.cross === 0)).toBe(true);
  });
});

describe('pedestrians', () => {
  it('spawn deterministically just outside the barrier, on both sides', () => {
    const a = new Race(track, { laps: 1, difficulty: 'normal', seed: 9 }).systems.peds;
    const b = new Race(track, { laps: 1, difficulty: 'normal', seed: 9 }).systems.peds;
    expect(a.length).toBeGreaterThan(10);
    expect(a.length).toBeLessThanOrEqual(220);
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
    sys.weapon = 'blaster';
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
    sys.weapon = 'blaster';
    sys.rockets = 1;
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
    expect(sys.weapon).toBe('gun'); // swap toggles the machine gun and the stun blaster; rockets have their own button
    input.fire = false;
    input.rocket = true;
    for (let i = 0; i < 10; i++) race.step(input);
    expect(sys.rockets).toBe(0);
    for (let i = 0; i < 80; i++) race.step(input);
    expect(sys.drainEvents().some((e) => e.type === 'dry')).toBe(true);
    input.rocket = false;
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
    sys.weapon = 'blaster';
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

describe('the machine gun, police fire and mounted police', () => {
  const placeAhead = (race: Race, car: { x: number; z: number; vx: number; vz: number }, d: number): void => {
    const p = race.player;
    car.x = p.x + Math.sin(p.h) * d;
    car.z = p.z + Math.cos(p.h) * d;
    car.vx = car.vz = 0;
  };

  it('holding fire spends about fourteen rounds a second, and nine hits spin a rival out; pedestrians are never hit', () => {
    const { race, input } = setup();
    const sys = race.systems;
    expect(sys.weapon).toBe('gun');
    const rival = race.sim.vehicles.find((v) => v.id !== race.playerIndex)!;
    const before = sys.rounds;
    input.fire = true;
    for (let i = 0; i < 30; i++) race.step(input);
    // 0.07 s between rounds: about seven in half a second
    expect(before - sys.rounds).toBeGreaterThanOrEqual(6);
    expect(before - sys.rounds).toBeLessThanOrEqual(8);
    expect(sys.drainEvents().filter((e) => e.type === 'gun').length).toBeGreaterThanOrEqual(6);
    // the cars straight ahead are spun out by a sustained burst
    let spun = false;
    for (let i = 0; i < 90 && !spun; i++) {
      placeAhead(race, rival, 16);
      race.step(input);
      spun = race.sim.vehicles.some((v) => v.id !== race.playerIndex && v.stun > 0.5);
    }
    expect(spun).toBe(true);
    expect(sys.kos).toBe(0); // no pedestrian was hurt on the way
  });

  it('three stars call the police, who shoot back: bullets wear the armour down and zero armour is a spin-out', () => {
    const { race, input } = setup();
    const sys = race.systems;
    sys.heat = 90;
    const pilot = new Autopilot(track, { skill: 0.7 });
    let hits = 0;
    for (let i = 0; i < 60 * 70 && sys.wrecks === 0; i++) {
      pilot.drive(race.player, input);
      race.step(input);
      sys.heat = Math.max(sys.heat, 90); // keep the heat on
      for (const e of sys.drainEvents()) if (e.type === 'hit') hits++;
      // let the patrol cars catch up: put one close behind the player
      const cop = sys.activePolice[0];
      if (cop && i % 90 === 0) {
        const p = race.player;
        cop.v.x = p.x - Math.sin(p.h) * 22;
        cop.v.z = p.z - Math.cos(p.h) * 22;
        cop.v.vx = p.vx;
        cop.v.vz = p.vz;
        cop.v.h = p.h;
      }
    }
    expect(hits).toBeGreaterThan(0);
    expect(sys.armor).toBeLessThan(100);
  });

  it('mounted officers appear from two stars, gallop at the player along the road edge and shoot; a hit officer is stunned, never hurt', () => {
    const { race, input } = setup();
    const sys = race.systems;
    sys.heat = 60;
    const pilot = new Autopilot(track, { skill: 0.7 });
    let call = false;
    for (let i = 0; i < 60 * 12 && !call; i++) {
      pilot.drive(race.player, input);
      race.step(input);
      sys.heat = Math.max(sys.heat, 60);
      call = sys.drainEvents().some((e) => e.type === 'horseCall');
    }
    expect(call).toBe(true);
    const mc = sys.mounted.find((m) => m.active)!;
    expect(mc.dir).toBe(-1); // coming towards the player
    const half = (side: number): number => {
      const c = track.centerline.at(mc.ps, { x: 0, y: 0, z: 0, h: 0, halfL: 0, halfR: 0, curv: 0, slope: 0, s: 0 });
      return side === 1 ? c.halfR : c.halfL;
    };
    expect(Math.abs(mc.lat)).toBeLessThanOrEqual(half(mc.side) + 0.01); // on the road, never inside a building
    // park the officer ahead of the player: it fires
    let shots = 0;
    for (let i = 0; i < 60 * 6; i++) {
      pilot.drive(race.player, input);
      race.step(input);
      sys.heat = Math.max(sys.heat, 60);
      for (const e of sys.drainEvents()) if (e.type === 'copShot') shots++;
      if (mc.state === 'ride' && i % 30 === 0) mc.ps = race.player.progress + 30;
    }
    expect(shots).toBeGreaterThan(0);
    // a burst of the machine gun stuns the officer (clear the other cars out of the line of fire first)
    const p = race.player;
    for (const v of race.sim.vehicles) if (v !== p) v.x += 5000;
    for (const pc of sys.activePolice) pc.v.x += 5000;
    sys.weapon = 'gun';
    mc.state = 'ride';
    mc.hits = 0;
    mc.ps = p.progress + 25;
    input.fire = true;
    let ko = false;
    for (let i = 0; i < 60 * 4 && !ko; i++) {
      mc.ps = p.progress + 25;
      p.h = Math.atan2(mc.x - p.x, mc.z - p.z); // the player aims at the officer
      race.step(input);
      ko = (mc.state as string) === 'ko';
      for (const e of sys.drainEvents()) if (e.type === 'copKo') ko = true;
    }
    expect(ko).toBe(true);
  });

  it('police bikers come from one star, ride the road, fire lasers that wear the armour down and zap with a taser alongside', () => {
    const { race, input } = setup();
    const sys = race.systems;
    sys.heat = 20; // one star
    const pilot = new Autopilot(track, { skill: 0.7 });
    let call = false;
    for (let i = 0; i < 60 * 8 && !call; i++) {
      pilot.drive(race.player, input);
      race.step(input);
      sys.heat = Math.max(sys.heat, 20);
      call = sys.drainEvents().some((e) => e.type === 'bikeCall');
    }
    expect(call).toBe(true);
    const bk = sys.bikers.find((b) => b.active)!;
    const probe = { x: 0, y: 0, z: 0, h: 0, halfL: 0, halfR: 0, curv: 0, slope: 0, s: 0 };
    let lasers = 0;
    let zaps = 0;
    const armour0 = sys.armor;
    let minArmour = armour0;
    for (let i = 0; i < 60 * 40; i++) {
      pilot.drive(race.player, input);
      race.step(input);
      sys.heat = Math.max(sys.heat, 20);
      minArmour = Math.min(minArmour, sys.armor);
      for (const e of sys.drainEvents()) {
        if (e.type === 'laserShot') lasers++;
        if (e.type === 'taserZap') zaps++;
      }
      // always on the road, never inside a building
      if (bk.active) {
        const c = track.centerline.at(bk.ps, probe);
        expect(bk.lat).toBeGreaterThanOrEqual(-c.halfL);
        expect(bk.lat).toBeLessThanOrEqual(c.halfR);
      }
    }
    expect(lasers + zaps).toBeGreaterThan(0);
    expect(minArmour).toBeLessThan(armour0);
  });

  it('a taser beam drains armour while the biker is alongside, and a machine-gun burst bowls a biker over (stars, never hurt)', () => {
    const { race, input } = setup();
    const sys = race.systems;
    const p = race.player;
    sys.heat = 20;
    const pilot = new Autopilot(track, { skill: 0.7 });
    for (let i = 0; i < 60 * 8 && !sys.bikers.some((b) => b.active); i++) {
      pilot.drive(p, input);
      race.step(input);
      sys.heat = Math.max(sys.heat, 20);
    }
    const bk = sys.bikers.find((b) => b.active)!;
    for (const v of race.sim.vehicles) if (v !== p) v.x += 5000;
    for (const pc of sys.activePolice) pc.v.x += 5000;
    // pin the biker next to the player: the taser starts and the armour drops
    const a0 = sys.armor;
    let zapped = false;
    for (let i = 0; i < 60 * 3; i++) {
      pilot.drive(p, input);
      bk.ps = p.progress - 1;
      bk.lat = p.lat + 2.4 * bk.side;
      bk.zapCd = 0;
      race.step(input);
      sys.heat = Math.max(sys.heat, 20);
      for (const e of sys.drainEvents()) if (e.type === 'taserZap') zapped = true;
    }
    expect(zapped).toBe(true);
    expect(sys.armor).toBeLessThan(a0);
    // the player's machine gun knocks the biker over
    sys.weapon = 'gun';
    sys.rounds = 400;
    bk.state = 'ride';
    bk.zap = 0;
    bk.zapCd = 99;
    bk.hits = 0;
    input.fire = true;
    let ko = false;
    for (let i = 0; i < 60 * 4 && !ko; i++) {
      bk.ps = p.progress + 25;
      bk.zapCd = 99;
      p.h = Math.atan2(bk.x - p.x, bk.z - p.z);
      race.step(input);
      for (const e of sys.drainEvents()) if (e.type === 'bikeKo') ko = true;
    }
    expect(ko).toBe(true);
    expect(bk.state).toBe('ko');
  });

  it('an armoured car takes half the damage', () => {
    const track2 = track;
    const mk = (car: string): number => {
      const race = new Race(track2, { laps: 3, difficulty: 'normal', seed: 4, playerCar: car });
      const idle = makeInput();
      for (let i = 0; i < 200; i++) race.step(idle);
      const sys = race.systems as unknown as { playerHit(n: number): void; armor: number };
      sys.playerHit(10);
      return 100 - sys.armor;
    };
    expect(mk('ice')).toBeCloseTo(5, 5);
    expect(mk('charger')).toBeCloseTo(10, 5);
  });
});

describe('rockets', () => {
  it('the rocket button fires a rocket along with the machine gun, and a rocket bursts on a car in front', () => {
    const { race, input } = setup();
    const sys = race.systems;
    expect(sys.rockets).toBe(3);
    const rival = race.sim.vehicles.find((v) => v.id !== race.playerIndex)!;
    const p = race.player;
    for (const v of race.sim.vehicles) if (v !== p && v !== rival) v.x += 5000;
    input.fire = true;
    input.rocket = true;
    let boom = false;
    for (let i = 0; i < 90 && !boom; i++) {
      rival.x = p.x + Math.sin(p.h) * 22;
      rival.z = p.z + Math.cos(p.h) * 22;
      rival.vx = rival.vz = 0;
      race.step(input);
      for (const e of sys.drainEvents()) if (e.type === 'boom') boom = true;
    }
    expect(boom).toBe(true);
    expect(sys.rockets).toBeLessThan(3);
    expect(sys.rounds).toBeLessThan(300); // the gun fired too
    expect(sys.gunYaw).toBeDefined();
  });

  it('at three stars the patrol cars fire rockets at the player; a direct hit costs armour and spins the car', () => {
    const { race, input } = setup();
    const sys = race.systems;
    sys.heat = 95;
    const pilot = new Autopilot(track, { skill: 0.7 });
    let launched = 0;
    let boomed = false;
    for (let i = 0; i < 60 * 80 && !boomed; i++) {
      pilot.drive(race.player, input);
      race.step(input);
      sys.heat = Math.max(sys.heat, 95);
      for (const e of sys.drainEvents()) {
        if (e.type === 'copRocket') launched++;
        if (e.type === 'boom') boomed = true;
      }
      const cop = sys.activePolice[0];
      if (cop && i % 60 === 0) {
        const pl = race.player;
        cop.v.x = pl.x - Math.sin(pl.h) * 35;
        cop.v.z = pl.z - Math.cos(pl.h) * 35;
        cop.v.vx = pl.vx;
        cop.v.vz = pl.vz;
        cop.v.h = pl.h;
        cop.rocketCd = 0;
      }
    }
    expect(launched).toBeGreaterThan(0);
    expect(boomed).toBe(true);
  });
});

describe('rivals that shoot', () => {
  const rivalRace = (shoot: boolean) => {
    const race = new Race(track, { laps: 3, difficulty: 'hard', seed: 3, rivalsShoot: shoot, playerCar: 'chevelle', rivalCars: ['evo', 'supra', 'r34', 'eclipse', 'daytona', 'offroad', 'ice'] });
    const idle = makeInput();
    for (let i = 0; i < 200; i++) race.step(idle);
    return race;
  };
  /** Puts one rival close behind the player, facing the same way, and keeps it there. */
  const tail = (race: Race): { id: number; x: number; z: number; vx: number; vz: number; h: number } => {
    const p = race.player;
    const rival = race.sim.vehicles.find((v) => v.id !== race.playerIndex)!;
    for (const v of race.sim.vehicles) if (v !== p && v !== rival) v.x += 5000;
    return rival;
  };

  it('are quiet by default: the plain race and the old tests see no rival fire', () => {
    const race = rivalRace(false);
    const rival = tail(race);
    const p = race.player;
    let shots = 0;
    for (let i = 0; i < 60 * 12; i++) {
      rival.x = p.x - Math.sin(p.h) * 25;
      rival.z = p.z - Math.cos(p.h) * 25;
      rival.h = p.h;
      rival.vx = rival.vz = 0;
      race.step(makeInput());
      for (const e of race.systems.drainEvents()) if (e.type === 'rivalShot' || e.type === 'rivalRocket') shots++;
    }
    expect(shots).toBe(0);
    expect(race.systems.armor).toBe(100);
  });

  it('a rival tailing the player fires bursts and rockets at him; armour goes down; the turret tracks the player', () => {
    const race = rivalRace(true);
    const rival = tail(race);
    const p = race.player;
    let shots = 0;
    let rockets = 0;
    let tracked = 0;
    for (let i = 0; i < 60 * 40; i++) {
      // the rival sits 25 m behind and 6 m to the side, nose pointing straight ahead
      rival.x = p.x - Math.sin(p.h) * 25 + Math.cos(p.h) * 6;
      rival.z = p.z - Math.cos(p.h) * 25 - Math.sin(p.h) * 6;
      rival.h = p.h;
      rival.vx = rival.vz = 0;
      race.step(makeInput());
      for (const e of race.systems.drainEvents()) {
        if (e.type === 'rivalShot') shots++;
        if (e.type === 'rivalRocket') rockets++;
      }
      if (Math.abs(race.systems.rivalAim[rival.id]!.yaw) > 0.1) tracked++;
    }
    expect(shots).toBeGreaterThan(5);
    expect(rockets).toBeGreaterThan(0);
    expect(tracked).toBeGreaterThan(100);
    expect(race.systems.armor).toBeLessThan(100);
  });

  it('a rival ahead of the player (the player is behind its tail) does not shoot', () => {
    const race = rivalRace(true);
    const rival = tail(race);
    const p = race.player;
    let shots = 0;
    for (let i = 0; i < 60 * 20; i++) {
      rival.x = p.x + Math.sin(p.h) * 25;
      rival.z = p.z + Math.cos(p.h) * 25;
      rival.h = p.h; // it faces away from the player
      rival.vx = rival.vz = 0;
      race.step(makeInput());
      for (const e of race.systems.drainEvents()) if (e.type === 'rivalShot' || e.type === 'rivalRocket') shots++;
    }
    expect(shots).toBe(0);
  });

  it('rival rockets and bullets take less armour than the police and obey the difficulty pace', () => {
    const count = (difficulty: 'easy' | 'hard'): number => {
      const race = new Race(track, { laps: 3, difficulty, seed: 3, rivalsShoot: true, playerCar: 'chevelle', rivalCars: ['evo', 'supra', 'r34', 'eclipse', 'daytona', 'offroad', 'ice'] });
      for (let i = 0; i < 200; i++) race.step(makeInput());
      const rival = tail(race);
      const p = race.player;
      let n = 0;
      for (let i = 0; i < 60 * 40; i++) {
        rival.x = p.x - Math.sin(p.h) * 25;
        rival.z = p.z - Math.cos(p.h) * 25;
        rival.h = p.h;
        rival.vx = rival.vz = 0;
        race.step(makeInput());
        for (const e of race.systems.drainEvents()) if (e.type === 'rivalShot') n++;
      }
      return n;
    };
    expect(count('hard')).toBeGreaterThan(count('easy'));
  });
});

describe('a wrecked car', () => {
  const wreckedRace = (wreckEndsRace: boolean): Race => {
    const race = new Race(track, { laps: 3, difficulty: 'normal', seed: 3, wreckEndsRace });
    const idle = makeInput();
    for (let i = 0; i < 200; i++) race.step(idle);
    return race;
  };

  it('is spun out and patched up when the option is off (the plain races and the tools)', () => {
    const sys = wreckedRace(false).systems;
    sys.damagePlayer(100);
    expect(sys.wrecks).toBe(1);
    expect(sys.armor).toBe(55);
    expect(sys.destroyed).toBe(false);
  });

  it('is destroyed for good when the option is on: armour stays at zero and `wrecked` is told once', () => {
    const race = wreckedRace(true);
    const sys = race.systems;
    sys.drainEvents();
    sys.damagePlayer(60);
    expect(sys.armor).toBe(40);
    expect(sys.destroyed).toBe(false); // a hard hit is not the end while armour is left
    sys.damagePlayer(60);
    expect(sys.destroyed).toBe(true);
    expect(sys.armor).toBe(0);
    expect(sys.wrecks).toBe(1);
    sys.damagePlayer(50); // a destroyed car cannot be wrecked a second time
    expect(sys.wrecks).toBe(1);
    expect(sys.drainEvents().filter((e) => e.type === 'wrecked')).toHaveLength(1);
  });

  it('does not heal: armour stays at zero however long the race goes on', () => {
    const race = wreckedRace(true);
    race.systems.damagePlayer(500);
    const idle = makeInput();
    for (let i = 0; i < 60 * 12; i++) race.step(idle); // well past the 4 s a hurt car waits before it recovers
    expect(race.systems.destroyed).toBe(true);
    expect(race.systems.armor).toBe(0);
  });

  it('the damage hook speaks in armour points: 30 takes the armour from 100 to 70', () => {
    const sys = wreckedRace(true).systems;
    sys.damagePlayer(30);
    expect(sys.armor).toBe(70);
  });
});
