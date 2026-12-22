// What to show while there is no GPS. Estimates are only drawn. They are never stored.
import { bearing, destination, distance, lineLength, pointAlong, progressOnLine, type LatLon } from './geo';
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
      if (at) {
        // Planes rarely fly exactly on the planned line. The distance to it gets smaller on the way instead of jumping.
        const foot = pointAlong(route, alongM);
        const aside = foot ? distance(foot, last) : 0;
        const rest = aside * Math.max(0, 1 - travelled / (aside * 10 + 1));
        const shown = foot && rest > 1 ? destination(at, bearing(foot, last), rest) : at;
        return { kind: 'estimated', ageMs, at: { lat: shown.lat, lon: shown.lon }, heading: at.heading };
      }
    }
  }
  if (last.heading === null) return { kind: 'estimated', ageMs, at: { lat: last.lat, lon: last.lon }, heading: null };
  return { kind: 'estimated', ageMs, at: destination(last, last.heading, travelled), heading: last.heading };
}

/**
 * How long a journey has been running, measured with the monotonic clock of the positions. The phone's own clock may be set
 * to another time during a flight. `waitedMs` is the time from Start to the first position.
 */
export function runningMs(first: { mono: number }, last: { mono: number }, ageMs: number, waitedMs: number): number {
  // More than an hour of waiting means that the phone's clock was wrong at the start.
  const waited = waitedMs >= 0 && waitedMs <= 3_600_000 ? waitedMs : 0;
  return Math.max(0, last.mono - first.mono) + Math.max(0, ageMs) + waited;
}

export function gapLabel(p: Position): string | null {
  if (p.kind === 'live') return null;
  const age = p.ageMs < 60_000 ? `${Math.floor(p.ageMs / 1000)} s` : `${Math.floor(p.ageMs / 60_000)} min`;
  return p.kind === 'estimated' ? `Estimated - no GPS for ${age}` : `Last known position - no GPS for ${age}`;
}
