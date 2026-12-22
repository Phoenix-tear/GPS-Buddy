import { describe, expect, it } from 'vitest';
import { ageText, nearestPoint, stampData, usefulPoint, type StampInput, type StampKey } from './stamp';

const ALL: StampKey[] = ['altitude', 'speed', 'place', 'coordinates', 'heading', 'date', 'route', 'journey'];
const t = Date.UTC(2026, 0, 5, 20, 0);
const input: StampInput = {
  t, zone: 'Asia/Kolkata', point: { t: t - 1000, lat: 32.5, lon: 77.2, altMsl: 10_668, speed: 230, heading: 12 }, place: 'Himachal Pradesh, India',
  from: { code: 'DEL', name: 'Delhi', airport: true }, to: { code: 'IXL', name: 'Leh', airport: true }, journey: 'Delhi to Leh',
};
describe('photo stamp', () => {
  it('shows everything in the chosen units and the local time', () => {
    const s = stampData(input, ALL, 'aviation');
    expect(s.altitude).toEqual({ value: '35,000', unit: 'ft' });
    expect(s.time).toBe('01:30');
    expect(s.date).toContain('6 Jan');
    expect(s.note).toBeNull();
  });
  it('says how old a position is', () => {
    expect(ageText(30_000)).toBeNull();
    expect(ageText(31_000)).toBe('1 min ago');
    expect(stampData({ ...input, t: t + 119_000 }, ALL, 'metric').note).toBe('GPS 2 min ago');
  });
  it('invents nothing without GPS or with a very old position', () => {
    for (const i of [{ ...input, point: null }, { ...input, t: t + 2 * 3_600_000 }]) {
      const s = stampData(i, ALL, 'metric');
      expect([s.altitude, s.speed, s.heading, s.coordinates, s.place, s.note]).toEqual([null, null, null, null, null, null]);
      expect(s.to?.code).toBe('IXL');
    }
  });
  it('always says when the values come from a demo', () => {
    expect(stampData({ ...input, demo: true }, ['date'], 'metric').note).toBe('DEMO');
  });
  it('does not give an old position to the photo file either', () => {
    expect(usefulPoint(input)).toBe(input.point);
    expect(usefulPoint({ ...input, t: t + 2 * 3_600_000 })).toBeNull();
  });
  it('leaves out what is switched off', () => {
    const s = stampData(input, ['speed'], 'metric');
    expect(s.speed).not.toBeNull();
    expect([s.altitude, s.date, s.to, s.from, s.journey, s.place]).toEqual([null, null, null, null, null, null]);
  });
  it('takes the point closest to the shot', () => {
    expect(nearestPoint([{ t: 1 }, { t: 5 }, { t: 9 }], 6)).toEqual({ t: 5 });
    expect(nearestPoint([], 6)).toBeNull();
  });
});
