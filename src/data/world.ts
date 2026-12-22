// Countries, cities and airports that come with the app. Works without internet.
import { distance, type LatLon } from '../core/geo';
import type { Place } from '../recorder/types';

type AirportRow = [iata: string, name: string, city: string, country: string, lat: number, lon: number, elevation: number | null, size: number];
type CityRow = [name: string, country: string, lat: number, lon: number, population: number, rank: number];
export interface CountryShape {
  code: string;
  name: string;
  /** For each area its rings (first the outline, then holes) as longitude, latitude, longitude, latitude, ... */
  polys: number[][][];
}

export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

interface Entry {
  place: Place;
  detail: string;
  words: string;
  weight: number;
}
export interface SearchResult {
  place: Place;
  detail: string;
}

export class World {
  private readonly entries: Entry[];
  private readonly names: Map<string, string>;
  private readonly boxes: { shape: CountryShape; box: [number, number, number, number]; rings: number[][] }[];
  private readonly grid = new Map<number, CityRow[]>();
  private last: CountryShape | null = null;

  constructor(readonly airports: AirportRow[], readonly cities: CityRow[], readonly countries: CountryShape[]) {
    this.names = new Map(countries.map((c) => [c.code, c.name]));
    this.entries = [
      ...airports.map(([iata, name, city, country, lat, lon, , size]): Entry => ({
        place: { name: city || name, iata, country, lat, lon }, detail: [name, this.names.get(country)].filter(Boolean).join(', '),
        words: ` ${iata.toLowerCase()} ${normalizeText(`${city} ${name}`)}`, weight: size * 3,
      })),
      ...cities.map(([name, country, lat, lon, population]): Entry => ({
        place: { name, country, lat, lon }, detail: this.names.get(country) ?? '', words: ` ${normalizeText(name)}`, weight: Math.log10(Math.max(10, population)),
      })),
    ];
    this.boxes = countries.flatMap((shape) => shape.polys.map((rings) => {
      const ring = rings[0]!;
      const box: [number, number, number, number] = [180, 90, -180, -90];
      for (let i = 0; i < ring.length; i += 2) {
        box[0] = Math.min(box[0], ring[i]!);
        box[1] = Math.min(box[1], ring[i + 1]!);
        box[2] = Math.max(box[2], ring[i]!);
        box[3] = Math.max(box[3], ring[i + 1]!);
      }
      return { shape, box, rings };
    }));
    for (const c of cities) {
      const k = cell(c[2], c[3]);
      const list = this.grid.get(k);
      if (list) list.push(c);
      else this.grid.set(k, [c]);
    }
  }

  countryName(code: string): string {
    return this.names.get(code) ?? code;
  }

  search(text: string, limit = 12): SearchResult[] {
    const q = normalizeText(text);
    if (!q) return [];
    const parts = q.split(' ');
    const scored: { e: Entry; score: number }[] = [];
    for (const e of this.entries) {
      if (!parts.every((p) => e.words.includes(` ${p}`))) continue;
      let score = e.weight;
      if (e.place.iata?.toLowerCase() === q) score += 100;
      if (e.words.startsWith(` ${q}`) || normalizeText(e.place.name) === q) score += 10;
      if (normalizeText(e.place.name) === q) score += 10;
      scored.push({ e, score });
    }
    return scored.sort((a, b) => b.score - a.score).slice(0, limit).map(({ e }) => ({ place: e.place, detail: e.detail }));
  }

  /** Null over the open sea. */
  countryAt(p: LatLon): CountryShape | null {
    if (this.last && this.boxes.some((b) => b.shape === this.last && inside(p, b))) return this.last;
    this.last = this.boxes.find((b) => inside(p, b))?.shape ?? null;
    return this.last;
  }

  nearestCity(p: LatLon, minPopulation = 0): { name: string; country: string; lat: number; lon: number; distanceM: number } | null {
    let best: CityRow | null = null;
    let bestM = Infinity;
    for (let r = 0; r <= 8; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          for (const c of this.grid.get(cell(p.lat + dy * CELL, p.lon + dx * CELL)) ?? []) {
            if (c[4] < minPopulation) continue;
            const d = distance(p, { lat: c[2], lon: c[3] });
            if (d < bestM) {
              bestM = d;
              best = c;
            }
          }
        }
      }
      // One more ring after the first hit, because a neighbour cell can be closer.
      if (best && r > 0 && bestM < r * CELL * 111_000 * Math.cos((Math.min(85, Math.abs(p.lat) + r * CELL) * Math.PI) / 180)) break;
    }
    return best && { name: best[0], country: best[1], lat: best[2], lon: best[3], distanceM: bestM };
  }

  nearestAirport(p: LatLon, withinM: number): Place | null {
    let best: Place | null = null;
    let bestM = withinM;
    for (const [iata, name, city, country, lat, lon] of this.airports) {
      if (Math.abs(lat - p.lat) > 1) continue;
      const d = distance(p, { lat, lon });
      if (d < bestM) {
        bestM = d;
        best = { name: city || name, iata, country, lat, lon };
      }
    }
    return best;
  }
}

const CELL = 2;
const cell = (lat: number, lon: number) => Math.floor((lat + 90) / CELL) * 1000 + Math.floor((((lon + 180) % 360) + 360) % 360 / CELL);

function inside(p: LatLon, { box, rings }: { box: [number, number, number, number]; rings: number[][] }): boolean {
  if (p.lon < box[0] || p.lon > box[2] || p.lat < box[1] || p.lat > box[3]) return false;
  // Odd number of crossings over all rings: inside, and not in a hole.
  let odd = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const yi = ring[i + 1]!;
      const yj = ring[j + 1]!;
      if (yi > p.lat !== yj > p.lat && p.lon < ((ring[j]! - ring[i]!) * (p.lat - yi)) / (yj - yi) + ring[i]!) odd = !odd;
    }
  }
  return odd;
}

let loading: Promise<World> | null = null;
export function loadWorld(): Promise<World> {
  loading ??= (async () => {
    const get = async <T>(name: string) => (await (await fetch(`./world/${name}.json`)).json()) as T;
    const [places, countries] = await Promise.all([get<{ airports: AirportRow[]; cities: CityRow[] }>('places'), get<CountryShape[]>('countries')]);
    return new World(places.airports, places.cities, countries);
  })();
  loading.catch(() => (loading = null));
  return loading;
}
