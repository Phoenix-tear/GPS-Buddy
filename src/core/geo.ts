// Geometry on a sphere. Angles are degrees, distances are metres.
export interface LatLon {
  lat: number;
  lon: number;
}

export const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

/** Longitude in the range -180 (included) to 180 (excluded). */
export function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** Heading in the range 0 to 360. */
export function normalizeHeading(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Signed shortest turn from a to b, for example 359 to 1 is +2. */
export function angleDiff(from: number, to: number): number {
  return normalizeLon(to - from);
}

export function lerpAngle(from: number, to: number, t: number): number {
  return normalizeHeading(from + angleDiff(from, to) * t);
}

export function distance(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b. */
export function bearing(a: LatLon, b: LatLon): number {
  const p1 = a.lat * RAD;
  const p2 = b.lat * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  return normalizeHeading(
    Math.atan2(Math.sin(dLon) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon)) / RAD,
  );
}

export function destination(from: LatLon, bearingDeg: number, metres: number): LatLon {
  const d = metres / EARTH_RADIUS_M;
  const b = bearingDeg * RAD;
  const p1 = from.lat * RAD;
  const lat = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const lon = from.lon * RAD + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(lat));
  return { lat: lat / RAD, lon: normalizeLon(lon / RAD) };
}

/** Point on the great circle between a (t = 0) and b (t = 1). */
export function intermediate(a: LatLon, b: LatLon, t: number): LatLon {
  const d = distance(a, b) / EARTH_RADIUS_M;
  if (d < 1e-9) return { ...a };
  const sinD = Math.sin(d);
  if (sinD < 1e-9) return t < 0.5 ? { ...a } : { ...b };
  const f = Math.sin((1 - t) * d) / sinD;
  const g = Math.sin(t * d) / sinD;
  const p1 = a.lat * RAD;
  const p2 = b.lat * RAD;
  const l1 = a.lon * RAD;
  const l2 = b.lon * RAD;
  const x = f * Math.cos(p1) * Math.cos(l1) + g * Math.cos(p2) * Math.cos(l2);
  const y = f * Math.cos(p1) * Math.sin(l1) + g * Math.cos(p2) * Math.sin(l2);
  const z = f * Math.sin(p1) + g * Math.sin(p2);
  return { lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: normalizeLon(Math.atan2(y, x) / RAD) };
}

/** Great-circle line through all points, with no piece longer than maxStep. */
export function greatCircleLine(points: readonly LatLon[], maxStepM: number): LatLon[] {
  const first = points[0];
  if (!first) return [];
  const out: LatLon[] = [{ ...first }];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const steps = Math.max(1, Math.ceil(distance(a, b) / maxStepM));
    for (let s = 1; s < steps; s++) out.push(intermediate(a, b, s / steps));
    out.push({ ...b });
  }
  return out;
}

export function lineLength(line: readonly LatLon[]): number {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += distance(line[i - 1]!, line[i]!);
  return sum;
}

/** Longitudes without jumps at the date line, so a map can draw one continuous line. */
export function unwrapLons(lons: readonly number[]): number[] {
  const out: number[] = [];
  for (const lon of lons) {
    const prev = out[out.length - 1];
    out.push(prev === undefined ? lon : prev + normalizeLon(lon - prev));
  }
  return out;
}

export interface LineProgress {
  /** Distance along the line of the closest place on it. */
  alongM: number;
  /** Distance from the position to that place. */
  offM: number;
}

/** Projects a position on a line. Pieces are treated as flat, so they should be under about 100 km. */
export function progressOnLine(line: readonly LatLon[], p: LatLon): LineProgress {
  let best: LineProgress = { alongM: 0, offM: line[0] ? distance(line[0], p) : Infinity };
  let done = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const k = Math.cos(((a.lat + b.lat) / 2) * RAD);
    const bx = normalizeLon(b.lon - a.lon) * k;
    const by = b.lat - a.lat;
    const px = normalizeLon(p.lon - a.lon) * k;
    const py = p.lat - a.lat;
    const len2 = bx * bx + by * by;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
    const piece = distance(a, b);
    const at = { lat: a.lat + by * t, lon: normalizeLon(a.lon + normalizeLon(b.lon - a.lon) * t) };
    const off = distance(at, p);
    if (off < best.offM) best = { alongM: done + piece * t, offM: off };
    done += piece;
  }
  return best;
}

/** Position and direction after travelling the given distance along a line. Stays at the end. */
export function pointAlong(line: readonly LatLon[], metres: number): (LatLon & { heading: number }) | null {
  let left = Math.max(0, metres);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const piece = distance(a, b);
    if (left <= piece && piece > 0) {
      const at = intermediate(a, b, left / piece);
      return { ...at, heading: left < piece ? bearing(at, b) : bearing(a, b) };
    }
    left -= piece;
  }
  const end = line[line.length - 1];
  if (!end) return null;
  const before = line[line.length - 2];
  return { ...end, heading: before ? bearing(before, end) : 0 };
}
