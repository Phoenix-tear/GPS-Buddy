import { describe, expect, it } from 'vitest';
import { altitude, bytes, clock, coordinates, distanceText, durationText, heading, pressureAltitude, speed, verticalRate } from './units';

describe('units', () => {
  it('converts altitude', () => {
    expect(altitude(11000, 'metric')).toEqual({ value: '11,000', unit: 'm' });
    expect(altitude(10668, 'aviation')).toEqual({ value: '35,000', unit: 'ft' });
    expect(altitude(-3, 'metric').value).toBe('−3');
  });
  it('converts speed', () => {
    expect(speed(250, 'metric')).toEqual({ value: '900', unit: 'km/h' });
    expect(speed(250, 'aviation')).toEqual({ value: '486', unit: 'kt' });
    expect(speed(44.704, 'imperial')).toEqual({ value: '100', unit: 'mph' });
  });
  it('never invents a number', () => {
    for (const f of [altitude, speed, distanceText, verticalRate]) for (const v of [null, undefined, NaN]) expect(f(v, 'metric').value).toBe('–');
    expect(heading(null).value).toBe('–');
    expect(clock(null)).toBe('–');
  });
  it('shows distance', () => {
    expect(distanceText(850, 'metric')).toEqual({ value: '850', unit: 'm' });
    expect(distanceText(12_340, 'metric')).toEqual({ value: '12.3', unit: 'km' });
    expect(distanceText(99_960, 'metric').value).toBe('100');
    expect(distanceText(185_200, 'aviation')).toEqual({ value: '100', unit: 'NM' });
  });
  it('shows heading with three digits', () => {
    expect(heading(4.6)).toEqual({ value: '005°', unit: 'N' });
    expect(heading(359.7)).toEqual({ value: '000°', unit: 'N' });
    expect(heading(225)).toEqual({ value: '225°', unit: 'SW' });
  });
  it('shows climb rate with a sign and no minus zero', () => {
    expect(verticalRate(-0.01, 'metric').value).toBe('0.0');
    expect(verticalRate(10.16, 'aviation')).toEqual({ value: '+2,000', unit: 'ft/min' });
    expect(verticalRate(-5, 'metric').value).toBe('−5.0');
  });
  it('shows time and size', () => {
    expect(clock(3_723_000)).toBe('1:02:03');
    expect(clock(63_000)).toBe('01:03');
    expect(durationText(7_500_000)).toBe('2 h 5 min');
    expect(durationText(3_600_000)).toBe('1 h');
    expect(bytes(48_600_000)).toBe('49 MB');
    expect(coordinates(-33.9, 151.2)).toBe('33.9000° S, 151.2000° E');
  });
  it('gives cabin altitude from pressure', () => {
    expect(pressureAltitude(1013.25)).toBeCloseTo(0);
    expect(Math.abs(pressureAltitude(794.95) - 2000)).toBeLessThan(10);
  });
});
