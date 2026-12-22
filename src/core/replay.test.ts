import { describe, expect, it } from 'vitest';
import { distance } from './geo';
import { FLAG, type Point } from './model';
import { hideEnds, indexAt, replayAt, series } from './replay';

const point = (i: number, o: Partial<Point> = {}): Point => ({
  t: 1_700_000_000_000 + i * 2000, mono: i * 2000, lat: 10 + i * 0.001, lon: 20, altRaw: null, altMsl: 1000 + i * 10, speed: 55, heading: 0, hAcc: 5, vAcc: 5, sats: 9, pressure: null, flags: 0, ...o,
});
const line = Array.from({ length: 100 }, (_, i) => point(i));

describe('replay', () => {
  it('finds and blends the points around a moment', () => {
    expect(indexAt(line, line[7]!.t + 1999)).toBe(7);
    const s = replayAt(line, line[7]!.t + 1000)!;
    expect(s.lat).toBeCloseTo(10.0075, 6);
    expect(s.altM).toBeCloseTo(1075, 6);
    expect(s.pitchDeg).toBeGreaterThan(3);
    expect(replayAt(line, 0)!.index).toBe(0);
    expect(replayAt(line, 9e15)!.index).toBe(99);
    expect(replayAt([], 5)).toBeNull();
  });
  it('says that nothing was measured inside a gap', () => {
    const p = [point(0), point(500, { flags: FLAG.AFTER_GAP })];
    const s = replayAt(p, p[0]!.t + 400_000)!;
    expect(s.measured).toBe(false);
    expect(s.speed).toBeNull();
    expect(replayAt(p, p[1]!.t)!.measured).toBe(true);
  });
  it('crosses the date line the short way', () => {
    const s = replayAt([point(0, { lat: 0, lon: 179.9 }), point(1, { lat: 0, lon: -179.9 })], point(0).t + 1000)!;
    expect(Math.abs(s.lon)).toBeCloseTo(180, 6);
  });
});

describe('charts', () => {
  it('breaks at gaps, keeps the maximum and ignores flagged points', () => {
    const p = Array.from({ length: 2000 }, (_, i) => point(i, { altMsl: i === 777 ? 9000 : 100, flags: i === 1000 ? FLAG.AFTER_GAP : i === 1500 ? FLAG.SUSPICIOUS : 0, ...(i === 1500 && { altMsl: 20_000 }) }));
    const s = series(p, (x) => x.altMsl, 200);
    expect(s.length).toBe(2);
    expect(Math.max(...s.flat().map((v) => v[1]))).toBe(9000);
    expect(s.flat().length).toBeLessThan(230);
  });
});

describe('hiding the ends', () => {
  it('removes everything near the start and the end, also when the way comes back later', () => {
    const round = [...line, ...[...line].reverse()];
    const h = hideEnds(round, 1000, true, true);
    expect(h.length).toBeGreaterThan(50);
    expect(Math.min(...h.map((p) => distance(p, line[0]!)))).toBeGreaterThan(1000);
    expect(hideEnds(line, 1000, false, false)).toHaveLength(100);
    expect(hideEnds(line.slice(0, 3), 1000, true, true)).toHaveLength(0);
  });
});
