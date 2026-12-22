// Looking at a finished journey: where the vehicle was at a moment, chart lines, and hiding a private start and end.
import { angleDiff, distance, bearing, lerpAngle, normalizeHeading, type LatLon } from './geo';
import { FLAG, NO_RECORD, type Point } from './model';

export interface ReplayState extends LatLon {
  t: number;
  altM: number | null;
  speed: number | null;
  heading: number;
  pitchDeg: number;
  rollDeg: number;
  /** Inside a GPS gap or a pause there are no measured values. */
  measured: boolean;
  index: number;
}
const BREAK = FLAG.AFTER_GAP | FLAG.AFTER_PAUSE;
export const breaksBefore = (p: Point): boolean => (p.flags & BREAK) !== 0;

/** Index of the last point at or before t. */
export function indexAt(points: readonly { t: number }[], t: number): number {
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (points[mid]!.t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function replayAt(points: readonly Point[], t: number): ReplayState | null {
  if (points.length === 0) return null;
  const i = indexAt(points, t);
  const a = points[i]!;
  const b = points[i + 1] ?? a;
  const f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
  const measured = !breaksBefore(b) || f === 0;
  const lerp = (x: number | null, y: number | null) => (x === null || y === null ? (x ?? y) : x + (y - x) * f);
  const course = distance(a, b) > 5 ? bearing(a, b) : null;
  const ha = a.heading ?? course ?? lastHeading(points, i);
  const hb = b.heading ?? course ?? ha;
  const dt = Math.max(1, (b.t - a.t) / 1000);
  const v = lerp(a.speed, b.speed) ?? 0;
  const climb = a.altMsl !== null && b.altMsl !== null ? (b.altMsl - a.altMsl) / dt : 0;
  const turn = (angleDiff(ha, hb) / dt) * (Math.PI / 180);
  return {
    t, index: i, measured,
    lat: a.lat + (b.lat - a.lat) * f,
    lon: normalizeHeading(a.lon + angleDiff(a.lon, b.lon) * f + 180) - 180,
    altM: lerp(a.altMsl, b.altMsl), speed: measured ? lerp(a.speed, b.speed) : null,
    heading: measured ? normalizeHeading(lerpAngle(ha, hb, f)) : (course ?? ha),
    pitchDeg: v > 20 ? Math.max(-12, Math.min(15, (Math.atan2(climb, v) * 180) / Math.PI)) : 0,
    rollDeg: v > 40 && measured ? Math.max(-30, Math.min(30, (Math.atan((v * turn) / 9.81) * 180) / Math.PI)) : 0,
  };
}
function lastHeading(points: readonly Point[], i: number): number {
  for (let k = i; k >= 0; k--) if (points[k]!.heading !== null) return points[k]!.heading!;
  return 0;
}

/** One line of a chart, as [time, value]. Gaps, pauses and unreliable points are left out, not joined. */
export function series(points: readonly Point[], pick: (p: Point) => number | null, max = 400): [number, number][][] {
  const step = Math.max(1, Math.floor(points.length / max));
  const out: [number, number][][] = [];
  let line: [number, number][] = [];
  let best: [number, number] | null = null;
  const flush = () => {
    if (best) line.push(best);
    best = null;
  };
  points.forEach((p, i) => {
    if (breaksBefore(p)) {
      flush();
      if (line.length > 0) out.push(line);
      line = [];
    }
    const v = (p.flags & NO_RECORD) === 0 ? pick(p) : null;
    // The highest value of each piece is kept, so the chart shows the same maximum as the statistics.
    if (v !== null && (best === null || v > best[1])) best = [p.t, v];
    if (i % step === step - 1 || i === points.length - 1) flush();
  });
  if (line.length > 0) out.push(line);
  return out;
}

/** Cuts off everything within radiusM of an end, so that a home is not revealed. */
export function hideEnds<T extends LatLon>(points: readonly T[], radiusM: number, start: boolean, end: boolean): T[] {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return [];
  return points.filter((p) => (!start || distance(p, first) > radiusM) && (!end || distance(p, last) > radiusM));
}
