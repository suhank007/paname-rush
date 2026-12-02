/* Developer utility: headless races on a baked district. Run: npx tsx tools/diag-district.ts <district id> [laps] */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Autopilot, Race, Track, makeInput, makeSample, parseTrack, type Difficulty } from '@paname/shared';

const id = process.argv[2] ?? '08-etoile-george-v';
const laps = Number(process.argv[3] ?? 2);
const track = new Track(parseTrack(JSON.parse(readFileSync(resolve('data/derived', id, 'track.json'), 'utf8'))));
console.log(`${id}: ${track.length.toFixed(0)} m`);

for (const difficulty of ['easy', 'normal', 'hard'] as Difficulty[]) {
  const race = new Race(track, { laps, difficulty, seed: 5 });
  const ap = new Autopilot(track, { skill: 0.95, drift: 'tight' });
  const input = makeInput();
  const tmp = makeSample();
  let impacts = 0;
  let worst = -Infinity;
  let guard = 60 * 60 * 6;
  while (guard-- > 0 && !race.playerFinished) {
    ap.drive(race.player, input);
    race.step(input);
    for (const e of race.drainEvents()) if (e.type === 'impact') impacts++;
    for (const v of race.sim.vehicles) {
      track.centerline.at(v.s, tmp);
      worst = Math.max(worst, Math.abs(v.lat) - Math.max(tmp.halfL, tmp.halfR));
    }
  }
  const playerAt = race.time;
  race.finishAll(150);
  const st = race.standings();
  const finished = st.filter((s) => s.finished).length;
  const times = st.map((s) => race.finishTime(s.racer.index)).filter((t): t is number => t !== null);
  const best = Math.min(...race.racers.map((r) => r.bestLap ?? Infinity));
  console.log(
    `${difficulty.padEnd(6)} player ${race.playerFinished ? playerAt.toFixed(1) + 's' : 'DNF'} pos ${race.position(race.playerIndex)}/8 | finished ${finished}/8 | winner ${Math.min(...times).toFixed(1)}s last ${Math.max(...times).toFixed(1)}s | best lap ${best.toFixed(1)}s | impacts ${impacts} | max beyond edge ${worst.toFixed(2)} m`,
  );
}
