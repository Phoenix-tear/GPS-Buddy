// Cuts one square out of a vector tile and enlarges it, for places where only a lower-detail tile is saved.
// Only the geometry is changed. Names and other properties are copied without looking at them.
import { PbfReader, PbfWriter } from 'pbf';

type XY = [number, number];
interface Shape {
  closed: boolean;
  points: XY[];
}

const LAYER = 3;
const FEATURES = 2;
const EXTENT = 5;

/** The library decides from `type` how to read a packed list. */
function tagOf(r: PbfReader): number {
  const tag = r.readVarint();
  r.type = tag & 7;
  return tag;
}

export function cutVectorTile(tile: Uint8Array, scale: number, ox: number, oy: number): Uint8Array {
  const out = new PbfWriter();
  const r = new PbfReader(tile);
  while (r.pos < r.length) {
    const tag = tagOf(r);
    if (tag >> 3 !== LAYER) {
      r.skip(tag);
      continue;
    }
    const layer = cutLayer(r.readBytes(), scale, ox, oy);
    if (layer) out.writeBytesField(LAYER, layer);
  }
  return out.finish();
}

function cutLayer(layer: Uint8Array, scale: number, ox: number, oy: number): Uint8Array | null {
  let extent = 4096;
  let r = new PbfReader(layer);
  while (r.pos < r.length) {
    const tag = tagOf(r);
    if (tag >> 3 === EXTENT) extent = r.readVarint();
    else r.skip(tag);
  }
  const out = new PbfWriter();
  let kept = 0;
  r = new PbfReader(layer);
  while (r.pos < r.length) {
    const start = r.pos;
    const tag = tagOf(r);
    if (tag >> 3 !== FEATURES) {
      r.skip(tag);
      copy(out, layer, start, r.pos);
      continue;
    }
    const f = cutFeature(r.readBytes(), extent, scale, ox, oy);
    if (!f) continue;
    out.writeBytesField(FEATURES, f);
    kept++;
  }
  return kept > 0 ? out.finish() : null;
}

/** The bytes of one field, unchanged. */
function copy(out: PbfWriter, from: Uint8Array, start: number, end: number): void {
  const r = new PbfReader(from.subarray(start, end));
  const tag = tagOf(r);
  if ((tag & 7) === 2) out.writeBytesField(tag >> 3, r.readBytes());
  else if ((tag & 7) === 0) out.writeVarintField(tag >> 3, r.readVarint());
}

function cutFeature(feature: Uint8Array, extent: number, scale: number, ox: number, oy: number): Uint8Array | null {
  const r = new PbfReader(feature);
  let type = 0;
  let geometry: number[] = [];
  const other: [number, number][] = [];
  while (r.pos < r.length) {
    const start = r.pos;
    const tag = tagOf(r);
    if (tag >> 3 === 4) geometry = r.readPackedVarint();
    else {
      if (tag >> 3 === 3) type = r.readVarint();
      else r.skip(tag);
      other.push([start, r.pos]);
    }
  }
  const buffer = extent / 32;
  const min = -buffer;
  const max = extent + buffer;
  const shapes: Shape[] = [];
  for (const s of decode(geometry)) {
    const points = s.points.map(([x, y]): XY => [x * scale - ox * extent, y * scale - oy * extent]);
    if (type === 1) shapes.push({ closed: false, points: points.filter(([x, y]) => x >= 0 && x < extent && y >= 0 && y < extent) });
    else if (type === 2) shapes.push(...clipLine(points, min, max).map((p) => ({ closed: false, points: p })));
    else if (type === 3) shapes.push({ closed: true, points: clipRing(points, min, max) });
  }
  const useful = shapes.map((s) => ({ ...s, points: s.points.map(([x, y]): XY => [Math.round(x), Math.round(y)]) })).filter((s) => s.points.length >= (type === 1 ? 1 : type === 2 ? 2 : 3));
  if (useful.length === 0) return null;
  const out = new PbfWriter();
  for (const [a, b] of other) copy(out, feature, a, b);
  out.writePackedVarint(4, encode(useful, type));
  return out.finish();
}

const unzigzag = (n: number) => (n >>> 1) ^ -(n & 1);
const zigzag = (n: number) => ((n << 1) ^ (n >> 31)) >>> 0;

function decode(g: number[]): Shape[] {
  const shapes: Shape[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < g.length;) {
    const command = g[i]! & 7;
    const count = g[i++]! >> 3;
    if (command === 7) {
      shapes.at(-1)!.closed = true;
      continue;
    }
    for (let k = 0; k < count; k++) {
      x += unzigzag(g[i++]!);
      y += unzigzag(g[i++]!);
      if (command === 1) shapes.push({ closed: false, points: [[x, y]] });
      else shapes.at(-1)!.points.push([x, y]);
    }
  }
  return shapes;
}

function encode(shapes: Shape[], type: number): number[] {
  const g: number[] = [];
  let px = 0;
  let py = 0;
  const put = ([x, y]: XY) => {
    g.push(zigzag(x - px), zigzag(y - py));
    px = x;
    py = y;
  };
  if (type === 1) {
    const all = shapes.flatMap((s) => s.points);
    g.push((all.length << 3) | 1);
    all.forEach(put);
    return g;
  }
  for (const { points } of shapes) {
    g.push((1 << 3) | 1);
    put(points[0]!);
    g.push(((points.length - 1) << 3) | 2);
    points.slice(1).forEach(put);
    if (type === 3) g.push((1 << 3) | 7);
  }
  return g;
}

/** Liang-Barsky for each piece of the line. Pieces that leave the square start a new line. */
export function clipLine(points: XY[], min: number, max: number): XY[][] {
  const lines: XY[][] = [];
  let open: XY[] | null = null;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    const dx = bx - ax;
    const dy = by - ay;
    let t0 = 0;
    let t1 = 1;
    let inside = true;
    for (const [p, q] of [[-dx, ax - min], [dx, max - ax], [-dy, ay - min], [dy, max - ay]] as const) {
      if (p === 0) inside &&= q >= 0;
      else if (p < 0) t0 = Math.max(t0, q / p);
      else t1 = Math.min(t1, q / p);
    }
    if (!inside || t0 > t1) {
      open = null;
      continue;
    }
    if (!open || t0 > 0) lines.push((open = [[ax + t0 * dx, ay + t0 * dy]]));
    open.push([ax + t1 * dx, ay + t1 * dy]);
    if (t1 < 1) open = null;
  }
  return lines;
}

/** Sutherland-Hodgman: cuts the ring at each of the four sides. */
export function clipRing(ring: XY[], min: number, max: number): XY[] {
  let points = ring;
  for (const [axis, limit, sign] of [[0, min, 1], [0, max, -1], [1, min, 1], [1, max, -1]] as const) {
    const next: XY[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[(i + points.length - 1) % points.length]!;
      const b = points[i]!;
      const da = (a[axis] - limit) * sign;
      const db = (b[axis] - limit) * sign;
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        next.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
      if (db >= 0) next.push(b);
    }
    points = next;
  }
  return points;
}
