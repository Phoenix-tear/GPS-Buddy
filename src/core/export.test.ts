import { describe, expect, it } from 'vitest';
import { toGpx } from './gpx';
import { FLAG, type Point } from './model';
import { dayShift, localDate, localTime } from './time';

const p = (s: number, flags = 0, altMsl: number | null = 1234.56): Point => ({
  t: Date.UTC(2026, 0, 31, 23, 59, 58) + s * 1000, mono: s * 1000, lat: 28.1234567, lon: 77.1, altRaw: 1200, altMsl, speed: 12.345, heading: 9, hAcc: 5, vAcc: 5, sats: 9, pressure: null, flags,
});

describe('GPX', () => {
  const gpx = toGpx('Tom & "Je\u0001rry" <1>', [p(0), p(2), p(100, FLAG.AFTER_GAP, null), p(102)], 'GPS Buddy');
  it('escapes names and keeps every point', () => {
    expect(gpx).toContain('Tom &#38; &#34;Jerry&#34; &#60;1&#62;');
    expect(gpx.match(/<trkpt /g)).toHaveLength(4);
    expect(gpx).toContain('lat="28.1234567"');
    expect(gpx).toContain('2026-02-01T00:00:00.000Z');
  });
  it('starts a new segment after a gap and leaves out unknown altitude', () => {
    expect(gpx.match(/<trkseg>/g)).toHaveLength(2);
    expect(gpx.match(/<\/trkseg>/g)).toHaveLength(2);
    expect(gpx.match(/<ele>/g)).toHaveLength(3);
  });
});

describe('local time', () => {
  it('uses the zone of the place', () => {
    const t = Date.UTC(2026, 5, 1, 20, 0);
    expect(localTime(t, 'Asia/Kolkata')).toBe('01:30');
    expect(localDate(t, 'Asia/Kolkata')).toBe('2 Jun 2026');
    expect(localTime(t, 'Not/AZone')).toBe('20:00');
  });
  it('counts days over midnight and the date line', () => {
    const dep = Date.UTC(2026, 5, 1, 17, 0);
    expect(dayShift(dep, 'Asia/Kolkata', dep + 9 * 3600e3, 'Europe/London')).toBe(1);
    expect(dayShift(Date.UTC(2026, 5, 2, 2), 'Asia/Tokyo', Date.UTC(2026, 5, 2, 6), 'America/Los_Angeles')).toBe(-1);
  });
});
