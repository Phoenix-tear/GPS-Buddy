import { describe, expect, it } from 'vitest';
import { planRoute } from './plan';
import { VECTOR_LIMIT } from './tiles';

const DEL = { lat: 28.5556, lon: 77.0952 };
const IXL = { lat: 34.1359, lon: 77.5465 };
const BOM = { lat: 19.0887, lon: 72.8679 };
const LHR = { lat: 51.4707, lon: -0.4599 };
const vectorTiles = (part: { source: string; xy: number[] }[]) => part.filter((g) => g.source === 'vector').reduce((n, g) => n + g.xy.length / 2, 0);

describe('planning a download', () => {
  it('has a sensible size for a short and a long flight', () => {
    const short = planRoute('plane', 'normal', [DEL, IXL]);
    expect(short.tiles).toBeGreaterThan(300);
    expect(short.bytes / 1e6).toBeGreaterThan(10);
    expect(short.bytes / 1e6).toBeLessThan(250);
    const long = planRoute('plane', 'normal', [BOM, LHR]);
    expect(long.tiles).toBeLessThan(15_000);
    expect(long.distanceM / 1000).toBeCloseTo(7200, -2);
  });
  it('light is smaller and detailed is larger', () => {
    const [light, normal, detailed] = (['light', 'normal', 'detailed'] as const).map((d) => planRoute('car', d, [{ lat: 32.24, lon: 77.19 }, { lat: 32.57, lon: 77.03 }]).bytes);
    expect(light!).toBeLessThan(normal!);
    expect(normal!).toBeLessThan(detailed!);
  });
  it('splits large areas into downloads that respect the limits', () => {
    const p = planRoute('car', 'detailed', [DEL, { lat: 26.9, lon: 75.8 }, { lat: 23, lon: 72.6 }, BOM]);
    expect(p.parts.length).toBeGreaterThan(1);
    for (const part of p.parts) expect(vectorTiles(part)).toBeLessThanOrEqual(VECTOR_LIMIT.tiles);
    expect(p.parts.slice(1).every((part) => part.every((g) => g.source === 'vector'))).toBe(true);
  });
  it('works over the date line and marks an area', () => {
    const p = planRoute('ship', 'normal', [{ lat: -18, lon: 178 }, { lat: -14, lon: -171 }]);
    expect(p.distanceM / 1000).toBeLessThan(1400);
    expect(p.tiles).toBeLessThan(3000);
    expect(p.area.length).toBeGreaterThan(5);
  });
  it('uses measured sizes when there are some', () => {
    const a = planRoute('plane', 'normal', [DEL, IXL]);
    const b = planRoute('plane', 'normal', [DEL, IXL], { 'satellite/10': 1 });
    expect(b.bytes).toBeLessThan(a.bytes);
  });
});
