import { distance } from './geo';
import { FILTER } from './filter';
import { FLAG, NO_RECORD, type Point } from './model';

export interface Stats {
  distanceM: number;
  /** From the first to the last point, without pauses. */
  durationMs: number;
  movingMs: number;
  maxAltM: number | null;
  minAltM: number | null;
  maxSpeedMps: number | null;
  /** Distance divided by moving time. */
  avgSpeedMps: number | null;
  /** Part of the time with GPS, 0 to 100. */
  coveragePct: number;
  points: number;
}

const MOVING_MPS = 0.5;

/** Adds points one at a time, so long journeys never have to be in memory completely. */
export class StatsBuilder {
  private prev: Point | null = null;
  private anchor: Point | null = null;
  private distanceM = 0;
  private durationMs = 0;
  private movingMs = 0;
  private gapMs = 0;
  private maxAlt: number | null = null;
  private minAlt: number | null = null;
  private maxSpeed: number | null = null;
  private count = 0;

  add(p: Point): void {
    this.count++;
    const prev = this.prev;
    if (prev && !(p.flags & FLAG.AFTER_PAUSE)) {
      const mono = p.mono - prev.mono;
      const dt = Math.max(0, mono >= 0 ? mono : p.t - prev.t);
      this.durationMs += dt;
      // The distance over a gap is the straight line between two real points. The estimate is not used.
      const gap = (p.flags & FLAG.AFTER_GAP) !== 0 || dt > FILTER.gapMs;
      if (gap) this.gapMs += dt;
      const anchor = this.anchor ?? prev;
      const step = distance(anchor, p);
      // Standing still, GPS wanders by some metres. Count distance only once it is larger than that error.
      const noise = Math.max(3, Math.min(30, ((anchor.hAcc ?? 5) + (p.hAcc ?? 5)) / 2));
      const moving = (p.speed ?? 0) >= MOVING_MPS || (gap && step > noise * 3);
      // A jump that turned out to be real means that the old position was wrong, so nobody travelled that distance.
      const impossible = dt > 0 && Math.max(0, step - (anchor.hAcc ?? 0) - (p.hAcc ?? 0)) / (dt / 1000) > FILTER.maxSpeedMps && (p.flags & FLAG.SUSPICIOUS) !== 0;
      if (impossible) this.anchor = p;
      else if (step >= noise) {
        this.distanceM += step;
        this.anchor = p;
      }
      if (moving) this.movingMs += dt;
    } else this.anchor = p;
    if (!(p.flags & NO_RECORD)) {
      const alt = p.altMsl;
      if (alt !== null) {
        this.maxAlt = this.maxAlt === null ? alt : Math.max(this.maxAlt, alt);
        this.minAlt = this.minAlt === null ? alt : Math.min(this.minAlt, alt);
      }
      if (p.speed !== null && !(p.flags & FLAG.SPEED_CALCULATED)) this.maxSpeed = this.maxSpeed === null ? p.speed : Math.max(this.maxSpeed, p.speed);
    }
    this.prev = p;
  }

  result(): Stats {
    return {
      distanceM: this.distanceM,
      durationMs: this.durationMs,
      movingMs: this.movingMs,
      maxAltM: this.maxAlt,
      minAltM: this.minAlt,
      maxSpeedMps: this.maxSpeed,
      avgSpeedMps: this.movingMs > 0 ? this.distanceM / (this.movingMs / 1000) : null,
      coveragePct: this.durationMs > 0 ? (100 * (this.durationMs - this.gapMs)) / this.durationMs : this.count > 0 ? 100 : 0,
      points: this.count,
    };
  }
}

export function computeStats(points: Iterable<Point>): Stats {
  const b = new StatsBuilder();
  for (const p of points) b.add(p);
  return b.result();
}
