// What to show while there is no GPS. Estimates are only drawn. They are never stored.
import { destination, lineLength, pointAlong, progressOnLine, type LatLon } from './geo';
import type { Point } from './model';

export const GAP = { startMs: 15_000, stopMs: 45 * 60_000, onRouteM: 60_000, minSpeedMps: 1 } as const;

export type Position =
  | { kind: 'live' }
  | { kind: 'estimated'; ageMs: number; at: LatLon; heading: number | null }
  | { kind: 'lost'; ageMs: number };

/** ageMs is the time since the last point, from the monotonic clock. */
export function positionDuringGap(last: Point, ageMs: number, route: readonly LatLon[] | null): Position {
  if (ageMs <= GAP.startMs) return { kind: 'live' };
  if (ageMs > GAP.stopMs) return { kind: 'lost', ageMs };
  const speed = last.speed ?? 0;
  if (speed < GAP.minSpeedMps) return { kind: 'estimated', ageMs, at: { lat: last.lat, lon: last.lon }, heading: last.heading };
  const travelled = (speed * ageMs) / 1000;
  if (route && route.length > 1) {
    const { alongM, offM } = progressOnLine(route, last);
    if (offM < GAP.onRouteM && lineLength(route) - alongM > 1000) {
      const at = pointAlong(route, alongM + travelled);
      if (at) return { kind: 'estimated', ageMs, at: { lat: at.lat, lon: at.lon }, heading: at.heading };
    }
  }
  if (last.heading === null) return { kind: 'estimated', ageMs, at: { lat: last.lat, lon: last.lon }, heading: null };
  return { kind: 'estimated', ageMs, at: destination(last, last.heading, travelled), heading: last.heading };
}

export function gapLabel(p: Position): string | null {
  if (p.kind === 'live') return null;
  const age = p.ageMs < 60_000 ? `${Math.floor(p.ageMs / 1000)} s` : `${Math.floor(p.ageMs / 60_000)} min`;
  return p.kind === 'estimated' ? `Estimated - no GPS for ${age}` : `Last known position - no GPS for ${age}`;
}
