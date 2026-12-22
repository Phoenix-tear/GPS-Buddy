import type { Point } from './model';

/** Finds take-off and landing from speed and altitude. The Kotlin twin is FlightPhase.kt. */
export class FlightPhase {
  private ground: number | null = null;
  private flying = false;

  add(p: Point): 'takeoff' | 'landing' | null {
    const speed = p.speed;
    if (speed === null || p.altMsl === null) return null;
    if (!this.flying) {
      if (speed < 30) this.ground = p.altMsl;
      // Without a start on the ground the recording began in the air, and there is no take-off to mark.
      if (speed > 65 && this.ground !== null && p.altMsl > this.ground + 60) {
        this.flying = true;
        return 'takeoff';
      }
      if (speed > 120) this.flying = true;
      return null;
    }
    if (speed < 30) {
      this.flying = false;
      this.ground = p.altMsl;
      return 'landing';
    }
    return null;
  }
}
