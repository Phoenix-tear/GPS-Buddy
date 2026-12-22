// The journey that is being recorded now: map, numbers and state. Works the same for real GPS and demos.
import { greatCircleLine, type LatLon } from '../core/geo';
import { gapLabel, positionDuringGap, type Position, runningMs } from '../core/gaps';
import type { Point } from '../core/model';
import { Motion } from '../core/motion';
import { climbRate, distanceLeft, gpsQuality, secondsLeft, type Quality } from '../core/numbers';
import { nearestPoint, type StampInput } from '../core/stamp';
import { pressureAltitude } from '../core/units';
import { complete, readPoints } from '../data/journeys';
import { loadWorld, type World } from '../data/world';
import type { Frame } from '../map/cameras';
import { mapView } from '../map/map-view';
import { tileState } from '../map/protocol';
import { recorder } from '../recorder';
import { fromRow, type GpsStatus, type Journey, type Place, type RecorderState, type StartOptions, type StoredPoint } from '../recorder/types';
import { MODE_INFO } from './labels';
import { DemoPlayer, type DemoSpeed } from './demo';
import { failed, noteError, settings, Store, toast, ui } from './store';

export interface Live {
  status: RecorderState['status'];
  journey: Journey | null;
  /** The newest real position. */
  point: Point | null;
  position: Position;
  /** "Estimated - no GPS for 3 min" */
  gapText: string | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  left: number | null;
  arrival: number | null;
  elapsedMs: number;
  travelledM: number;
  climb: number | null;
  aboveGround: number | null;
  city: { name: string; distanceM: number } | null;
  country: string | null;
  quality: Quality;
  cabinM: number | null;
  gps: GpsStatus | null;
  demo: { speed: DemoSpeed; share: number; title: string } | null;
  finished: Journey | null;
}
const NOTHING = {
  journey: null, point: null, position: { kind: 'live' } as Position, gapText: null, altitude: null, speed: null, heading: null, left: null, arrival: null, elapsedMs: 0, travelledM: 0,
  climb: null, aboveGround: null, city: null, country: null, quality: 'none' as Quality, cabinM: null,
};
export const live = new Store<Live>({ status: 'idle', ...NOTHING, gps: null, demo: null, finished: null });

const RECENT = 60;

class LiveSession {
  private motion: Motion | null = null;
  private id: string | null = null;
  private lastId = 0;
  private recent: Point[] = [];
  /** Stored, but the vehicle has not reached them yet. */
  private pending: Point[] = [];
  private loading: Promise<void> | null = null;
  private queued: StoredPoint[] = [];
  private lastAt = 0;
  private lastAge = 0;
  private first: StoredPoint | null = null;
  /** When this journey was first seen on the screen, and how long it had been running then. */
  private seen = { at: 0, ran: 0 };
  private gpsAt = 0;
  private route: LatLon[] | null = null;
  private world: World | null = null;
  private demo: DemoPlayer | null = null;
  private visible = true;
  private estimateAt = 0;

  async init(): Promise<void> {
    await recorder.addListener('fix', ({ journeyId, row }) => {
      if (journeyId !== this.id) return;
      if (this.loading) this.queued.push(fromRow(row));
      else this.accept(fromRow(row));
    });
    let heard = false;
    await recorder.addListener('stateChanged', (s) => {
      heard = true;
      void this.onState(s);
    });
    await recorder.addListener('gpsStatus', (gps) => {
      this.gpsAt = performance.now();
      live.set({ gps });
    });
    await recorder.addListener('error', ({ code, message }) => {
      noteError(code, message);
      toast(message);
    });
    document.addEventListener('visibilitychange', () => void (!document.hidden && this.catchUp()));
    void loadWorld().then((w) => (this.world = w), (e: unknown) => noteError('places', e));
    window.setInterval(() => this.numbers(), 500);
    const s = await recorder.getState();
    // An event that arrived in the meantime is newer than this answer.
    if (!heard) await this.onState(s);
  }

  /** Shows this journey on the map again after another screen used it. */
  show(on: boolean): void {
    this.visible = on;
    if (on) this.drawAll();
  }

  private async onState(s: RecorderState): Promise<void> {
    const before = live.get().journey;
    live.set({ status: s.status, journey: s.journey });
    if (!s.journey) {
      this.id = null;
      this.motion = null;
      this.demo?.end();
      this.demo = null;
      live.set({ ...NOTHING, status: 'idle', demo: null });
      if (this.visible) this.drawAll();
      if (before) void this.afterStop(before.id);
      return;
    }
    if (s.journey.id !== this.id) {
      this.id = s.journey.id;
      this.lastId = 0;
      this.recent = [];
      this.pending = [];
      this.first = null;
      this.seen = { at: performance.now(), ran: Math.max(0, Date.now() - s.journey.startedAt) };
      this.motion = new Motion(s.journey.mode === 'plane');
      this.route = s.journey.plannedRoute ?? (s.journey.origin && s.journey.destination ? greatCircleLine([s.journey.origin, s.journey.destination], 50_000) : null);
      await this.load(s.journey, true);
    } else await this.catchUp();
  }

  private async load(j: Journey, first: boolean): Promise<void> {
    const work = async () => {
      const points = await readPoints({ id: j.id, afterId: this.lastId, ...(first && { maxPoints: 8000 }) });
      if (j.id !== this.id) return;
      for (const p of points) this.accept(p, true);
      if (!this.demo) {
        this.lastAge = (await recorder.getState()).lastPointAgeMs ?? 0;
        this.lastAt = performance.now();
      }
      for (const p of this.queued.splice(0)) this.accept(p, true);
      if (this.visible && (first || points.length > 3)) this.drawAll();
    };
    this.loading = (this.loading ?? Promise.resolve()).then(work).catch((e: unknown) => noteError('loading points', e));
    const mine = this.loading;
    await mine;
    if (this.loading === mine) this.loading = null;
  }

  /** The app was in the background: first the missed points, then the live ones. */
  private async catchUp(): Promise<void> {
    const j = live.get().journey;
    if (j && this.id && !this.demo) await this.load(j, false);
  }

  private accept(p: StoredPoint, silent = false): void {
    if (p.id <= this.lastId) return;
    this.lastId = p.id;
    this.first ??= p;
    this.recent.push(p);
    if (this.recent.length > RECENT) this.recent.shift();
    this.lastAt = performance.now();
    this.lastAge = 0;
    this.motion?.push(p, this.lastAt);
    if (!silent) {
      this.pending.push(p);
      mapView.wake();
    }
  }

  private ageMs(): number {
    const last = this.recent.at(-1);
    if (!last) return 0;
    return this.demo ? this.demo.mono - last.mono : performance.now() - this.lastAt + this.lastAge;
  }

  private elapsed(j: Journey, clock: number): number {
    if (this.demo) return Math.max(0, clock - j.startedAt);
    const last = this.recent.at(-1);
    if (this.first && last) return runningMs(this.first, last, this.ageMs(), this.first.t - j.startedAt);
    return this.seen.ran + performance.now() - this.seen.at;
  }

  private drawAll(): void {
    const j = live.get().journey;
    this.pending = [];
    if (!j) {
      mapView.setTrack([], settings.get().mode, settings.get().colorBy);
      mapView.setRoute(null);
      mapView.setPlaces([]);
      mapView.follow(null);
      mapView.overview();
      return;
    }
    mapView.setVehicle(j.mode);
    mapView.setRoute(this.route);
    mapView.setPlaces(j.destination ? [j.destination] : []);
    void readPoints({ id: j.id, maxPoints: 8000 }).then((points) => {
      if (!this.visible || this.id !== j.id) return;
      mapView.setTrack(points, j.mode, settings.get().colorBy);
      if (mapView.cameraMode === 'free') mapView.setCamera('chase');
      mapView.follow(this.frame);
    }, (e: unknown) => noteError('trail', e));
  }

  /** Where the vehicle is in this frame. */
  private readonly frame = (now: number): Frame | null => {
    const s = this.motion?.at(now);
    const last = this.recent.at(-1);
    if (!s || !last) return null;
    while (this.pending.length > 0 && this.pending[0]!.mono <= s.mono) mapView.addPoint(this.pending.shift()!);
    const gap = live.get().status === 'recording' ? positionDuringGap(last, this.ageMs(), this.route) : { kind: 'live' as const };
    if (gap.kind !== 'estimated') {
      if (this.estimateAt) {
        this.estimateAt = 0;
        mapView.setEstimate(null);
      }
      return { lat: s.lat, lon: s.lon, altM: s.altM, heading: s.heading ?? 0, pitchDeg: s.pitchDeg, rollDeg: s.rollDeg };
    }
    if (now - this.estimateAt > 1000) {
      this.estimateAt = now;
      const line = greatCircleLine([last, gap.at], 1500);
      const step = Math.max(1, Math.ceil(line.length / 400));
      mapView.setEstimate(line.filter((_, i) => i % step === 0).map((p) => ({ ...p, altM: s.altM })));
    }
    return { ...gap.at, altM: s.altM, heading: gap.heading ?? s.heading ?? 0, pitchDeg: s.pitchDeg, rollDeg: 0 };
  };

  private numbers(): void {
    const { journey: j, status, gps } = live.get();
    if (!j) return;
    const p = this.recent.at(-1) ?? null;
    const age = this.ageMs();
    const recording = status === 'recording';
    const position = p && recording ? positionDuringGap(p, age, this.route) : ({ kind: 'live' } as Position);
    const at = position.kind === 'estimated' ? position.at : p;
    // While paused nothing is measured, so no old number stays on the screen as if it was new.
    const real = recording && position.kind === 'live' ? p : null;
    const clock = this.demo ? j.startedAt + (this.demo.mono - 1_000_000) : Date.now();
    const left = at && j.destination ? distanceLeft(at, j.destination, this.route) : null;
    const seconds = left === null ? null : secondsLeft(left, this.recent.slice(-30).map((r) => r.speed), j.mode === 'plane');
    const ground = at && this.visible ? mapView.groundAt(at) : null;
    const city = at && this.world ? this.world.nearestCity(at, j.mode === 'plane' ? 30_000 : 0) : null;
    const pressure = (this.demo ? p?.pressure : (gps?.pressure ?? p?.pressure)) ?? null;
    live.set({
      point: p, position, gapText: gapLabel(position),
      altitude: real?.altMsl ?? null, speed: real?.speed ?? null, heading: real?.heading ?? null,
      left, arrival: seconds === null ? null : clock + seconds * 1000,
      elapsedMs: this.elapsed(j, clock), travelledM: this.travelled(j),
      climb: real ? climbRate(this.recent) : null,
      aboveGround: real?.altMsl != null && ground !== null ? Math.max(0, real.altMsl - ground) : null,
      city: city && { name: city.name, distanceM: city.distanceM }, country: at && this.world ? (this.world.countryAt(at)?.name ?? 'Open sea') : null,
      quality: recording ? gpsQuality(p, age) : 'none',
      cabinM: j.mode === 'plane' && pressure ? Math.max(0, pressureAltitude(pressure)) : null,
      demo: this.demo && { speed: this.demo.speed, share: this.demo.second / this.demo.seconds, title: this.demo.info.title },
    });
    if (position.kind === 'estimated') mapView.wake();
  }

  private travelledAt = { points: 0, value: 0 };
  /** The recorder's own statistics, read every few seconds. */
  private travelled(j: Journey): number {
    const now = performance.now();
    if (now - this.travelledAt.points > 3000) {
      this.travelledAt.points = now;
      void recorder.getState().then((s) => {
        if (s.journey?.id === j.id) this.travelledAt.value = s.journey.stats.distanceM;
      }, () => {});
    }
    return this.travelledAt.value;
  }

  // Buttons

  async start(o: Omit<StartOptions, 'zone'>): Promise<void> {
    settings.set({ mode: o.mode });
    this.travelledAt = { points: 0, value: 0 };
    mapView.setCamera('chase');
    await recorder.start({ ...o, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  }
  async startDemo(id: string): Promise<void> {
    if (live.get().status !== 'idle') return toast('Stop the current journey first.');
    this.travelledAt = { points: 0, value: 0 };
    mapView.setCamera('chase');
    ui.set({ tab: 'map', overlay: null });
    this.demo = await DemoPlayer.begin(id, () => void this.stop());
    live.set({ demo: { speed: this.demo.speed, share: 0, title: this.demo.info.title } });
  }
  get player(): DemoPlayer | null {
    return this.demo;
  }
  setDemoSpeed(speed: DemoSpeed): void {
    if (this.demo) this.demo.speed = speed;
    this.numbers();
  }
  async pause(): Promise<void> {
    if (this.demo) this.demo.paused = true;
    await recorder.pause();
  }
  async resume(): Promise<void> {
    if (this.demo) this.demo.paused = false;
    await recorder.resume();
  }
  async stop(): Promise<void> {
    this.demo?.end();
    await recorder.stop({ zone: this.demo?.info.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone });
  }
  async moment(): Promise<void> {
    await recorder.markMoment({ note: '' });
    toast('Moment marked. You will find it in the journey.');
  }

  /** Everything a photo taken now can be stamped with. Only real positions, never the estimate. */
  photoFacts(): StampInput & { journeyId: string | null } {
    const { journey: j, gps } = live.get();
    const t = this.demo && j ? j.startedAt + (this.demo.mono - 1_000_000) : Date.now();
    const seen = gps?.position;
    // Ages come from the monotonic clock. The phone's wall clock can be some minutes wrong, GPS time is not.
    const last = this.recent.at(-1);
    const point = this.demo ? nearestPoint(this.recent, t) : j ? (last ? { ...last, t: t - this.ageMs() } : null) : seen ? { ...seen, t: t - seen.ageMs - (performance.now() - this.gpsAt), altMsl: null, speed: null, heading: null } : null;
    const w = this.world;
    const country = point && w ? (w.countryAt(point)?.name ?? null) : null;
    const city = point && w ? w.nearestCity(point) : null;
    const code = (p: Place | null) => p && { code: p.iata ?? p.name.slice(0, 3).toUpperCase(), name: p.name, airport: !!p.iata };
    return {
      t, point, zone: this.demo?.info.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, journeyId: j?.id ?? null, demo: !!j?.isDemo, journey: j ? j.name || `${MODE_INFO[j.mode].label} journey` : null,
      place: city && city.distanceM < 25_000 ? (country ? `${city.name}, ${country}` : city.name) : (country ?? (point && w ? 'Open sea' : null)), from: code(j?.origin ?? null), to: code(j?.destination ?? null),
    };
  }

  private async afterStop(id: string): Promise<void> {
    try {
      const { journey } = await recorder.getJourney({ id });
      live.set({ finished: await complete(journey) });
    } catch (e) {
      failed('finishing', e);
    }
  }
}
export const session = new LiveSession();
// For the browser tests only. On a phone there is no mock.
if ('mockRecorder' in window) Object.assign(window, { session, mapView, live, tileState });
