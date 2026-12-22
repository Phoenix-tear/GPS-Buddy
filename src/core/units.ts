// Everything is stored in SI units. These functions convert only for showing.
export type UnitSystem = 'metric' | 'imperial' | 'aviation';

export interface Shown {
  value: string;
  unit: string;
}

export const NO_VALUE = '–';
const FT = 0.3048;
const MILE = 1609.344;
const NM = 1852;

export function groupDigits(n: number): string {
  const rounded = Math.round(n);
  const s = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+$)/g, ',');
  return rounded < 0 ? `−${s}` : s;
}

const missing = (v: number | null | undefined): v is null | undefined => v === null || v === undefined || !Number.isFinite(v);

export function altitude(m: number | null | undefined, u: UnitSystem): Shown {
  const unit = u === 'metric' ? 'm' : 'ft';
  if (missing(m)) return { value: NO_VALUE, unit };
  return { value: groupDigits(u === 'metric' ? m : m / FT), unit };
}

export function speed(mps: number | null | undefined, u: UnitSystem): Shown {
  const unit = { metric: 'km/h', imperial: 'mph', aviation: 'kt' }[u];
  if (missing(mps)) return { value: NO_VALUE, unit };
  const v = { metric: mps * 3.6, imperial: (mps * 3600) / MILE, aviation: (mps * 3600) / NM }[u];
  return { value: groupDigits(v), unit };
}

export function distanceText(m: number | null | undefined, u: UnitSystem): Shown {
  const unit = { metric: 'km', imperial: 'mi', aviation: 'NM' }[u];
  if (missing(m)) return { value: NO_VALUE, unit };
  if (u === 'metric' && Math.abs(m) < 1000) return { value: groupDigits(m), unit: 'm' };
  const v = m / { metric: 1000, imperial: MILE, aviation: NM }[u];
  return { value: Math.abs(v) < 99.95 ? v.toFixed(1) : groupDigits(v), unit };
}

export function verticalRate(mps: number | null | undefined, u: UnitSystem): Shown {
  const unit = u === 'metric' ? 'm/s' : 'ft/min';
  if (missing(mps)) return { value: NO_VALUE, unit };
  if (u === 'metric') {
    const r = Math.round(mps * 10) / 10;
    return { value: r === 0 ? '0.0' : `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}`, unit };
  }
  const r = Math.round((mps / FT) * 6) * 10;
  return { value: r === 0 ? '0' : `${r > 0 ? '+' : ''}${groupDigits(r)}`, unit };
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function heading(deg: number | null | undefined): Shown {
  if (missing(deg)) return { value: NO_VALUE, unit: '' };
  const h = ((Math.round(deg) % 360) + 360) % 360;
  return { value: `${h.toString().padStart(3, '0')}°`, unit: COMPASS[Math.round(h / 45) % 8]! };
}

/** 3:07:09 or 07:09 */
export function clock(ms: number | null | undefined): string {
  if (missing(ms)) return NO_VALUE;
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => n.toString().padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h > 0 ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** "2 h 5 min", "12 min", "40 s" */
export function durationText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  return min % 60 === 0 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

export function coordinates(lat: number, lon: number): string {
  const part = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(4)}° ${v >= 0 ? pos : neg}`;
  return `${part(lat, 'N', 'S')}, ${part(lon, 'E', 'W')}`;
}

export function bytes(n: number): string {
  if (n < 1000) return `${Math.round(n)} B`;
  if (n < 1e6) return `${Math.round(n / 1000)} kB`;
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
  return `${(n / 1e9).toFixed(1)} GB`;
}

/** Standard atmosphere: the altitude at which the outside air has this pressure. */
export function pressureAltitude(hpa: number): number {
  return 44_330.77 * (1 - (hpa / 1013.25) ** 0.190263);
}
