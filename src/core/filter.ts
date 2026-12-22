// Decides which positions are kept. The Kotlin twin is FixFilter.kt. Both are tested with tests/vectors/filter.json.
import { bearing, distance } from './geo';
import { FLAG, type Point, type RawFix } from './model';

export const FILTER = {
  maxSpeedMps: 1500 / 3.6,
  uselessAccuracyM: 500,
  moderateAccuracyM: 50,
  gapMs: 15_000,
  /** Below this speed the heading is random. */
  minHeadingSpeedMps: 0.8,
  /** After this many rejected jumps in a row that agree with each other, the old position was the wrong one. */
  acceptJumpAfter: 5,
  maxClimbMps: 120,
} as const;

export type Rejection = 'invalid' | 'accuracy' | 'time' | 'jump';
export type FilterResult = { point: Point; gapFrom: Point | null } | { rejected: Rejection };

const finite = (v: number | null): v is number => v !== null && Number.isFinite(v);

export class FixFilter {
  private last: Point | null = null;
  private jumped: RawFix | null = null;
  private jumps = 0;
  private paused = false;

  /** Continues after a restart of the app from the last stored point. */
  constructor(last: Point | null = null) {
    this.last = last;
  }

  /** Call when recording continues after a pause. */
  markPause(): void {
    this.paused = true;
  }

  push(raw: RawFix): FilterResult {
    if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lon) || Math.abs(raw.lat) > 90 || Math.abs(raw.lon) > 180) return { rejected: 'invalid' };
    if (raw.lat === 0 && raw.lon === 0) return { rejected: 'invalid' };
    if (finite(raw.hAcc) && raw.hAcc > FILTER.uselessAccuracyM) return { rejected: 'accuracy' };

    const last = this.last;
    let flags = 0;
    let speed = finite(raw.speed) && raw.speed >= 0 ? raw.speed : null;
    let heading = finite(raw.heading) ? raw.heading : null;
    let gapFrom: Point | null = null;

    if (last) {
      const dt = this.elapsed(last, raw);
      if (dt <= 0) return { rejected: 'time' };
      const d = distance(last, raw);
      const slack = (last.hAcc ?? 0) + (raw.hAcc ?? 0);
      if (Math.max(0, d - slack) / (dt / 1000) > FILTER.maxSpeedMps) {
        if (!this.jumpIsReal(raw)) return { rejected: 'jump' };
        flags |= FLAG.SUSPICIOUS;
      }
      if (this.paused) flags |= FLAG.AFTER_PAUSE;
      else if (dt > FILTER.gapMs) {
        flags |= FLAG.AFTER_GAP;
        gapFrom = last;
      }
      if (speed === null) {
        speed = d / (dt / 1000);
        flags |= FLAG.SPEED_CALCULATED;
      }
      if (heading === null && speed >= FILTER.minHeadingSpeedMps && d > 1) heading = bearing(last, raw);
      if (finite(raw.altRaw) && finite(last.altRaw) && Math.abs(raw.altRaw - last.altRaw) / (dt / 1000) > FILTER.maxClimbMps) flags |= FLAG.SUSPICIOUS;
    }
    if (speed !== null && speed > FILTER.maxSpeedMps) {
      speed = null;
      flags |= FLAG.SUSPICIOUS;
    }
    if (speed !== null && speed < FILTER.minHeadingSpeedMps) heading = last?.heading ?? null;
    if (finite(raw.hAcc) && raw.hAcc > FILTER.moderateAccuracyM) flags |= FLAG.INACCURATE;
    if (raw.altRaw !== null && raw.altMsl === null) flags |= FLAG.ALTITUDE_ELLIPSOID;

    const point: Point = { ...raw, speed, heading, flags };
    this.last = point;
    this.jumped = null;
    this.jumps = 0;
    this.paused = false;
    return { point, gapFrom };
  }

  /** The monotonic clock restarts when the phone restarts. Then only the normal clock can be used. */
  private elapsed(a: RawFix, b: RawFix): number {
    const mono = b.mono - a.mono;
    return mono >= 0 ? mono : b.t - a.t;
  }

  private jumpIsReal(raw: RawFix): boolean {
    const prev = this.jumped;
    this.jumped = raw;
    if (prev) {
      const dt = this.elapsed(prev, raw) / 1000;
      const agrees = dt > 0 && Math.max(0, distance(prev, raw) - (prev.hAcc ?? 0) - (raw.hAcc ?? 0)) / dt <= FILTER.maxSpeedMps;
      this.jumps = agrees ? this.jumps + 1 : 1;
    } else this.jumps = 1;
    return this.jumps >= FILTER.acceptJumpAfter;
  }
}
