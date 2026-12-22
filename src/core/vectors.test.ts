// Checks the TypeScript code against tests/vectors/recording.json. Kotlin is checked against the same file (VectorTest.kt).
// After an intended change of the rules: UPDATE_VECTORS=1 npx vitest run src/core/vectors.test.ts
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { demoTrack, GpsSimulator } from '../sim/demos';
import { FixFilter } from './filter';
import { destination } from './geo';
import type { Point, RawFix } from './model';
import { FlightPhase } from './phase';
import { computeStats } from './stats';

const FILE = 'tests/vectors/recording.json';
const T0 = Date.UTC(2026, 0, 31, 23, 59, 0);
const base = (s: number, lat: number, lon: number, more: Partial<RawFix> = {}): RawFix => ({ t: T0 + s * 1000, mono: 5000 + s * 1000, lat, lon, altRaw: 1000, altMsl: 960, speed: 200, heading: 90, hAcc: 5, vAcc: 8, sats: 12, pressure: null, ...more });
const east = (from: number, to: number, start = { lat: 20, lon: 70 }) => Array.from({ length: (to - from) / 2 + 1 }, (_, i) => {
  const s = from + i * 2;
  const p = destination(start, 90, 200 * s);
  return base(s, p.lat, p.lon);
});

function scenarios(): Record<string, RawFix[]> {
  const demo = new GpsSimulator(demoTrack('del-ixl'), { t: T0, mono: 1000 });
  const flight: RawFix[] = [];
  for (let s = 0; s < demo.track.seconds; s += 10) {
    const f = demo.fix(s);
    if (f) flight.push(f);
  }
  return {
    jump: [...east(0, 8), base(9, 25, 70), ...east(10, 20)],
    moved: [...east(0, 10), ...east(12, 40, { lat: 25, lon: 70 })],
    accuracy: [base(0, 20, 70), base(2, 20, 70.003, { hAcc: 900 }), base(4, 20, 70.007, { hAcc: 120 })],
    invalid: [base(0, 0, 0), base(2, 91, 5), base(3, 20, 70), base(3, 20, 70), base(1, 20, 70)],
    noSpeed: east(0, 20).map((r) => ({ ...r, speed: null, heading: null, altMsl: null })),
    standing: [base(0, 20, 70), ...Array.from({ length: 60 }, (_, i) => base(2 + i * 2, 20 + Math.sin(i) * 1e-5, 70 + Math.cos(i * 2) * 1e-5, { speed: 0.2, heading: 271 }))],
    gap: [...east(0, 10), ...east(200, 220)],
    dateLine: east(0, 200, { lat: 10, lon: 179.9 }),
    clockChange: east(0, 20).map((r, i) => (i > 3 ? { ...r, t: r.t - 19_800_000 } : r)),
    climb: [base(0, 20, 70), base(2, 20, 70.003, { altRaw: 4000, altMsl: 3960 }), base(4, 20, 70.007, { speed: 600 })],
    flight,
  };
}

function run(raws: RawFix[]) {
  const f = new FixFilter();
  const phase = new FlightPhase();
  const points: Point[] = [];
  const steps: string[] = [];
  const phases: string[] = [];
  for (const r of raws) {
    const res = f.push(r);
    if ('rejected' in res) steps.push(res.rejected);
    else {
      points.push(res.point);
      steps.push(`${res.point.flags}${res.gapFrom ? 'g' : ''}`);
      const p = phase.add(res.point);
      if (p) phases.push(`${p}@${points.length - 1}`);
    }
  }
  const last = points.at(-1);
  return { steps: steps.join(' '), phases, last: last ? { speed: last.speed, heading: last.heading } : null, stats: computeStats(points) };
}

it('filter, statistics and flight phase follow the shared vectors', () => {
  const now = Object.fromEntries(Object.entries(scenarios()).map(([name, raws]) => [name, { raws: raws.map((r) => [r.t, r.mono, r.lat, r.lon, r.altRaw, r.altMsl, r.speed, r.heading, r.hAcc, r.vAcc, r.sats, r.pressure]), expected: run(raws) }]));
  if (process.env['UPDATE_VECTORS']) fs.writeFileSync(FILE, JSON.stringify(now) + '\n');
  expect(now['flight']!.expected.phases).toHaveLength(2);
  expect(JSON.parse(JSON.stringify(now))).toEqual(JSON.parse(fs.readFileSync(FILE, 'utf8')));
});
