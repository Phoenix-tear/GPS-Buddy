// Colour scale of the trail, for altitude or speed.
import type { Mode } from './model';

export const RAMP = ['#3d8bff', '#23c9d8', '#5fe08a', '#ffd84d', '#ff6a3d'] as const;
export type ColorBy = 'altitude' | 'speed';

export function rampColor(value: number): string {
  const v = Math.max(0, Math.min(1, value)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(v));
  const mix = (at: number) => {
    const a = parseInt(RAMP[i]!.slice(at, at + 2), 16);
    const b = parseInt(RAMP[i + 1]!.slice(at, at + 2), 16);
    return Math.round(a + (b - a) * (v - i)).toString(16).padStart(2, '0');
  };
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

/** The end of the scale in m or m/s. The start is always 0. */
export function scaleMax(mode: Mode, by: ColorBy): number {
  if (by === 'altitude') return mode === 'plane' ? 12_000 : mode === 'ship' ? 100 : 5000;
  return { plane: 270, car: 33, train: 45, ship: 14, bike: 12, walk: 2.5 }[mode];
}

export function colorValue(p: { altMsl: number | null; altRaw: number | null; speed: number | null }, mode: Mode, by: ColorBy): number {
  const v = by === 'altitude' ? (p.altMsl ?? p.altRaw ?? 0) : (p.speed ?? 0);
  return Math.max(0, Math.min(1, v / scaleMax(mode, by)));
}
