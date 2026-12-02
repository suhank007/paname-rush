/* Developer utility: headless 3-lap races at each difficulty. Run: npx tsx tools/diag-race.ts */
import { Autopilot, Race, SIM_DT, Track, buildTestTrack, makeInput, parseTrack, type Difficulty } from '@paname/shared';

const track = new Track(parseTrack(buildTestTrack()));

function run(difficulty: Difficulty, seed: number, playerSkill: number): void {
  const race = new Race(track, { laps: 3, difficulty, seed });
  const ap = new Autopilot(track, { skill: playerSkill, drift: 'tight' });
  const input = makeInput();
  let impacts = 0;
  let maxTicks = 60 * 240;
  while (maxTicks-- > 0 && !race.playerFinished) {
    ap.drive(race.player, input);
    race.step(input);
    for (const e of race.drainEvents()) if (e.type === 'impact') impacts++;
  }
  const playerAt = race.time;
  race.finishAll(120);
  const st = race.standings();
  const rows = st.map((s) => {
    const t = race.finishTime(s.racer.index);
    return `${s.position}.${s.racer.isPlayer ? 'YOU' : s.racer.name.slice(0, 4)}:${t === null ? 'DNF' : t.toFixed(1)}`;
  });
  const best = Math.min(...race.racers.map((r) => r.bestLap ?? Infinity));
  console.log(`${difficulty.padEnd(6)} seed ${seed} player(${playerSkill}) finished at ${playerAt.toFixed(1)}s, position ${race.position(race.playerIndex)}/8, impacts ${impacts}, best lap ${best.toFixed(1)}s`);
  console.log('        ' + rows.join('  '));
}

for (const d of ['easy', 'normal', 'hard'] as Difficulty[]) run(d, 1, 0.95);
run('normal', 2, 0.95);
run('hard', 2, 1.0);
console.log(`(sim step ${SIM_DT.toFixed(4)} s)`);
