// Simulated journeys. They only make raw GPS positions. Everything after that is the real app.
import { angleDiff, bearing, destination, distance, greatCircleLine, lineLength, normalizeHeading, type LatLon } from '../core/geo';
import type { Mode, RawFix } from '../core/model';
import type { Place } from '../recorder/types';
import routes from './routes.json';

export interface DemoInfo {
  id: string;
  title: string;
  subtitle: string;
  mode: Mode;
  origin: Place;
  destination: Place;
  zone: string;
  /** Suggested speed, so that a demo takes one to ten minutes. */
  speed: 1 | 10 | 60;
}

const DEL: Place = { name: 'Delhi', iata: 'DEL', country: 'IN', lat: 28.5556, lon: 77.0952 };
const IXL: Place = { name: 'Leh', iata: 'IXL', country: 'IN', lat: 34.1359, lon: 77.5465 };
const BOM: Place = { name: 'Mumbai', iata: 'BOM', country: 'IN', lat: 19.0887, lon: 72.8679 };
const LHR: Place = { name: 'London', iata: 'LHR', country: 'GB', lat: 51.4707, lon: -0.4599 };

export const DEMOS: readonly DemoInfo[] = [
  { id: 'del-ixl', title: 'Delhi to Leh', subtitle: 'Flight over the Himalayas', mode: 'plane', origin: DEL, destination: IXL, zone: 'Asia/Kolkata', speed: 60 },
  { id: 'bom-lhr', title: 'Mumbai to London', subtitle: 'Long flight', mode: 'plane', origin: BOM, destination: LHR, zone: 'Asia/Kolkata', speed: 60 },
  { id: 'manali-keylong', title: 'Manali to Keylong', subtitle: 'Mountain road by car', mode: 'car', origin: { name: 'Manali', country: 'IN', lat: 32.2432, lon: 77.1892 }, destination: { name: 'Keylong', country: 'IN', lat: 32.5711, lon: 77.0322 }, zone: 'Asia/Kolkata', speed: 60 },
  { id: 'kalka-shimla', title: 'Kalka to Shimla', subtitle: 'Mountain railway', mode: 'train', origin: { name: 'Kalka', country: 'IN', lat: 30.8405, lon: 76.939 }, destination: { name: 'Shimla', country: 'IN', lat: 31.1025, lon: 77.1593 }, zone: 'Asia/Kolkata', speed: 60 },
  { id: 'mumbai-goa', title: 'Mumbai to Goa', subtitle: 'Ship along the coast', mode: 'ship', origin: { name: 'Mumbai', country: 'IN', lat: 18.95, lon: 72.86 }, destination: { name: 'Goa', country: 'IN', lat: 15.41, lon: 73.79 }, zone: 'Asia/Kolkata', speed: 60 },
];

/** True movement, one sample per second. */
export interface Track {
  /** lat, lon, altitude above sea level, speed, heading */
  samples: Float64Array;
  seconds: number;
  gaps: readonly (readonly [from: number, to: number])[];
  cabin: boolean;
}

const WIDTH = 5;

interface Flight {
  from: { lat: number; lon: number; elevation: number; runway: number };
  to: { lat: number; lon: number; elevation: number; runway: number };
  via: readonly LatLon[];
  cruiseM: number;
  cruiseMps: number;
  gapShare: readonly (readonly [number, number])[];
}

function flight(f: Flight): Track {
  const out: number[] = [];
  let pos: LatLon = { lat: f.from.lat, lon: f.from.lon };
  let heading = f.from.runway;
  let speed = 0;
  let alt = f.from.elevation;
  let climb = 0;
  const push = () => out.push(pos.lat, pos.lon, alt, speed, heading);
  // Final approach: line up 22 km before the runway, then follow its direction.
  const back = f.to.runway + 180;
  const final = [destination(f.to, back, 22_000), destination(f.to, back, 11_000), { lat: f.to.lat, lon: f.to.lon }];
  const targets = [destination(f.from, f.from.runway, 9000), ...f.via, ...final];
  let next = 0;
  for (let i = 0; i < 45; i++) push();
  for (let guard = 0; guard < 80_000; guard++) {
    const target = targets[next]!;
    const toTarget = distance(pos, target);
    if (next === targets.length - 1 && (toTarget < speed || (toTarget < 3000 && Math.abs(angleDiff(heading, bearing(pos, target))) > 90))) break;
    let left = toTarget;
    for (let i = next + 1; i < targets.length; i++) left += distance(targets[i - 1]!, targets[i]!);
    const airborne = speed > 78 || alt > f.from.elevation + 5;
    const height = alt - f.from.elevation;
    // Speed: take-off roll, climb, cruise, slow down before landing.
    const landing = 70 + Math.max(0, left - 6000) * 0.0011;
    const wanted = Math.min(f.cruiseMps, 85 + height * 0.021, landing);
    speed += Math.max(-0.9, Math.min(airborne ? 0.7 : 2.1, wanted + (airborne ? 0 : 60) - speed));
    // Altitude: a 3 degree path down to the runway limits the climb and the cruise.
    const path = f.to.elevation + Math.max(0, left - 300) * Math.tan((3 * Math.PI) / 180);
    const goal = Math.min(f.cruiseM, path);
    const sink = path < f.cruiseM ? -speed * Math.tan((3 * Math.PI) / 180) : 0;
    const rate = !airborne ? 0 : Math.max(-14, Math.min(height < 3000 ? 13 : 9 - (height / 12_000) * 3, sink + (goal - alt) * 0.12));
    climb += Math.max(-0.6, Math.min(0.6, rate - climb));
    alt = Math.max(left < 40_000 ? f.to.elevation : f.from.elevation, alt + climb);
    if (airborne) {
      const turn = angleDiff(heading, bearing(pos, target));
      const limit = Math.min(2.6, 500 / Math.max(80, speed) / 1.8);
      heading = normalizeHeading(heading + Math.max(-limit, Math.min(limit, turn * 0.12)));
      const radius = speed / ((limit * Math.PI) / 180);
      if (next < targets.length - 1) {
        const change = Math.abs(angleDiff(bearing(pos, target), bearing(target, targets[next + 1]!)));
        if (toTarget < Math.max(speed * 2, Math.min(radius * 2.5, radius * Math.tan(((Math.min(150, change) / 2) * Math.PI) / 180)))) next++;
      }
    }
    pos = destination(pos, heading, speed);
    push();
  }
  // Roll out on the runway, then stand still.
  alt = f.to.elevation;
  while (speed > 0) {
    heading = normalizeHeading(heading + angleDiff(heading, f.to.runway) * 0.3);
    speed = Math.max(0, speed - 2);
    pos = destination(pos, heading, speed);
    push();
  }
  for (let i = 0; i < 40; i++) push();
  const seconds = out.length / WIDTH;
  return { samples: Float64Array.from(out), seconds, gaps: f.gapShare.map(([a, b]) => [Math.round(a * seconds), Math.round(b * seconds)] as const), cabin: true };
}

interface Ground {
  line: readonly (readonly [lon: number, lat: number, alt: number])[];
  maxMps: number;
  /** Sideways acceleration that is comfortable, m/s². */
  side: number;
  accel: number;
  stops: readonly (readonly [atM: number, seconds: number])[];
  gapsM: readonly (readonly [number, number])[];
}

function ground(g: Ground): Track {
  const pts = g.line.map(([lon, lat]) => ({ lat, lon }));
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1]! + distance(pts[i - 1]!, pts[i]!));
  const total = at[at.length - 1]!;
  const n = Math.ceil(total / 10) + 1;
  const STEP = total / (n - 1);
  const path: { lat: number; lon: number; alt: number }[] = [];
  for (let i = 0, k = 1; i < n; i++) {
    const d = Math.min(total, i * STEP);
    while (k < at.length - 1 && at[k]! < d) k++;
    const t = (d - at[k - 1]!) / Math.max(1e-6, at[k]! - at[k - 1]!);
    const a = g.line[k - 1]!;
    const b = g.line[k]!;
    path.push({ lat: a[1] + (b[1] - a[1]) * t, lon: a[0] + (b[0] - a[0]) * t, alt: a[2] + (b[2] - a[2]) * t });
  }
  const dir = (i: number) => bearing(path[Math.max(0, i - 2)]!, path[Math.min(n - 1, i + 2)]!);
  const limit = path.map((_, i) => {
    const bend = (Math.abs(angleDiff(dir(Math.max(0, i - 2)), dir(Math.min(n - 1, i + 2)))) * Math.PI) / 180;
    return Math.min(g.maxMps, Math.sqrt((g.side * STEP * 4) / Math.max(1e-3, bend)));
  });
  limit[0] = limit[n - 1] = 0.5;
  for (const [m] of g.stops) limit[Math.round(m / STEP)] = 0.5;
  for (let i = 1; i < n; i++) limit[i] = Math.min(limit[i]!, Math.sqrt(limit[i - 1]! ** 2 + 2 * g.accel * STEP));
  for (let i = n - 2; i >= 0; i--) limit[i] = Math.min(limit[i]!, Math.sqrt(limit[i + 1]! ** 2 + 2 * g.accel * STEP));

  const out: number[] = [];
  const gaps: [number, number][] = [];
  const stops = [...g.stops];
  let d = 0;
  let heading = dir(0);
  const push = (speed: number) => {
    const i = Math.min(n - 2, Math.floor(d / STEP));
    const t = d / STEP - i;
    const a = path[i]!;
    const b = path[i + 1]!;
    heading = normalizeHeading(heading + angleDiff(heading, dir(i)) * 0.6);
    out.push(a.lat + (b.lat - a.lat) * t, a.lon + (b.lon - a.lon) * t, a.alt + (b.alt - a.alt) * t, speed, heading);
  };
  for (let i = 0; i < 20; i++) push(0);
  while (d < total - 1) {
    const i = Math.min(n - 2, Math.floor(d / STEP));
    const v = limit[i]! + (limit[i + 1]! - limit[i]!) * (d / STEP - i);
    d = Math.min(total, d + Math.max(0.5, v));
    push(v);
    const s = out.length / WIDTH;
    for (const [k, [from, to]] of g.gapsM.entries()) {
      if (d >= from && !gaps[k]) gaps[k] = [s, s];
      if (d < to && gaps[k]) gaps[k]![1] = s;
    }
    if (stops[0] && d >= stops[0][0]) for (let w = stops.shift()![1]; w > 0; w--) push(0);
  }
  for (let i = 0; i < 20; i++) push(0);
  return { samples: Float64Array.from(out), seconds: out.length / WIDTH, gaps, cabin: false };
}

const SHIP: LatLon[] = [
  { lat: 18.945, lon: 72.862 }, { lat: 18.87, lon: 72.85 }, { lat: 18.8, lon: 72.76 }, { lat: 18.3, lon: 72.74 }, { lat: 17.5, lon: 72.95 }, { lat: 16.6, lon: 73.18 }, { lat: 15.9, lon: 73.45 }, { lat: 15.5, lon: 73.66 }, { lat: 15.44, lon: 73.75 }, { lat: 15.415, lon: 73.79 },
];

const cache = new Map<string, Track>();

export function demoTrack(id: string): Track {
  let t = cache.get(id);
  if (!t) {
    t = make(id);
    cache.set(id, t);
  }
  return t;
}

function make(id: string): Track {
  switch (id) {
    case 'del-ixl':
      return flight({
        from: { lat: 28.5535, lon: 77.1225, elevation: 237, runway: 285 }, to: { lat: 34.1335, lon: 77.538, elevation: 3256, runway: 72 },
        via: [{ lat: 29.1, lon: 76.75 }, { lat: 30.7, lon: 76.75 }, { lat: 32.3, lon: 77.2 }, { lat: 33.5, lon: 77.05 }, { lat: 33.98, lon: 77.05 }],
        cruiseM: 10_060, cruiseMps: 232, gapShare: [[0.42, 0.47], [0.62, 0.64]],
      });
    case 'bom-lhr':
      return flight({
        from: { lat: 19.0886, lon: 72.8805, elevation: 12, runway: 270 }, to: { lat: 51.4776, lon: -0.4332, elevation: 25, runway: 270 },
        via: greatCircleLine([{ lat: 21.2, lon: 69 }, { lat: 25.2, lon: 60.5 }, { lat: 36.5, lon: 48.5 }, { lat: 41.2, lon: 38 }, { lat: 45.5, lon: 25.5 }, { lat: 50.4, lon: 8 }, { lat: 51.5, lon: 1.2 }], 1_500_000),
        cruiseM: 11_280, cruiseMps: 247, gapShare: [[0.2, 0.235], [0.55, 0.56], [0.71, 0.74]],
      });
    case 'manali-keylong':
      // The gap is the Atal tunnel, where GPS cannot work.
      return ground({ line: routes.car as unknown as Ground['line'], maxMps: 17, side: 1.6, accel: 0.9, stops: [[21_000, 45]], gapsM: [[26_500, 35_300]] });
    case 'kalka-shimla':
      return ground({ line: routes.train as unknown as Ground['line'], maxMps: 8.3, side: 0.7, accel: 0.25, stops: [[24_000, 120], [47_000, 300], [78_000, 60]], gapsM: [[42_600, 43_750]] });
    case 'mumbai-goa': {
      const line = greatCircleLine(SHIP, 2000);
      // 12 m: the phone is on a passenger deck, not in the water.
      return ground({ line: smooth(line).map((p) => [p.lon, p.lat, 12] as const), maxMps: 11, side: 0.06, accel: 0.02, stops: [], gapsM: [] });
    }
    default:
      throw new Error(`Unknown demo ${id}`);
  }
}

function smooth(line: LatLon[]): LatLon[] {
  let l = line;
  for (let k = 0; k < 6; k++) l = l.map((p, i) => (i === 0 || i === l.length - 1 ? p : { lat: (l[i - 1]!.lat + 2 * p.lat + l[i + 1]!.lat) / 4, lon: (l[i - 1]!.lon + 2 * p.lon + l[i + 1]!.lon) / 4 }));
  return l;
}

/** Planned route of a demo, like the one a user would download. */
export function demoRoute(d: DemoInfo): LatLon[] {
  if (d.mode === 'plane') return greatCircleLine([d.origin, d.destination], 50_000);
  if (d.mode === 'ship') return SHIP;
  const line = (d.mode === 'car' ? routes.car : routes.train).map((p) => ({ lat: p[1]!, lon: p[0]! }));
  return line.filter((_, i) => i % 6 === 0 || i === line.length - 1);
}

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Adds what a real GPS chip adds: slowly wandering errors, changing satellites, and missing positions in gaps. */
export class GpsSimulator {
  private readonly rnd: () => number;
  private north = 0;
  private east = 0;
  private up = 0;
  private sats = 14;

  constructor(readonly track: Track, private readonly start: { t: number; mono: number }, private readonly geoid = -40, seed = 7) {
    this.rnd = random(seed);
  }

  private gauss(): number {
    return Math.sqrt(-2 * Math.log(1 - this.rnd())) * Math.cos(2 * Math.PI * this.rnd());
  }

  inGap(second: number): boolean {
    return this.track.gaps.some(([a, b]) => second >= a && second < b);
  }

  /** Position at a second after the start, or null without a signal. Call with increasing seconds. */
  fix(second: number): RawFix | null {
    this.north = this.north * 0.97 + this.gauss() * 0.9;
    this.east = this.east * 0.97 + this.gauss() * 0.9;
    this.up = this.up * 0.97 + this.gauss() * 1.5;
    this.sats = Math.max(5, Math.min(22, this.sats + Math.round(this.gauss() * 0.6)));
    if (second < 0 || second >= this.track.seconds || this.inGap(second)) return null;
    const s = this.track.samples;
    const i = second * WIDTH;
    const true_ = { lat: s[i]!, lon: s[i + 1]! };
    const p = destination(destination(true_, 0, this.north), 90, this.east);
    const alt = s[i + 2]!;
    const speed = Math.max(0, s[i + 3]! + this.gauss() * 0.15);
    const cabinAlt = Math.min(2100, alt);
    return {
      t: this.start.t + second * 1000, mono: this.start.mono + second * 1000,
      lat: p.lat, lon: p.lon,
      altRaw: alt + this.up + this.geoid, altMsl: alt + this.up,
      speed: s[i + 3]! < 0.1 ? 0 : speed,
      heading: s[i + 3]! < 0.8 ? null : normalizeHeading(s[i + 4]! + this.gauss() * 0.4),
      hAcc: 3.5 + (22 - this.sats) * 0.5 + this.rnd() * 1.5, vAcc: 6 + (22 - this.sats) * 0.7,
      sats: this.sats,
      pressure: this.track.cabin ? 1013.25 * (1 - cabinAlt / 44330.77) ** 5.25588 : null,
    };
  }
}

export function trackLength(t: Track): number {
  const line: LatLon[] = [];
  for (let i = 0; i < t.seconds; i += 5) line.push({ lat: t.samples[i * WIDTH]!, lon: t.samples[i * WIDTH + 1]! });
  return lineLength(line);
}
