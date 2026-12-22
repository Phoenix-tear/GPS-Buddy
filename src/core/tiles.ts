// Web map tile numbers, corridors around a route, and download limits.
import { distance, EARTH_RADIUS_M, greatCircleLine, normalizeLon, type LatLon } from './geo';
import type { Mode } from './model';

export type Source = 'satellite' | 'terrain' | 'vector';
export const SOURCES: readonly Source[] = ['satellite', 'terrain', 'vector'];
export const MAX_LAT = 85.0511287798066;

export interface Tile {
  z: number;
  x: number;
  y: number;
}

export function tileAt(p: LatLon, z: number): Tile {
  const { fx, fy } = fraction(p, z);
  return { z, x: Math.floor(fx), y: Math.floor(fy) };
}

function fraction(p: LatLon, z: number): { fx: number; fy: number } {
  const n = 2 ** z;
  const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, p.lat)) * (Math.PI / 180);
  const fx = ((normalizeLon(p.lon) + 180) / 360) * n;
  const fy = ((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n;
  return { fx: Math.min(fx, n - 1e-9), fy: Math.max(0, Math.min(fy, n - 1e-9)) };
}

export function tileBounds({ z, x, y }: Tile): { west: number; east: number; north: number; south: number } {
  const n = 2 ** z;
  const lat = (v: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * v) / n))) * 180) / Math.PI;
  return { west: (x / n) * 360 - 180, east: ((x + 1) / n) * 360 - 180, north: lat(y), south: lat(y + 1) };
}

/** One number for a tile. It is exact up to zoom 25, and 26 bits are left for the source and zoom. */
const key = (x: number, y: number, z: number) => x * 2 ** z + y;

/** All tiles at one zoom that come within radius of the line. */
export function corridorTiles(line: readonly LatLon[], radiusM: number, z: number): Tile[] {
  const n = 2 ** z;
  const found = new Set<number>();
  // Steps no longer than half the radius or half a tile, so circles around the steps cover the strip.
  const tileM = (2 * Math.PI * EARTH_RADIUS_M) / n;
  const dense = greatCircleLine(line, Math.max(500, Math.min(radiusM / 2, 50_000)));
  for (const p of dense) {
    const north = destinationLat(p.lat, radiusM);
    const south = destinationLat(p.lat, -radiusM);
    const y0 = Math.floor(fraction({ lat: north, lon: 0 }, z).fy);
    const y1 = Math.floor(fraction({ lat: south, lon: 0 }, z).fy);
    const cx = fraction(p, z).fx;
    for (let y = y0; y <= y1; y++) {
      const b = tileBounds({ z, x: 0, y });
      const nearLat = Math.max(b.south, Math.min(b.north, p.lat));
      const dy = distance({ lat: p.lat, lon: 0 }, { lat: nearLat, lon: 0 });
      if (dy > radiusM) continue;
      const half = Math.sqrt(radiusM * radiusM - dy * dy);
      const widest = Math.max(Math.abs(b.north), Math.abs(b.south));
      const reach = half / (tileM * Math.max(0.05, Math.cos((Math.min(MAX_LAT, widest) * Math.PI) / 180)));
      if (reach * 2 >= n) {
        for (let x = 0; x < n; x++) found.add(key(x, y, z));
        continue;
      }
      for (let x = Math.floor(cx - reach); x <= Math.floor(cx + reach); x++) found.add(key(((x % n) + n) % n, y, z));
    }
  }
  return [...found].sort((a, b) => a - b).map((k) => ({ z, x: Math.floor(k / n), y: k % n }));
}

function destinationLat(lat: number, metres: number): number {
  return Math.max(-MAX_LAT, Math.min(MAX_LAT, lat + (metres / EARTH_RADIUS_M) * (180 / Math.PI)));
}

export type Detail = 'light' | 'normal' | 'detailed';
export interface Strip {
  source: Source;
  minZoom: number;
  maxZoom: number;
  radiusM: number;
  /** "route" follows the line, "ends" covers only the area around its first and last point. */
  where: 'route' | 'ends';
}

/** Up to this zoom nothing is downloaded: the app has its own world map (scripts/fetch-world.mjs) and its own names and borders. */
export const BUNDLED_ZOOM: Record<Source, number> = { satellite: 5, terrain: 5, vector: 5 };

const KM = 1000;

export function stripsFor(mode: Mode, detail: Detail): Strip[] {
  const d = { light: -1, normal: 0, detailed: 1 }[detail];
  const strip = (source: Source, maxZoom: number, radiusKm: number, where: Strip['where'] = 'route'): Strip => ({
    source, minZoom: BUNDLED_ZOOM[source] + 1, maxZoom, radiusM: radiusKm * KM, where,
  });
  if (mode === 'plane' || mode === 'ship') {
    const wide = mode === 'plane' ? 60 : 30;
    return [
      strip('satellite', 10 + d, wide), strip('terrain', 9 + d, wide), strip('vector', 8 + d, wide),
      strip('satellite', 12 + d, 30, 'ends'), strip('terrain', 11 + d, 30, 'ends'), strip('vector', 11 + d, 30, 'ends'),
    ];
  }
  return [strip('satellite', 13 + d, 10), strip('terrain', 12 + d, 10), strip('vector', 13 + d, 10)];
}

export interface TileList {
  source: Source;
  tiles: Tile[];
}

/** Every tile a route needs, without duplicates, low zoom first so a partial download is already useful. */
export function tilesForRoute(line: readonly LatLon[], strips: readonly Strip[]): TileList[] {
  const first = line[0];
  const last = line[line.length - 1];
  if (!first || !last) return [];
  return SOURCES.map((source) => {
    const seen = new Set<string>();
    const tiles: Tile[] = [];
    for (const s of strips.filter((x) => x.source === source)) {
      for (let z = s.minZoom; z <= s.maxZoom; z++) {
        const parts = s.where === 'route' ? [corridorTiles(line, s.radiusM, z)] : [corridorTiles([first], s.radiusM, z), corridorTiles([last], s.radiusM, z)];
        for (const t of parts.flat()) {
          const id = `${t.z}/${t.x}/${t.y}`;
          if (!seen.has(id)) {
            seen.add(id);
            tiles.push(t);
          }
        }
      }
    }
    return { source, tiles: tiles.sort((a, b) => a.z - b.z) };
  });
}

/** OpenFreeMap's rules for apps. A larger area has to be split into downloads that the user starts one by one. */
export const VECTOR_LIMIT = { tiles: 3000, bytes: 50_000_000, parallel: 4 } as const;
export const PARALLEL_DOWNLOADS = 4;

/** Splits a list so that each part respects both limits. Stays 10 % under the size limit, because sizes are estimates. */
export function splitVector(tiles: readonly Tile[], bytesPerTile: (z: number) => number): Tile[][] {
  const parts: Tile[][] = [];
  let part: Tile[] = [];
  let size = 0;
  for (const t of tiles) {
    const b = bytesPerTile(t.z);
    if (part.length > 0 && (part.length >= VECTOR_LIMIT.tiles || size + b > VECTOR_LIMIT.bytes * 0.9)) {
      parts.push(part);
      part = [];
      size = 0;
    }
    part.push(t);
    size += b;
  }
  if (part.length > 0) parts.push(part);
  return parts;
}

/** The closest saved ancestor and the square to cut out of it. */
export function ancestor(t: Tile, z: number): Tile & { scale: number; ox: number; oy: number } {
  const scale = 2 ** (t.z - z);
  return { z, x: Math.floor(t.x / scale), y: Math.floor(t.y / scale), scale, ox: t.x % scale, oy: t.y % scale };
}
