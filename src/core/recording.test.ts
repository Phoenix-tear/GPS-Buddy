import { describe, expect, it } from 'vitest';
import { FixFilter } from './filter';
import { gapLabel, positionDuringGap, runningMs } from './gaps';
import { destination, distance, greatCircleLine } from './geo';
import { FLAG, type Point, type RawFix } from './model';
import { computeStats } from './stats';

const T0 = Date.UTC(2026, 0, 31, 23, 59, 0);
const fix = (s: number, lat: number, lon: number, more: Partial<RawFix> = {}): RawFix => ({
  t: T0 + s * 1000, mono: 5000 + s * 1000, lat, lon, altRaw: 1000, altMsl: 960, speed: 200, heading: 90, hAcc: 5, vAcc: 8, sats: 12, pressure: null, ...more,
});
function run(raws: RawFix[], filter = new FixFilter()) {
  const points: Point[] = [];
  const rejected: string[] = [];
  let gaps = 0;
  for (const r of raws) {
    const res = filter.push(r);
    if ('point' in res) {
      points.push(res.point);
      if (res.gapFrom) gaps++;
    } else rejected.push(res.rejected);
  }
  return { points, rejected, gaps };
}
/** Straight flight east at 200 m/s, one fix every 2 s. */
const flight = (from: number, to: number, start = { lat: 20, lon: 70 }) =>
  Array.from({ length: (to - from) / 2 + 1 }, (_, i) => from + i * 2).map((s) => {
    const p = destination(start, 90, 200 * s);
    return fix(s, p.lat, p.lon);
  });

describe('bad-point filter', () => {
  it('drops a single jump and keeps the rest', () => {
    const raws = flight(0, 20);
    raws.splice(5, 0, fix(9, 25, 70));
    expect(run(raws)).toMatchObject({ rejected: ['jump'], points: { length: 11 } });
  });
  it('accepts the new place when five fixes agree, and does not count the distance', () => {
    const far = flight(12, 40, { lat: 25, lon: 70 });
    const { points, rejected } = run([...flight(0, 10), ...far]);
    expect(rejected).toEqual(['jump', 'jump', 'jump', 'jump']);
    expect(points.filter((p) => p.flags & FLAG.SUSPICIOUS)).toHaveLength(1);
    expect(computeStats(points).distanceM).toBeLessThan(40 * 200);
  });
  it('drops useless accuracy and flags moderate accuracy', () => {
    const { points, rejected } = run([fix(0, 20, 70), fix(2, 20, 70.003, { hAcc: 900 }), fix(4, 20, 70.007, { hAcc: 120 })]);
    expect(rejected).toEqual(['accuracy']);
    expect(points[1]!.flags & FLAG.INACCURATE).toBeTruthy();
  });
  it('drops invalid places and repeated times', () => {
    expect(run([fix(0, 0, 0), fix(1, NaN, 5), fix(2, 91, 5), fix(3, 20, 70), fix(3, 20, 70)]).rejected).toEqual(['invalid', 'invalid', 'invalid', 'time']);
  });
  it('calculates a missing speed and flags it', () => {
    const { points } = run(flight(0, 4).map((r) => ({ ...r, speed: null, heading: null })));
    expect(points[0]!.speed).toBeNull();
    expect(points[1]!.speed).toBeCloseTo(200, 0);
    expect(points[1]!.heading).toBeCloseTo(90, 0);
    expect(points[1]!.flags & FLAG.SPEED_CALCULATED).toBeTruthy();
  });
  it('keeps the old heading when standing still', () => {
    const { points } = run([fix(0, 20, 70, { heading: 90 }), fix(2, 20, 70, { speed: 0.2, heading: 271 })]);
    expect(points[1]!.heading).toBe(90);
  });
  it('marks a gap after more than 15 seconds only', () => {
    expect(run([...flight(0, 10), ...flight(24, 30)]).gaps).toBe(0);
    const { gaps, points } = run([...flight(0, 10), ...flight(26, 30)]);
    expect(gaps).toBe(1);
    expect(points[6]!.flags & FLAG.AFTER_GAP).toBeTruthy();
  });
  it('uses the monotonic clock when the phone clock changes', () => {
    const raws = flight(0, 10).map((r, i) => (i > 2 ? { ...r, t: r.t - 19_800_000 } : r));
    expect(run(raws).points).toHaveLength(6);
    expect(computeStats(run(raws).points).durationMs).toBe(10_000);
  });
  it('continues after the phone restarted and its monotonic clock began again', () => {
    const before = run(flight(0, 10)).points;
    const after = run(flight(60, 70).map((r) => ({ ...r, mono: r.mono - 60_000 })), new FixFilter(before.at(-1)));
    expect(after.points).toHaveLength(6);
    expect(after.gaps).toBe(1);
    expect(computeStats([...before, ...after.points]).durationMs).toBe(70_000);
  });
  it('works across the date line and midnight', () => {
    const { points, rejected } = run(flight(0, 120, { lat: 10, lon: 179.9 }));
    expect(rejected).toEqual([]);
    expect(points.at(-1)!.lon).toBeLessThan(-179);
    expect(computeStats(points).distanceM / 24_000).toBeCloseTo(1, 2);
  });
});

describe('gaps', () => {
  const last = run(flight(0, 2)).points.at(-1)!;
  it('is live for 15 seconds', () => expect(positionDuringGap(last, 15_000, null)).toEqual({ kind: 'live' }));
  it('follows the last heading without a route', () => {
    const p = positionDuringGap(last, 180_000, null);
    if (p.kind !== 'estimated') throw new Error(p.kind);
    expect(distance(last, p.at)).toBeCloseTo(36_000, 0);
    expect(gapLabel(p)).toBe('Estimated - no GPS for 3 min');
  });
  it('follows the planned route and stops at its end', () => {
    const route = greatCircleLine([{ lat: 20, lon: 69 }, { lat: 20, lon: 71 }, { lat: 22, lon: 71 }], 20_000);
    const p = positionDuringGap(last, 20 * 60_000, route);
    if (p.kind !== 'estimated') throw new Error(p.kind);
    expect(p.at.lon).toBeCloseTo(71, 1);
    expect(p.at.lat).toBeGreaterThan(21);
    const end = positionDuringGap({ ...last, speed: 260 }, 44 * 60_000, route);
    if (end.kind !== 'estimated') throw new Error(end.kind);
    expect(distance(end.at, { lat: 22, lon: 71 })).toBeLessThan(1);
  });
  it('does not jump to the planned line when the plane flies beside it', () => {
    const beside = destination(last, 0, 40_000);
    const route = greatCircleLine([{ lat: 20, lon: 69 }, { lat: 20, lon: 80 }], 20_000);
    const at = (ms: number) => {
      const p = positionDuringGap({ ...last, ...beside }, ms, route);
      if (p.kind !== 'estimated') throw new Error(p.kind);
      return p.at;
    };
    expect(distance(beside, at(16_000))).toBeLessThan(4000);
    expect(distance(at(16_000), at(17_000))).toBeLessThan(260);
    expect(Math.abs(at(40 * 60_000).lat - 20)).toBeLessThan(0.1);
  });
  it('gives up after 45 minutes', () => expect(gapLabel(positionDuringGap(last, 46 * 60_000, null))).toBe('Last known position - no GPS for 46 min'));
  it('stays in place when the vehicle was standing', () => {
    const p = positionDuringGap({ ...last, speed: 0.3 }, 60_000, null);
    expect(p).toMatchObject({ kind: 'estimated', at: { lat: last.lat, lon: last.lon } });
  });
});

describe('statistics', () => {
  it('measures a straight flight', () => {
    const s = computeStats(run(flight(0, 600)).points);
    expect(s.distanceM / 120_000).toBeCloseTo(1, 3);
    expect(s).toMatchObject({ durationMs: 600_000, movingMs: 600_000, maxAltM: 960, maxSpeedMps: 200, coveragePct: 100 });
    expect(s.avgSpeedMps).toBeCloseTo(200, 0);
  });
  it('counts a gap as straight distance but not as GPS coverage', () => {
    const s = computeStats(run([...flight(0, 100), ...flight(200, 300)]).points);
    expect(s.distanceM / 60_000).toBeCloseTo(1, 3);
    expect(s.coveragePct).toBeCloseTo(66.67, 1);
  });
  it('ignores flagged points for records', () => {
    const raws = flight(0, 10);
    raws[3] = { ...raws[3]!, hAcc: 200, altMsl: 9000, speed: 400 };
    raws[4] = { ...raws[4]!, altRaw: 5000, altMsl: 4960 };
    expect(computeStats(run(raws).points)).toMatchObject({ maxAltM: 960, maxSpeedMps: 200 });
  });
  it('does not add distance while GPS wanders on the spot', () => {
    const raws = Array.from({ length: 600 }, (_, i) => fix(i * 2, 20 + Math.sin(i * 1.7) * 0.00001, 70 + Math.cos(i * 2.3) * 0.00001, { speed: 0.1 }));
    const s = computeStats(run(raws).points);
    expect(s.distanceM).toBeLessThan(5);
    expect(s.movingMs).toBe(0);
  });
  it('leaves out pauses', () => {
    const f = new FixFilter();
    const a = run(flight(0, 10), f).points;
    f.markPause();
    const b = run(flight(1000, 1010), f).points;
    const s = computeStats([...a, ...b]);
    expect(s.durationMs).toBe(20_000);
    expect(s.distanceM / 4000).toBeCloseTo(1, 2);
    expect(s.coveragePct).toBe(100);
  });
  it('handles an empty journey', () => expect(computeStats([])).toMatchObject({ distanceM: 0, maxAltM: null, avgSpeedMps: null, coveragePct: 0 }));
});

describe('running time', () => {
  it('does not change when the clock of the phone is set to another time', () => {
    // Start at 0:00:00, first position after 40 s, last one 2 hours later and 5 s old.
    expect(runningMs({ mono: 500_000 }, { mono: 7_700_000 }, 5000, 40_000)).toBe(7_245_000);
    // The phone's clock was wrong by hours when the journey began.
    expect(runningMs({ mono: 500_000 }, { mono: 560_000 }, 0, -7_200_000)).toBe(60_000);
    expect(runningMs({ mono: 500_000 }, { mono: 560_000 }, 0, 19_800_000)).toBe(60_000);
  });
});
