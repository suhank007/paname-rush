/* Developer utility: compares driving styles on the test circuit. Run: npx tsx tools/diag-drift.ts */
import { Autopilot, SIM_DT, Sim, Track, buildTestTrack, makeInput, makeSample, parseTrack } from '@paname/shared';

type Style = 'planned' | 'flat-out' | 'drifter';

function lap(style: Style): void {
  const track = new Track(parseTrack(buildTestTrack()));
  const sim = new Sim(track);
  const v = sim.addVehicle(0);
  const ap = new Autopilot(track, {});
  const input = makeInput();
  const tmp = makeSample();
  const cl = track.centerline;
  let maxSlip = 0;
  let boosts = 0;
  let hits = 0;
  let overshoot = -Infinity;
  let lapTime = -1;
  let driftTicks = 0;
  let wantDrift = false;
  for (let t = 0; t < 60 * 120; t++) {
    ap.drive(v, input);
    if (style !== 'planned') {
      input.throttle = 1;
      input.brake = 0;
    }
    if (style === 'drifter') {
      cl.at(v.s + 14, tmp);
      const k = Math.abs(tmp.curv);
      if (!wantDrift && k > 0.035 && v.u > 14) wantDrift = true;
      else if (wantDrift && (k < 0.012 || v.u < 9)) wantDrift = false;
      input.drift = wantDrift;
    }
    sim.step([input]);
    if (v.drifting) driftTicks++;
    cl.at(v.s, tmp);
    overshoot = Math.max(overshoot, Math.abs(v.lat) - (v.lat > 0 ? tmp.halfR : tmp.halfL));
    maxSlip = Math.max(maxSlip, Math.abs(v.slip));
    for (const e of sim.drainEvents()) {
      if (e.type === 'driftBoost') boosts++;
      if (e.type === 'impact') hits++;
    }
    if (sim.lapsCompleted(v) >= 1) {
      lapTime = t * SIM_DT;
      break;
    }
  }
  console.log(
    `${style.padEnd(9)} lap ${lapTime < 0 ? 'DNF' : lapTime.toFixed(1) + 's'} | maxSlip ${((maxSlip * 180) / Math.PI).toFixed(0)}deg | boosts ${boosts} | drifting ${(driftTicks / 60).toFixed(1)}s | impacts ${hits} | edge overshoot ${overshoot.toFixed(2)}m`,
  );
}

(['planned', 'flat-out', 'drifter'] as Style[]).forEach(lap);
