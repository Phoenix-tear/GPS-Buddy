// Smooth movement between GPS positions. It runs about one position behind, so it never has to guess.
import { angleDiff, distance, intermediate, lerpAngle, type LatLon } from './geo';
import { FLAG, type Point } from './model';

export interface MotionState extends LatLon {
  altM: number;
  /** Null until the vehicle has moved once. */
  heading: number | null;
  speed: number;
  /** Data time of this moment. */
  mono: number;
  pitchDeg: number;
  rollDeg: number;
  moving: boolean;
}

const G = 9.81;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class Motion {
  private points: Point[] = [];
  private from = 0;
  private to = 0;
  private startedAt = 0;
  private lastPushAt = 0;
  private intervalMs = 1000;
  private roll = 0;
  private pitch = 0;
  private lastFrame = 0;

  /** isPlane: only planes bank and pitch. */
  constructor(private readonly isPlane: boolean) {}

  /** now is the time on the screen in milliseconds, for example performance.now(). */
  push(p: Point, now: number): void {
    const last = this.points.at(-1);
    if (!last) {
      this.points = [p];
      this.from = this.to = p.mono;
      this.startedAt = this.lastPushAt = now;
      return;
    }
    if (p.mono <= last.mono) return;
    const wall = now - this.lastPushAt;
    this.lastPushAt = now;
    // Positions that arrive together count as one step.
    if (wall > 20) this.intervalMs = clamp(this.intervalMs * 0.6 + wall * 0.4, 100, 6000);
    this.from = this.headAt(now);
    this.to = p.mono;
    this.startedAt = now;
    this.points.push(p);
    // After a gap or pause there is nothing real between the two positions. Jump instead of inventing a way.
    if ((p.flags & (FLAG.AFTER_GAP | FLAG.AFTER_PAUSE)) !== 0) this.from = p.mono;
    while (this.points.length > 2 && this.points[1]!.mono <= this.from) this.points.shift();
  }

  get latest(): Point | null {
    return this.points.at(-1) ?? null;
  }

  private headAt(now: number): number {
    const t = clamp((now - this.startedAt) / (this.intervalMs * 1.15), 0, 1);
    return this.from + (this.to - this.from) * t;
  }

  at(now: number): MotionState | null {
    const last = this.points.at(-1);
    if (!last) return null;
    const mono = this.headAt(now);
    let i = this.points.length - 1;
    while (i > 0 && this.points[i - 1]!.mono > mono) i--;
    const b = this.points[i]!;
    const a = b.mono > mono && i > 0 ? this.points[i - 1]! : b;
    const t = b.mono > a.mono ? (mono - a.mono) / (b.mono - a.mono) : 1;
    const place = a === b ? b : intermediate(a, b, t);
    const altA = a.altMsl ?? a.altRaw ?? 0;
    const altB = b.altMsl ?? b.altRaw ?? altA;
    const heading = a.heading === null || b.heading === null ? b.heading : lerpAngle(a.heading, b.heading, t);
    const speed = (a.speed ?? 0) * (1 - t) + (b.speed ?? 0) * t;
    const seconds = (b.mono - a.mono) / 1000;
    let roll = 0;
    let pitch = 0;
    if (this.isPlane && seconds > 0 && speed > 40) {
      const turn = a.heading === null || b.heading === null ? 0 : (angleDiff(a.heading, b.heading) / seconds) * (Math.PI / 180);
      roll = clamp((Math.atan((speed * turn) / G) * 180) / Math.PI, -32, 32);
      if (Math.abs(roll) < 2.5) roll = 0;
      const flat = distance(a, b);
      pitch = clamp((Math.atan2(altB - altA, Math.max(flat, 1)) * 180) / Math.PI, -12, 18) + 1.5;
    }
    const dt = this.lastFrame ? clamp(now - this.lastFrame, 0, 500) : 500;
    this.lastFrame = now;
    const ease = 1 - Math.exp(-dt / 700);
    this.roll += (roll - this.roll) * ease;
    this.pitch += (pitch - this.pitch) * ease;
    return { lat: place.lat, lon: place.lon, altM: altA + (altB - altA) * t, heading, speed, mono, pitchDeg: this.pitch, rollDeg: this.roll, moving: speed > 0.5 || Math.abs(this.roll - roll) > 0.1 };
  }
}
