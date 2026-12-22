import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { World } from './world';

const read = (n: string) => JSON.parse(fs.readFileSync(`public/world/${n}.json`, 'utf8'));
const places = read('places');
const world = new World(places.airports, places.cities, read('countries'));

describe('places without internet', () => {
  it('finds airports by code and cities by name', () => {
    expect(world.search('del')[0]).toMatchObject({ place: { iata: 'DEL' } });
    expect(world.search('IXL')[0]!.place).toMatchObject({ iata: 'IXL', country: 'IN' });
    expect(world.search('mumbai').slice(0, 3).map((r) => r.place.iata)).toContain('BOM');
    expect(world.search('Zürich')[0]!.place.lat).toBeCloseTo(47.4, 0);
    expect(world.search('zurich')[0]!.place.lat).toBeCloseTo(47.4, 0);
    expect(world.search('new york').length).toBeGreaterThan(1);
    expect(world.search('')).toEqual([]);
    expect(world.search('qqqqqq')).toEqual([]);
  });
  it('knows the country below', () => {
    expect(world.countryAt({ lat: 28.6, lon: 77.2 })?.code).toBe('IN');
    expect(world.countryAt({ lat: 51.5, lon: -0.1 })?.code).toBe('GB');
    expect(world.countryAt({ lat: 0, lon: -30 })).toBeNull();
    expect(world.countryAt({ lat: -29.6, lon: 28.2 })?.code).toBe('LS');
    expect(world.countryAt({ lat: -26.2, lon: 28 })?.code).toBe('ZA');
  });
  it('finds the nearest city and airport', () => {
    expect(world.nearestCity({ lat: 28.7, lon: 77.1 }, 1e6)?.name).toMatch(/Delhi/);
    expect(world.nearestCity({ lat: -48.9, lon: -123.4 })).toBeNull();
    const fiji = world.nearestCity({ lat: -16.5, lon: -179.9 });
    expect(fiji?.distanceM).toBeLessThan(300_000);
    expect(world.nearestAirport({ lat: 28.56, lon: 77.1 }, 10_000)?.iata).toBe('DEL');
    expect(world.nearestAirport({ lat: 28.0, lon: 73.0 }, 5000)).toBeNull();
  });
});
