import { describe, expect, it } from 'vitest';
import { colorValue, rampColor } from './colors';
import { destination, distance } from './geo';
import { FLAG, type Point } from './model';
import { Motion } from './motion';
import { climbRate, distanceLeft, gpsQuality, secondsLeft, Thinner } from './numbers';

const start = { lat: 30, lon: 77 };
const at = (s: number, more: Partial<Point> = {}): Point => ({ t: s * 1000, mono: s * 1000, ...destination(start, 90, 200 * s), altRaw: null, altMsl: 9000, speed: 200, heading: 90, hAcc: 5, vAcc: 8, sats: 12, pressure: null, flags: 0, ...more });

describe('smooth movement', () => {
  it('never jumps and never goes back when positions come once a second', () => {
    const m = new Motion(true);
    let before = -1;
    let biggest = 0;
    for (let ms = 0; ms < 20_000; ms += 33) {
      if (Math.floor(ms / 1000) !== Math.floor((ms - 33) / 1000) || ms === 0) m.push(at(Math.floor(ms / 1000)), ms);
      const d = distance(start, m.at(ms)!);
      expect(d).toBeGreaterThanOrEqual(before - 0.01);
      if (ms > 3000) biggest = Math.max(biggest, d - before);
      before = d;
    }
    // 200 m/s are 6.6 m in 33 ms.
    expect(biggest).toBeLessThan(12);
    expect(before).toBeGreaterThan(200 * 17);
  });
  it('turns the short way through north', () => {
    const m = new Motion(true);
    m.push(at(0, { heading: 359 }), 0);
    m.push(at(1, { heading: 1 }), 1000);
    const h = m.at(1575)!.heading!;
    expect(Math.min(h, 360 - h)).toBeLessThan(1);
  });
  it('banks into a right turn and lifts the nose in a climb', () => {
    const m = new Motion(true);
    for (let s = 0; s < 20; s++) {
      m.push(at(s, { heading: 90 + s * 1.5, altMsl: 5000 + s * 12 }), s * 1000);
      m.at(s * 1000 + 500);
    }
    const now = m.at(20_000)!;
    expect(now.rollDeg).toBeGreaterThan(20);
    expect(now.pitchDeg).toBeGreaterThan(3);
    const car = new Motion(false);
    car.push(at(0), 0);
    car.push(at(1, { heading: 120 }), 1000);
    expect(car.at(1500)).toMatchObject({ rollDeg: 0, pitchDeg: 0 });
  });
  it('jumps after a gap instead of inventing a way', () => {
    const m = new Motion(true);
    m.push(at(0), 0);
    m.push(at(300, { flags: FLAG.AFTER_GAP }), 300_000);
    expect(distance(m.at(300_001)!, at(300))).toBeLessThan(1);
  });
});

describe('numbers', () => {
  it('climb rate ignores noise and gaps', () => {
    const climb = Array.from({ length: 20 }, (_, i) => at(i, { altMsl: 3000 + i * 10 + (i % 2) * 6 }));
    expect(climbRate(climb)).toBeCloseTo(10, 0);
    expect(climbRate(climb.slice(0, 2))).toBeNull();
    expect(climbRate([...climb.slice(0, 18), at(18, { flags: FLAG.AFTER_GAP }), at(19)])).toBeNull();
  });
  it('distance and time left', () => {
    const end = destination(start, 90, 100_000);
    expect(distanceLeft(start, end, null)).toBeCloseTo(100_000, -2);
    expect(distanceLeft(at(100), end, [start, end])).toBeCloseTo(80_000, -3);
    expect(secondsLeft(100_000, [200, 200, null])).toBe(500);
    expect(secondsLeft(100_000, [0, 0.1])).toBeNull();
    expect(secondsLeft(100_000, [])).toBeNull();
    // In climb a plane is slower than later. On the ground nothing is promised.
    expect(secondsLeft(630_000, [95, 95], true)! / 60).toBeCloseTo(55, -1);
    expect(secondsLeft(630_000, [6, 7], true)).toBeNull();
    expect(secondsLeft(60_000, [100], true)).toBe(600);
  });
  it('GPS quality', () => {
    expect(gpsQuality(at(0), 0)).toBe('good');
    expect(gpsQuality(at(0, { hAcc: 80 }), 0)).toBe('weak');
    expect(gpsQuality(at(0), 20_000)).toBe('none');
    expect(gpsQuality(null, 0)).toBe('none');
  });
  it('thins a straight line but keeps turns and gaps', () => {
    const t = new Thinner(2000);
    expect(Array.from({ length: 101 }, (_, i) => t.keep(at(i))).filter(Boolean).length).toBeLessThan(13);
    expect(t.keep(at(103, { heading: 110 }))).toBe(true);
    expect(t.keep(at(104, { heading: 110, flags: FLAG.AFTER_GAP }))).toBe(true);
  });
});

it('colours follow the scale', () => {
  expect(rampColor(0)).toBe('#3d8bff');
  expect(rampColor(1)).toBe('#ff6a3d');
  expect(rampColor(0.5)).toBe('#5fe08a');
  expect(rampColor(9)).toBe('#ff6a3d');
  expect(colorValue({ altMsl: 6000, altRaw: null, speed: null }, 'plane', 'altitude')).toBe(0.5);
});
