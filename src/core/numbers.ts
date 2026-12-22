// The numbers on the live screen that are calculated from points.
import { distance, lineLength, progressOnLine, type LatLon } from './geo';
import { FLAG, type Point } from './model';

/** Climb or descent in m/s over about the last 20 seconds, so GPS noise does not make it jump. */
export function climbRate(points: readonly Point[]): number | null {
  const last = points.at(-1);
  if (!last) return null;
  const recent = points.filter((p) => last.mono - p.mono <= 20_000 && p.altMsl !== null);
  if (recent.length < 3 || recent.some((p, i) => i > 0 && (p.flags & (FLAG.AFTER_GAP | FLAG.AFTER_PAUSE)) !== 0)) return null;
  const t = recent.map((p) => (p.mono - last.mono) / 1000);
  if (t.at(-1)! - t[0]! < 4) return null;
  const mt = t.reduce((a, b) => a + b, 0) / t.length;
  const ma = recent.reduce((n, p) => n + p.altMsl!, 0) / recent.length;
  let up = 0;
  let down = 0;
  recent.forEach((p, i) => {
    up += (t[i]! - mt) * (p.altMsl! - ma);
    down += (t[i]! - mt) ** 2;
  });
  return up / down;
}

export function distanceLeft(p: LatLon, destination: LatLon, route: readonly LatLon[] | null): number {
  if (route && route.length > 1) {
    const { alongM, offM } = progressOnLine(route, p);
    if (offM < 80_000) return Math.max(0, lineLength(route) - alongM) + offM * 0.2;
  }
  return distance(p, destination);
}

/** Null while standing or when the time left would not be believable. */
export function secondsLeft(leftM: number, speeds: readonly (number | null)[], plane = false): number | null {
  const known = speeds.filter((s): s is number => s !== null);
  if (known.length === 0) return null;
  const mean = known.reduce((a, b) => a + b, 0) / known.length;
  if (mean < 0.8) return null;
  const s = plane ? flightSeconds(leftM, mean) : leftM / mean;
  if (s === null) return null;
  return s < 3 * 86_400 ? s : null;
}

/** The speed of the moment is misleading in climb, so the way before the approach is counted at cruise speed or faster. Unknown while on the ground. */
function flightSeconds(leftM: number, speed: number): number | null {
  if (speed < 55) return null;
  const far = Math.max(0, leftM - APPROACH_M);
  return far / Math.max(speed, CRUISE_MPS) + (leftM - far) / (far > 0 ? APPROACH_MPS : speed);
}
const CRUISE_MPS = 215;
const APPROACH_MPS = 120;
const APPROACH_M = 100_000;

export type Quality = 'none' | 'weak' | 'fair' | 'good';
export function gpsQuality(p: Point | null, ageMs: number): Quality {
  if (!p || ageMs > 15_000) return 'none';
  const acc = p.hAcc ?? 30;
  if (acc > 50) return 'weak';
  return acc > 18 || (p.sats !== null && p.sats < 6) ? 'fair' : 'good';
}
export const QUALITY_TEXT: Record<Quality, string> = { none: 'No signal', weak: 'Weak', fair: 'Fair', good: 'Good' };

/** Leaves out points that would not be visible: closer than minM and in the same direction. */
export class Thinner {
  private last: Point | null = null;
  constructor(private readonly minM: number) {}
  keep(p: Point): boolean {
    const a = this.last;
    const jump = (p.flags & (FLAG.AFTER_GAP | FLAG.AFTER_PAUSE)) !== 0;
    if (a && !jump) {
      const d = distance(a, p);
      const turned = a.heading !== null && p.heading !== null && Math.abs(((p.heading - a.heading + 540) % 360) - 180) > 4;
      const climbed = Math.abs((p.altMsl ?? 0) - (a.altMsl ?? 0)) > this.minM / 4;
      if (d < this.minM / 6 || (d < this.minM && !turned && !climbed)) return false;
    }
    this.last = p;
    return true;
  }
}
