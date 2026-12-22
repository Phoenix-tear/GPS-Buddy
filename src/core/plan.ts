// Turns a route into downloads: which tiles, how large, and in how many steps.
import { greatCircleLine, lineLength, type LatLon } from './geo';
import type { Mode } from './model';
import { splitVector, stripsFor, tilesForRoute, tileBounds, type Detail, type Source, type Tile } from './tiles';

/** Average bytes per tile, measured on 2026-12-23 over India, Iran, Turkey and Europe. The app corrects them with its own downloads. */
const SIZES: Record<Source, Record<number, number>> = {
  satellite: { 6: 16_300, 7: 16_900, 8: 17_700, 9: 17_900, 10: 17_700, 11: 16_500, 12: 14_500, 13: 12_800, 14: 11_500 },
  terrain: { 6: 70_300, 7: 75_800, 8: 84_500, 9: 89_700, 10: 80_800, 11: 64_800, 12: 55_100, 13: 48_000 },
  vector: { 6: 203_000, 7: 171_000, 8: 121_000, 9: 126_000, 10: 87_000, 11: 59_000, 12: 58_000, 13: 34_000, 14: 34_000 },
};
export type Measured = Record<string, number>;
export function tileSize(source: Source, z: number, measured: Measured = {}): number {
  return measured[`${source}/${z}`] ?? SIZES[source][z] ?? 40_000;
}

export interface TileGroupPlan {
  source: Source;
  z: number;
  xy: number[];
}
export interface Plan {
  line: LatLon[];
  parts: TileGroupPlan[][];
  tiles: number;
  bytes: number;
  distanceM: number;
  /** Squares for showing the area on the map. */
  area: number[][][];
}

export const MAX_TILES = 60_000;

export function planRoute(mode: Mode, detail: Detail, stops: readonly LatLon[], measured: Measured = {}): Plan {
  // Stops are kept exactly. Between them the great circle is used, on land it is practically straight.
  const line = greatCircleLine(stops, 100_000);
  const lists = tilesForRoute(line, stripsFor(mode, detail));
  const vector = splitVector(lists.find((l) => l.source === 'vector')?.tiles ?? [], (z) => tileSize('vector', z, measured));
  const pictures = lists.filter((l) => l.source !== 'vector');
  const parts = Array.from({ length: Math.max(1, vector.length) }, (_, i) => [
    ...(i === 0 ? pictures.flatMap((l) => groups(l.source, l.tiles)) : []),
    ...groups('vector', vector[i] ?? []),
  ]);
  const all = parts.flat();
  const forArea = all.filter((g) => g.source === 'satellite');
  const best = forArea.filter((g) => g.xy.length / 2 < 700).at(-1) ?? forArea[0];
  return {
    line, parts,
    tiles: all.reduce((n, g) => n + g.xy.length / 2, 0),
    bytes: all.reduce((n, g) => n + (g.xy.length / 2) * tileSize(g.source, g.z, measured), 0),
    distanceM: lineLength(line),
    area: best ? squares(best) : [],
  };
}

function groups(source: Source, tiles: readonly Tile[]): TileGroupPlan[] {
  const byZoom = new Map<number, number[]>();
  for (const t of tiles) {
    const xy = byZoom.get(t.z);
    if (xy) xy.push(t.x, t.y);
    else byZoom.set(t.z, [t.x, t.y]);
  }
  return [...byZoom].map(([z, xy]) => ({ source, z, xy }));
}

function squares(g: TileGroupPlan): number[][][] {
  const out: number[][][] = [];
  for (let i = 0; i < g.xy.length; i += 2) {
    const b = tileBounds({ z: g.z, x: g.xy[i]!, y: g.xy[i + 1]! });
    out.push([[b.west, b.south], [b.east, b.south], [b.east, b.north], [b.west, b.north], [b.west, b.south]]);
  }
  return out;
}
