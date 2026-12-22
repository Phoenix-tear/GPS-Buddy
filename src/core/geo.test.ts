import { describe, expect, it } from 'vitest';
import { angleDiff, bearing, destination, distance, greatCircleLine, intermediate, lerpAngle, lineLength, normalizeLon, pointAlong, progressOnLine, unwrapLons } from './geo';

const DEL = { lat: 28.5665, lon: 77.1031 };
const IXL = { lat: 34.1359, lon: 77.5465 };
const LHR = { lat: 51.4706, lon: -0.4619 };
const JFK = { lat: 40.6398, lon: -73.7789 };
const NRT = { lat: 35.7647, lon: 140.3864 };
const SFO = { lat: 37.619, lon: -122.3748 };

describe('distance and bearing', () => {
  it('matches published airport distances within 0.5 %', () => {
    expect(distance(LHR, JFK) / 1000).toBeGreaterThan(5540 * 0.995);
    expect(distance(LHR, JFK) / 1000).toBeLessThan(5540 * 1.005);
    expect(distance(NRT, SFO) / 1000).toBeGreaterThan(8220 * 0.995);
    expect(distance(NRT, SFO) / 1000).toBeLessThan(8220 * 1.005);
  });
  it('one degree along the equator is 111.195 km', () => expect(distance({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 })).toBeCloseTo(111195.1, 0));
  it('points in the four directions', () => {
    const o = { lat: 0, lon: 0 };
    expect(bearing(o, { lat: 1, lon: 0 })).toBeCloseTo(0);
    expect(bearing(o, { lat: 0, lon: 1 })).toBeCloseTo(90);
    expect(bearing(o, { lat: -1, lon: 0 })).toBeCloseTo(180);
    expect(bearing(o, { lat: 0, lon: -1 })).toBeCloseTo(270);
  });
  it('crosses the date line the short way', () => expect(bearing({ lat: 10, lon: 179 }, { lat: 10, lon: -179 })).toBeLessThan(91));
  it('destination undoes distance and bearing', () => {
    for (const [a, b] of [[DEL, IXL], [NRT, SFO], [LHR, JFK]] as const) {
      const p = destination(a, bearing(a, b), distance(a, b));
      expect(distance(p, b)).toBeLessThan(1);
    }
  });
});

describe('angles', () => {
  it('turns the short way', () => {
    expect(angleDiff(359, 1)).toBe(2);
    expect(angleDiff(1, 359)).toBe(-2);
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0);
  });
  it('normalises longitude', () => {
    expect(normalizeLon(181)).toBe(-179);
    expect(normalizeLon(-540)).toBe(-180);
  });
});

describe('great circle', () => {
  it('goes north over the Pacific, not along a parallel', () => expect(intermediate(NRT, SFO, 0.5).lat).toBeGreaterThan(45));
  it('keeps the length and the maximum step', () => {
    const line = greatCircleLine([NRT, SFO], 50_000);
    expect(lineLength(line)).toBeCloseTo(distance(NRT, SFO), -1);
    for (let i = 1; i < line.length; i++) expect(distance(line[i - 1]!, line[i]!)).toBeLessThanOrEqual(50_001);
  });
  it('unwraps the date line into one continuous line', () => {
    const lons = unwrapLons(greatCircleLine([NRT, SFO], 50_000).map((p) => p.lon));
    for (let i = 1; i < lons.length; i++) expect(Math.abs(lons[i]! - lons[i - 1]!)).toBeLessThan(2);
    expect(lons.at(-1)).toBeCloseTo(-122.3748 + 360, 4);
  });
  it('handles the same point twice', () => expect(greatCircleLine([DEL, DEL], 1000)).toHaveLength(2));
});

describe('progress along a line', () => {
  const line = greatCircleLine([NRT, SFO], 50_000);
  it('finds the place and walks to it again, also across the date line', () => {
    for (const km of [100, 3000, 4200, 8000]) {
      const at = pointAlong(line, km * 1000)!;
      const side = destination(at, at.heading + 90, 20_000);
      const { alongM, offM } = progressOnLine(line, side);
      expect(Math.abs(alongM - km * 1000)).toBeLessThan(500);
      expect(Math.abs(offM - 20_000)).toBeLessThan(200);
    }
  });
  it('stops at the end', () => expect(distance(pointAlong(line, 1e9)!, SFO)).toBeLessThan(1));
});
