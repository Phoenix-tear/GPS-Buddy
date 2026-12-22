import { describe, expect, it } from 'vitest';
import { distance, greatCircleLine, type LatLon } from './geo';
import { decodeHeight, encodeHeight, enlargeTerrain } from './terrain';
import { ancestor, BUNDLED_ZOOM, corridorTiles, splitVector, stripsFor, tileAt, tileBounds, tilesForRoute, VECTOR_LIMIT, type Tile } from './tiles';

const DEL = { lat: 28.5665, lon: 77.1031 };
const IXL = { lat: 34.1359, lon: 77.5465 };
const id = (t: Tile) => `${t.z}/${t.x}/${t.y}`;

/** Slow and simple check: does any of 15 x 15 places in the tile lie within the radius of the line? */
function touches(t: Tile, line: LatLon[], radius: number): boolean {
  const b = tileBounds(t);
  for (let i = 0; i <= 14; i++) for (let j = 0; j <= 14; j++) {
    const p = { lat: b.south + ((b.north - b.south) * i) / 14, lon: b.west + ((b.east - b.west) * j) / 14 };
    if (line.some((q) => distance(p, q) <= radius)) return true;
  }
  return false;
}

describe('tile numbers', () => {
  it('matches the known tile for Delhi', () => expect(tileAt(DEL, 10)).toEqual({ z: 10, x: 731, y: 427 }));
  it('stays inside the map at its edges', () => {
    expect(tileAt({ lat: 89, lon: 180 }, 3)).toEqual({ z: 3, x: 0, y: 0 });
    expect(tileAt({ lat: -89, lon: -180 }, 3)).toEqual({ z: 3, x: 0, y: 7 });
  });
});

describe('corridor', () => {
  it.each([
    ['flight', [DEL, IXL], 60_000, 9],
    ['date line', [{ lat: -17.75, lon: 177.4 }, { lat: -13.8, lon: -172 }], 60_000, 7],
    ['far north', [{ lat: 69, lon: 18 }, { lat: 78, lon: 15 }], 60_000, 7],
    ['short drive', [{ lat: 32.24, lon: 77.19 }, { lat: 32.57, lon: 77.03 }], 10_000, 12],
  ] as const)('covers every tile near the line and few others: %s', (_n, ends, radius, z) => {
    const line = greatCircleLine(ends, radius / 8);
    const got = new Map(corridorTiles(ends, radius, z).map((t) => [id(t), t]));
    const n = 2 ** z;
    let missing = 0;
    let needed = 0;
    const around = new Map<string, Tile>();
    for (const t of got.values()) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const c = { z, x: (t.x + dx + n) % n, y: t.y + dy };
      if (c.y >= 0 && c.y < n) around.set(id(c), c);
    }
    for (const [k, t] of around) if (touches(t, line, radius * 0.99)) {
      needed++;
      if (!got.has(k)) missing++;
    }
    expect(needed).toBeGreaterThan(3);
    expect(missing).toBe(0);
    expect(got.size).toBeLessThan(needed * 1.35);
  });
  it('has both sides of the date line and valid numbers', () => {
    const tiles = corridorTiles([{ lat: 0, lon: 179 }, { lat: 0, lon: -179 }], 50_000, 8);
    expect(tiles.some((t) => t.x === 0) && tiles.some((t) => t.x === 255)).toBe(true);
    expect(tiles.every((t) => t.x >= 0 && t.x < 256 && t.y >= 0 && t.y < 256)).toBe(true);
    expect(tiles.length).toBeLessThan(20);
  });
  it('works over the pole', () => {
    const tiles = corridorTiles([{ lat: 80, lon: 0 }, { lat: 80, lon: 180 }], 60_000, 5);
    expect(tiles.every((t) => t.y >= 0 && t.x >= 0 && t.x < 32)).toBe(true);
  });
});

describe('route downloads', () => {
  it('contains no duplicates and nothing that is already in the app', () => {
    const lists = tilesForRoute([DEL, IXL], stripsFor('plane', 'normal'));
    for (const { source, tiles } of lists) {
      expect(new Set(tiles.map(id)).size).toBe(tiles.length);
      expect(Math.min(...tiles.map((t) => t.z))).toBe(BUNDLED_ZOOM[source] + 1);
    }
    expect(Math.max(...lists[0]!.tiles.map((t) => t.z))).toBe(12);
  });
  it('light is smaller than normal, normal is smaller than detailed', () => {
    const count = (d: 'light' | 'normal' | 'detailed') => tilesForRoute([DEL, IXL], stripsFor('plane', d)).reduce((n, l) => n + l.tiles.length, 0);
    expect(count('light')).toBeLessThan(count('normal'));
    expect(count('normal')).toBeLessThan(count('detailed'));
  });
});

describe('OpenFreeMap limits', () => {
  const many = Array.from({ length: 10_000 }, (_, i) => ({ z: 13, x: i, y: 0 }));
  it('never puts more than 3,000 tiles in one download', () => {
    const parts = splitVector(many, () => 1000);
    expect(parts.map((p) => p.length)).toEqual([3000, 3000, 3000, 1000]);
    expect(parts.flat()).toEqual(many);
  });
  it('never plans more than 50 MB in one download', () => {
    const parts = splitVector(many, () => 40_000);
    for (const p of parts) expect(p.length * 40_000).toBeLessThanOrEqual(VECTOR_LIMIT.bytes);
    expect(parts.flat()).toHaveLength(10_000);
  });
  it('gives no download for an empty list', () => expect(splitVector([], () => 1)).toEqual([]));
});

describe('terrain', () => {
  it('encodes and decodes heights', () => {
    for (const h of [-420, -0.5, 0, 255.75, 256, 8848.86]) expect(decodeHeight(...encodeHeight(h))).toBeCloseTo(h, 1);
  });
  it('enlarges without spikes where the red value changes', () => {
    const size = 16;
    const src = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) src.set([...encodeHeight(240 + x * 2), 255], (y * size + x) * 4);
    const out = enlargeTerrain(src, size, 4, 1, 2);
    let prev = -Infinity;
    for (let x = 0; x < size; x++) {
      const h = decodeHeight(out[x * 4]!, out[x * 4 + 1]!, out[x * 4 + 2]!);
      expect(h).toBeGreaterThanOrEqual(prev);
      expect(h).toBeGreaterThan(245);
      expect(h).toBeLessThan(258);
      prev = h;
    }
  });
  it('finds the right part of the parent tile', () => {
    expect(ancestor({ z: 10, x: 731, y: 427 }, 8)).toEqual({ z: 8, x: 182, y: 106, scale: 4, ox: 3, oy: 3 });
  });
});
