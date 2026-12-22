// Reads journeys through the plugin in pages, and gives them names and countries.
import { distance, type LatLon } from '../core/geo';
import type { Mode } from '../core/model';
import { recorder } from '../recorder';
import { fromRow, type Journey, type JourneyPatch, type Place, type PointQuery, type StoredPoint } from '../recorder/types';
import { loadWorld, type World } from './world';

export async function readPoints(q: PointQuery): Promise<StoredPoint[]> {
  const out: StoredPoint[] = [];
  let afterId = q.afterId ?? 0;
  for (;;) {
    const page = await recorder.getPoints({ ...q, afterId });
    for (const r of page.rows) out.push(fromRow(r));
    if (page.next === null) return out;
    afterId = page.next;
  }
}

const WORD: Record<Mode, string> = { plane: 'Flight', car: 'Drive', train: 'Train ride', ship: 'Boat trip', bike: 'Bike ride', walk: 'Walk' };

export function placeNear(world: World, p: LatLon, mode: Mode): Place | null {
  const airport = mode === 'plane' ? world.nearestAirport(p, 12_000) : null;
  if (airport) return airport;
  const c = world.nearestCity(p);
  return c && c.distanceM < 60_000 ? { name: c.name, country: c.country, lat: c.lat, lon: c.lon } : null;
}

/** "Delhi to Leh", "Walk near Pune", or only "Flight". */
export function automaticName(mode: Mode, from: Place | null, to: Place | null): string {
  if (from && to && from.name !== to.name) return `${from.name} to ${to.name}`;
  if (from ?? to) return `${WORD[mode]} near ${(from ?? to)!.name}`;
  return WORD[mode];
}

/** Countries in the order they were crossed, each once. */
export function countriesOf(world: World, points: readonly LatLon[]): string[] {
  const seen: string[] = [];
  let checked: LatLon | null = null;
  for (const p of points) {
    if (checked && distance(checked, p) < 5000) continue;
    checked = p;
    const c = world.countryAt(p)?.code;
    if (c && !seen.includes(c)) seen.push(c);
  }
  return seen;
}

/** Adds what is missing after a journey ended, also when it was stopped from the notification while the app was closed. */
export async function complete(j: Journey): Promise<Journey> {
  if (j.status !== 'finished' || (j.name && j.countries)) return j;
  const [world, points] = await Promise.all([loadWorld(), readPoints({ id: j.id, maxPoints: 3000 })]);
  const first = points[0];
  const last = points.at(-1);
  const from = first ? placeNear(world, first, j.mode) : j.origin;
  const to = last ? placeNear(world, last, j.mode) : null;
  const patch: JourneyPatch = { countries: countriesOf(world, points) };
  if (!j.name) patch.name = automaticName(j.mode, from, to);
  return (await recorder.updateJourney({ id: j.id, patch })).journey;
}

export async function listJourneys(): Promise<Journey[]> {
  const { journeys } = await recorder.listJourneys({ includeDemo: true });
  return Promise.all(journeys.map((j) => complete(j).catch(() => j)));
}
