// What a photo stamp says. Values that are not known are left out, never invented.
import { localDate, localTime } from './time';
import { altitude, coordinates, heading, speed, type Shown, type UnitSystem } from './units';
import type { Point } from './model';

export interface StampPlace {
  /** Three letters. */
  code: string;
  name: string;
  airport: boolean;
}
export interface StampInput {
  /** Moment of the photo. */
  t: number;
  zone: string;
  /** The real position closest to it. */
  point: Pick<Point, 't' | 'lat' | 'lon' | 'altMsl' | 'speed' | 'heading'> | null;
  place: string | null;
  from: StampPlace | null;
  to: StampPlace | null;
  journey: string | null;
}
export type StampKey = 'altitude' | 'speed' | 'place' | 'coordinates' | 'heading' | 'date' | 'route' | 'journey';
export interface StampData {
  altitude: Shown | null;
  speed: Shown | null;
  heading: Shown | null;
  headingDeg: number | null;
  place: string | null;
  coordinates: string | null;
  date: string | null;
  time: string | null;
  from: StampPlace | null;
  to: StampPlace | null;
  journey: string | null;
  /** "2 min ago", when the position is older than 30 seconds. */
  age: string | null;
}
export const FRESH_MS = 30_000;
/** Older than this, a position says nothing about the photo. */
export const USELESS_MS = 60 * 60_000;

export function ageText(ms: number): string | null {
  if (ms <= FRESH_MS) return null;
  return ms < 90_000 ? '1 min ago' : `${Math.round(ms / 60_000)} min ago`;
}

export function stampData(i: StampInput, fields: readonly StampKey[], u: UnitSystem): StampData {
  const on = (k: StampKey) => fields.includes(k);
  const ms = i.point ? Math.abs(i.t - i.point.t) : Infinity;
  const p = ms <= USELESS_MS ? i.point : null;
  const uses = p !== null && (['altitude', 'speed', 'coordinates', 'heading', 'place'] as const).some(on);
  return {
    altitude: on('altitude') && p?.altMsl != null ? altitude(p.altMsl, u) : null,
    speed: on('speed') && p?.speed != null ? speed(p.speed, u) : null,
    heading: on('heading') && p?.heading != null ? heading(p.heading) : null,
    headingDeg: on('heading') ? (p?.heading ?? null) : null,
    place: on('place') && p ? i.place : null,
    coordinates: on('coordinates') && p ? coordinates(p.lat, p.lon) : null,
    date: on('date') ? localDate(i.t, i.zone) : null,
    time: on('date') ? localTime(i.t, i.zone) : null,
    from: on('route') && i.to ? i.from : null,
    to: on('route') ? i.to : null,
    journey: on('journey') ? i.journey : null,
    age: uses ? ageText(ms) : null,
  };
}

/** The point nearest in time. Points are in order. */
export function nearestPoint<T extends { t: number }>(points: readonly T[], t: number): T | null {
  let best: T | null = null;
  for (const p of points) if (!best || Math.abs(p.t - t) <= Math.abs(best.t - t)) best = p;
  return best;
}
