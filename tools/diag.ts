/* Developer utility: prints track and driving statistics for the test circuit. Run: npx tsx tools/diag.ts */
import { Autopilot, SIM_DT, Sim, Track, buildTestTrack, makeInput, makeSample, parseTrack } from '@paname/shared';

const track = new Track(parseTrack(buildTestTrack()));
const cl = track.centerline;
let minR = Infinity;
let minRAt = 0;
let maxR = 0;
for (let i = 0; i < cl.count; i++) {
  const k = Math.abs(cl.curv[i]!);
  if (k > 1e-6 && 1 / k < minR) {
    minR = 1 / k;
    minRAt = i * cl.step;
  }
  maxR = Math.max(maxR, Math.abs(cl.curv[i]!));
}
// minimum separation between non-adjacent parts of the track
let minSep = Infinity;
for (let i = 0; i < cl.count; i += 5) {
  for (let j = i + 1; j < cl.count; j += 5) {
    const ds = Math.min(Math.abs(j - i), cl.count - Math.abs(j - i)) * cl.step;
    if (ds < 120) continue;
    minSep = Math.min(minSep, Math.hypot(cl.x[i]! - cl.x[j]!, cl.z[i]! - cl.z[j]!));
  }
}
console.log(`length ${cl.length.toFixed(1)} m, samples ${cl.count}, min radius ${minR.toFixed(1)} m at s=${minRAt.toFixed(0)}, min separation ${minSep.toFixed(1)} m`);

const sim = new Sim(track);
const v = sim.addVehicle(0);
const ap = new Autopilot(track);
const input = makeInput();
let maxLat = 0;
let maxSpeed = 0;
let lapTime = 0;
const tmp = makeSample();
for (let t = 0; t < 60 * 200; t++) {
  ap.drive(v, input);
  sim.step([input]);
  cl.at(v.s, tmp);
  maxLat = Math.max(maxLat, Math.abs(v.lat) - (v.lat > 0 ? tmp.halfR : tmp.halfL));
  maxSpeed = Math.max(maxSpeed, v.u);
  if (sim.lapsCompleted(v) >= 1) {
    lapTime = t * SIM_DT;
    break;
  }
}
console.log(`autopilot lap: ${lapTime.toFixed(1)} s, max speed ${(maxSpeed * 3.6).toFixed(0)} km/h, max overshoot beyond edge ${maxLat.toFixed(2)} m`);
