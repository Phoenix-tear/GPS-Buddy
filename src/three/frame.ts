// The map draws the planet as a sphere with radius 1. These helpers place things on it in metres.
// All matrices are multiplied in 64 bits on the CPU, and only the small result goes to the graphics card.
// That is what keeps the plane and the trail from shaking.
import { EARTH_RADIUS_M } from '../core/geo';

export type Mat4 = Float64Array;
export type Vec3 = [number, number, number];
const RAD = Math.PI / 180;

/** Direction from the centre of the planet to a place, in the map's axes. */
export function upAt(lat: number, lon: number): Vec3 {
  const c = Math.cos(lat * RAD);
  return [Math.sin(lon * RAD) * c, Math.sin(lat * RAD), Math.cos(lon * RAD) * c];
}

/** Position in metres from the centre of the planet. */
export function toSphere(lat: number, lon: number, altM: number): Vec3 {
  const u = upAt(lat, lon);
  const r = EARTH_RADIUS_M + altM;
  return [u[0] * r, u[1] * r, u[2] * r];
}

/** Matrix from local metres (x east, y north, z up) at a place to the map's unit sphere. Column order, like WebGL. */
export function localToSphere(lat: number, lon: number, altM: number): Mat4 {
  const s = 1 / EARTH_RADIUS_M;
  const u = upAt(lat, lon);
  const e: Vec3 = [Math.cos(lon * RAD), 0, -Math.sin(lon * RAD)];
  const n: Vec3 = [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]];
  const r = 1 + altM * s;
  return Float64Array.of(e[0] * s, e[1] * s, e[2] * s, 0, n[0] * s, n[1] * s, n[2] * s, 0, u[0] * s, u[1] * s, u[2] * s, 0, u[0] * r, u[1] * r, u[2] * r, 1);
}

/** Matrix from metres around an origin (with the map's axes) to the unit sphere. */
export function originToSphere(o: Vec3): Mat4 {
  const s = 1 / EARTH_RADIUS_M;
  return Float64Array.of(s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, o[0] * s, o[1] * s, o[2] * s, 1);
}

export function multiply(a: ArrayLike<number>, b: ArrayLike<number>): Mat4 {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += a[k * 4 + r]! * b[c * 4 + k]!;
    out[c * 4 + r] = v;
  }
  return out;
}

export function transform(m: ArrayLike<number>, x: number, y: number, z: number): [number, number, number, number] {
  const row = (r: number) => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!;
  return [row(0), row(1), row(2), row(3)];
}

/** How many screen pixels one metre covers at the origin of a local matrix. Zero when it is behind the camera. */
export function pixelsPerMetre(clip: Mat4, width: number, height: number): number {
  const o = transform(clip, 0, 0, 0);
  if (o[3] <= 0) return 0;
  let best = 0;
  for (const [x, y, z] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
    const p = transform(clip, x, y, z);
    best = Math.max(best, Math.hypot((p[0] / p[3] - o[0] / o[3]) * width, (p[1] / p[3] - o[1] / o[3]) * height) / 2);
  }
  return best;
}
