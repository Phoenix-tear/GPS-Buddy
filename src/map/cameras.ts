// Where the camera is for each view. Pure functions, so they can be tested without a map.
import { destination, lerpAngle, normalizeHeading, type LatLon } from '../core/geo';
import type { Mode } from '../core/model';

export type CameraMode = 'chase' | 'top' | 'pilot' | 'free';

export interface Frame extends LatLon {
  /** Above sea level, without exaggeration. */
  altM: number;
  heading: number;
  pitchDeg: number;
  rollDeg: number;
}
export interface Wishes {
  /** From two-finger gestures: zoom steps and turned angle. */
  zoom: number;
  bearing: number;
}
export interface CameraState {
  center: LatLon;
  zoom: number;
  pitch: number;
  bearing: number;
  elevation: number;
}

/** Closer to the ground the camera comes nearer, so take-off and landing are worth watching. */
export function chaseZoom(mode: Mode, aboveGroundM: number): number {
  if (mode === 'plane') return 14.2 - 3.6 * Math.sqrt(Math.min(1, Math.max(0, aboveGroundM) / 9000));
  return { car: 15.2, train: 15, ship: 13.4, bike: 16, walk: 16.6 }[mode];
}
const PITCH: Record<Mode, number> = { plane: 68, car: 60, train: 60, ship: 66, bike: 60, walk: 58 };
const TOP_ZOOM: Record<Mode, number> = { plane: 8, car: 13.5, train: 12.5, ship: 10, bike: 14.5, walk: 15.5 };

/** MapLibre's camera is 1.5 screen heights away from the centre (36.87 degrees field of view). */
export function cameraDistance(zoom: number, lat: number, heightPx: number): number {
  return (1.5 * heightPx * 40_075_016.7 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
}
export function cameraPosition(c: CameraState, heightPx: number): LatLon & { altM: number } {
  const d = cameraDistance(c.zoom, c.center.lat, heightPx);
  const p = (c.pitch * Math.PI) / 180;
  return { ...destination(c.center, c.bearing + 180, d * Math.sin(p)), altM: c.elevation + d * Math.cos(p) };
}

export function followCamera(view: 'chase' | 'top', mode: Mode, f: Frame, groundM: number, exaggeration: number, wish: Wishes, bearing: number): CameraState {
  const center = { lat: f.lat, lon: f.lon };
  const elevation = Math.max(f.altM * exaggeration, 0);
  if (view === 'top') return { center, zoom: limit(TOP_ZOOM[mode] + wish.zoom, 1, 17), pitch: 0, bearing: normalizeHeading(wish.bearing), elevation: 0 };
  return { center, zoom: limit(chaseZoom(mode, f.altM - groundM) + wish.zoom, 2, 17.5), pitch: PITCH[mode], bearing: normalizeHeading(bearing + wish.bearing), elevation };
}

/** Keeps the camera above mountains: looks more from above when a hill is in the way. */
export function avoidGround(c: CameraState, heightPx: number, ground: (p: LatLon) => number | null): CameraState {
  let pitch = c.pitch;
  while (pitch > 20) {
    const at = cameraPosition({ ...c, pitch }, heightPx);
    const g = ground(at);
    const margin = cameraDistance(c.zoom, c.center.lat, heightPx) * 0.12;
    if (g === null || at.altM > g + margin) break;
    pitch -= 4;
  }
  return pitch === c.pitch ? c : { ...c, pitch };
}

const limit = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Follows a value without jumping. seconds is the time it needs to cover most of the way. */
export class Smooth {
  value: number | null = null;
  constructor(private readonly seconds: number, private readonly angle = false) {}
  to(target: number, dtMs: number): number {
    if (this.value === null) return (this.value = target);
    const t = 1 - Math.exp(-dtMs / 1000 / this.seconds);
    this.value = this.angle ? normalizeHeading(lerpAngle(this.value, target, t)) : this.value + (target - this.value) * t;
    return this.value;
  }
  reset(): void {
    this.value = null;
  }
}
