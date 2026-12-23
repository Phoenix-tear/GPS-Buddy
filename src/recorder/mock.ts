// Stand-in for the Kotlin plugin in a normal browser, for tests and development. Same interface, same rules.
// It keeps its data in IndexedDB, so a reload behaves like a restart of the app.
import { FixFilter } from '../core/filter';
import { FLAG, type RawFix } from '../core/model';
import { FlightPhase } from '../core/phase';
import { computeStats, StatsBuilder } from '../core/stats';
import { VECTOR_LIMIT } from '../core/tiles';
import type {
  BackupResult, EventType, GpsStatus, Journey, JourneyEvent, NewRegion, Permission, Photo, PhotoInput, PointPage, PointQuery, PointRow, Recorder, RecorderEvents, RecorderState, Region, StartOptions, TileGroup,
} from './types';
import { fromRow, toRow } from './types';

interface Data {
  version: 1;
  nextId: number;
  journeys: (Journey & { deletedAt: number | null })[];
  points: Record<string, PointRow[]>;
  events: Record<string, JourneyEvent[]>;
  photos: Photo[];
  regions: (Region & { groups: TileGroup[][] })[];
}
const empty = (): Data => ({ version: 1, nextId: 1, journeys: [], points: {}, events: {}, photos: [], regions: [] });
const copy = <T>(v: T): T => structuredClone(v);
const uuid = () => crypto.randomUUID();
const tileKey = (source: string, z: number, x: number, y: number) => `/saved/${source}/${z}/${x}/${y}`;

export class MockRecorder implements Recorder {
  private data: Data = empty();
  private readonly ready: Promise<void>;
  private readonly listeners = new Map<string, Set<(e: never) => void>>();
  private active: { filter: FixFilter; stats: StatsBuilder; phase: FlightPhase; rows: PointRow[] } | null = null;
  private dirty = false;
  private readonly stopped = new Set<string>();
  /** Tests change these. */
  permissions: { location: Permission; notifications: Permission; camera: Permission } = { location: 'prompt', notifications: 'prompt', camera: 'prompt' };
  answer: Permission = 'granted';
  satsSeen = 9;
  files = new Map<string, Blob>();
  shared: { uri: string; title: string }[] = [];
  backupToImport: Blob | null = null;
  freeBytes = 24e9;
  /** Extra waiting time per tile, so tests can watch a download. */
  /** Tests: a slow phone that needs this long to store demo positions. */
  feedDelayMs = 0;
  tileDelayMs = 0;

  constructor() {
    this.ready = this.load();
    setInterval(() => void this.flush(), 1000);
  }

  // Storage

  private db(): Promise<IDBDatabase> {
    return new Promise((ok, fail) => {
      const r = indexedDB.open('gps-buddy-mock', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('data');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
  }
  private async load(): Promise<void> {
    const db = await this.db();
    const stored = await new Promise<Data | undefined>((ok, fail) => {
      const r = db.transaction('data').objectStore('data').get('all');
      r.onsuccess = () => ok(r.result as Data | undefined);
      r.onerror = () => fail(r.error);
    });
    db.close();
    if (stored) this.data = stored;
    for (const j of this.data.journeys) if (j.isDemo && j.status !== 'finished') this.finish(j, j.startZone);
    for (const r of this.data.regions) if (r.status === 'downloading') r.status = 'paused';
  }
  async flush(): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    const db = await this.db();
    await new Promise<void>((ok, fail) => {
      const t = db.transaction('data', 'readwrite');
      t.objectStore('data').put(this.data, 'all');
      t.oncomplete = () => ok();
      t.onerror = () => fail(t.error);
    });
    db.close();
  }
  private emit<K extends keyof RecorderEvents>(name: K, e: RecorderEvents[K]): void {
    for (const f of this.listeners.get(name) ?? []) (f as (x: RecorderEvents[K]) => void)(copy(e));
  }
  async addListener<K extends keyof RecorderEvents>(name: K, fn: (e: RecorderEvents[K]) => void) {
    const set = this.listeners.get(name) ?? new Set();
    this.listeners.set(name, set);
    set.add(fn as (e: never) => void);
    return { remove: async () => void set.delete(fn as (e: never) => void) };
  }

  // Recording

  private get open(): (Journey & { deletedAt: number | null }) | undefined {
    return this.data.journeys.find((j) => j.status !== 'finished');
  }
  private state(): RecorderState {
    const j = this.open;
    if (!j) return { status: 'idle', journey: null, lastPointId: null, lastPointAgeMs: null };
    const status = j.status === 'paused' ? 'paused' : this.active ? 'recording' : 'interrupted';
    const last = this.data.points[j.id]?.at(-1);
    return { status, journey: copy(j), lastPointId: last?.[0] ?? null, lastPointAgeMs: last && !j.isDemo ? Math.max(0, Date.now() - last[1]) : null };
  }
  private changed(): RecorderState {
    this.dirty = true;
    const s = this.state();
    this.emit('stateChanged', s);
    return s;
  }
  private event(id: string, t: number, type: EventType, data = ''): void {
    (this.data.events[id] ??= []).push({ id: this.data.nextId++, t, type, data });
  }
  private now(): number {
    const j = this.open;
    const last = j?.isDemo ? this.data.points[j.id]?.at(-1)?.[1] : undefined;
    return last ?? Date.now();
  }

  async start(o: StartOptions): Promise<RecorderState> {
    await this.ready;
    if (this.open) throw new Error('A journey is already being recorded.');
    if (!o.isDemo && this.permissions.location !== 'granted') throw new Error('Location permission is missing.');
    const t = o.isDemo && o.demoStart ? o.demoStart.t : Date.now();
    this.data.journeys.push({
      id: uuid(), name: o.name ?? '', mode: o.mode, status: 'recording', isDemo: !!o.isDemo, startedAt: t, endedAt: null, startZone: o.zone, endZone: null,
      origin: o.origin ?? null, destination: o.destination ?? null, plannedRoute: o.plannedRoute ?? null, seatSide: o.seatSide ?? null, notes: '', stats: computeStats([]),
      countries: null, photoCount: 0, createdAt: Date.now(), updatedAt: Date.now(), deletedAt: null,
    });
    this.active = { filter: new FixFilter(), stats: new StatsBuilder(), phase: new FlightPhase(), rows: [] };
    this.data.points[this.open!.id] = this.active.rows;
    return this.changed();
  }
  private accept(raw: RawFix): void {
    const j = this.open;
    if (!j || !this.active || j.status !== 'recording') return;
    const r = this.active.filter.push(raw);
    if ('rejected' in r) return;
    const row = toRow({ ...r.point, id: this.data.nextId++ });
    this.active.rows.push(row);
    this.active.stats.add(r.point);
    if (r.gapFrom) {
      this.event(j.id, r.gapFrom.t, 'gap_start');
      this.event(j.id, r.point.t, 'gap_end');
    }
    const phase = j.mode === 'plane' ? this.active.phase.add(r.point) : null;
    if (phase) this.event(j.id, r.point.t, phase);
    j.stats = this.active.stats.result();
    this.dirty = true;
    this.emit('fix', { journeyId: j.id, row });
  }
  async feedDemo({ fixes }: { fixes: RawFix[] }): Promise<void> {
    if (this.feedDelayMs) await new Promise((r) => setTimeout(r, this.feedDelayMs));
    if (!this.open?.isDemo) throw new Error('No demo is running.');
    for (const f of fixes) this.accept(f);
  }
  /** Tests use this in place of a GPS chip. */
  feedReal(fix: RawFix): void {
    this.accept(fix);
  }
  private finish(j: Journey, zone: string): void {
    const rows = this.data.points[j.id] ?? [];
    j.stats = computeStats(rows.map(fromRow));
    j.status = 'finished';
    j.endedAt = rows.at(-1)?.[1] ?? j.startedAt;
    j.endZone = zone;
    j.updatedAt = Date.now();
  }
  async stop(o?: { zone: string }): Promise<RecorderState> {
    await this.ready;
    const j = this.open;
    if (j) this.finish(j, o?.zone ?? j.startZone);
    this.active = null;
    this.changed();
    await this.flush();
    return this.state();
  }
  async pause(): Promise<RecorderState> {
    const j = this.open;
    if (j?.status === 'recording') {
      j.status = 'paused';
      this.event(j.id, this.now(), 'pause');
    }
    return this.changed();
  }
  async resume(): Promise<RecorderState> {
    await this.ready;
    const j = this.open;
    if (!j) return this.state();
    if (!this.active) {
      const rows = (this.data.points[j.id] ??= []);
      const last = rows.at(-1);
      const stats = new StatsBuilder();
      const phase = new FlightPhase();
      for (const r of rows) {
        stats.add(fromRow(r));
        phase.add(fromRow(r));
      }
      this.active = { filter: new FixFilter(last ? fromRow(last) : null), stats, phase, rows };
      if (j.status === 'recording') this.event(j.id, this.now(), 'service_restart');
    }
    if (j.status === 'paused') {
      this.active.filter.markPause();
      this.event(j.id, this.now(), 'resume');
    }
    j.status = 'recording';
    return this.changed();
  }
  async getState(): Promise<RecorderState> {
    await this.ready;
    return this.state();
  }
  async markMoment({ note }: { note: string }): Promise<void> {
    if (this.open) this.event(this.open.id, this.now(), 'moment', note);
    this.dirty = true;
  }

  private gps(searching: boolean): GpsStatus {
    return { permission: this.permissions.location, enabled: true, searching, satsSeen: this.satsSeen, satsUsed: searching ? 0 : 7, searchingMs: 0, pressure: null, position: null };
  }
  async watchGps({ on }: { on: boolean }): Promise<GpsStatus> {
    const s = this.gps(on);
    if (on) this.emit('gpsStatus', s);
    return s;
  }
  async requestPermission({ what }: { what: 'location' | 'notifications' | 'camera' }): Promise<{ result: Permission }> {
    if (this.permissions[what] !== 'granted') this.permissions[what] = this.answer;
    return { result: this.permissions[what] };
  }
  async checkPermissions() {
    return { ...this.permissions };
  }

  // Journeys

  async listJourneys({ includeDemo }: { includeDemo: boolean }): Promise<{ journeys: Journey[] }> {
    await this.ready;
    return { journeys: copy(this.data.journeys.filter((j) => j.deletedAt === null && j.status === 'finished' && (includeDemo || !j.isDemo)).sort((a, b) => b.startedAt - a.startedAt)) };
  }
  private find(id: string) {
    const j = this.data.journeys.find((x) => x.id === id);
    if (!j) throw new Error('Journey not found.');
    return j;
  }
  async getJourney({ id }: { id: string }) {
    await this.ready;
    return copy({ journey: this.find(id) as Journey, events: this.data.events[id] ?? [], photos: this.data.photos.filter((p) => p.journeyId === id) });
  }
  async getPoints(q: PointQuery): Promise<PointPage> {
    await this.ready;
    let rows = (this.data.points[q.id] ?? []).filter((r) => r[1] >= (q.fromTime ?? -Infinity) && r[1] <= (q.toTime ?? Infinity));
    const total = rows.length;
    if (q.maxPoints && total > q.maxPoints) {
      const step = Math.ceil(total / q.maxPoints);
      rows = rows.filter((r, i) => i % step === 0 || i === total - 1 || (r[13] & (FLAG.AFTER_GAP | FLAG.AFTER_PAUSE)) !== 0);
    }
    rows = rows.filter((r) => r[0] > (q.afterId ?? 0));
    const page = rows.slice(0, 5000);
    return copy({ rows: page, next: rows.length > page.length ? page.at(-1)![0] : null, total });
  }
  async updateJourney({ id, patch }: Parameters<Recorder['updateJourney']>[0]) {
    const j = this.find(id);
    Object.assign(j, copy(patch), { updatedAt: Date.now() });
    this.dirty = true;
    return { journey: copy(j) };
  }
  async deleteJourney({ id }: { id: string }): Promise<void> {
    this.find(id).deletedAt = Date.now();
    this.dirty = true;
  }
  async restoreJourney({ id }: { id: string }): Promise<void> {
    this.find(id).deletedAt = null;
    this.dirty = true;
  }

  // Offline maps

  private async saved(key: string): Promise<ArrayBuffer | null> {
    const hit = await (await caches.open('tiles')).match(key);
    return hit ? hit.arrayBuffer() : null;
  }
  private async fetchTile(source: string, z: number, x: number, y: number): Promise<ArrayBuffer | null> {
    const res = await fetch(`/tiles/${source}/${z}/${x}/${y}`).catch(() => null);
    if (!res?.ok) return null;
    const body = await res.arrayBuffer();
    await (await caches.open('tiles')).put(tileKey(source, z, x, y), new Response(body.slice(0)));
    return body;
  }
  async getTile(o: { source: string; z: number; x: number; y: number; network: boolean }): Promise<ArrayBuffer | null> {
    const own = await this.saved(tileKey(o.source, o.z, o.x, o.y));
    if (own) return own;
    const ext = { satellite: 'jpg', terrain: 'png' }[o.source];
    if (ext && o.z <= 5) {
      const res = await fetch(`/world-tiles/${o.source}/${o.z}/${o.x}/${o.y}.${ext}`).catch(() => null);
      if (res?.ok) return res.arrayBuffer();
    }
    return o.network ? this.fetchTile(o.source, o.z, o.x, o.y) : null;
  }
  private keys(groups: TileGroup[]): { source: string; z: number; x: number; y: number }[] {
    return groups.flatMap((g) => Array.from({ length: g.xy.length / 2 }, (_, i) => ({ source: g.source, z: g.z, x: g.xy[i * 2]!, y: g.xy[i * 2 + 1]! })));
  }
  private region(id: string) {
    const r = this.data.regions.find((x) => x.id === id);
    if (!r) throw new Error('Saved map not found.');
    return r;
  }
  private show(r: Region & { groups?: TileGroup[][] }): Region {
    const { groups: _groups, ...rest } = r;
    return copy(rest);
  }
  async estimateRegion({ parts }: { parts: TileGroup[][] }) {
    const all = this.keys(parts.flat());
    const cache = await caches.open('tiles');
    const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    return { tiles: all.length, alreadySaved: all.filter((t) => have.has(tileKey(t.source, t.z, t.x, t.y))).length, freeBytes: this.freeBytes, measured: {} };
  }
  async createRegion(o: NewRegion): Promise<{ region: Region }> {
    await this.ready;
    for (const p of o.parts) if (this.keys(p).filter((t) => t.source === 'vector').length > VECTOR_LIMIT.tiles) throw new Error('A download may not have more than 3,000 OpenFreeMap tiles.');
    const { parts, ...rest } = copy(o);
    const r = { ...rest, id: uuid(), status: 'new' as const, message: '', tilesTotal: this.keys(parts.flat()).length, tilesDone: 0, bytes: 0, parts: parts.length, partsDone: 0, wifiOnly: true, verifiedAt: null, createdAt: Date.now(), groups: parts };
    this.data.regions.push(r);
    this.dirty = true;
    return { region: this.show(r) };
  }
  async downloadRegion({ id, wifiOnly }: { id: string; wifiOnly: boolean }): Promise<{ region: Region }> {
    const r = this.region(id);
    r.wifiOnly = wifiOnly;
    this.stopped.delete(id);
    r.status = 'downloading';
    void this.run(r);
    return { region: this.show(r) };
  }
  private async run(r: Region & { groups: TileGroup[][] }): Promise<void> {
    const before = this.keys(r.groups.slice(0, r.partsDone).flat()).length;
    const queue = this.keys(r.groups[r.partsDone] ?? []);
    let done = 0;
    let failed = 0;
    const worker = async () => {
      for (let t = queue.shift(); t; t = queue.shift()) {
        if (this.stopped.has(r.id)) return;
        const have = await this.saved(tileKey(t.source, t.z, t.x, t.y));
        const body = have ?? (await this.fetchTile(t.source, t.z, t.x, t.y));
        if (this.tileDelayMs) await new Promise((ok) => setTimeout(ok, this.tileDelayMs));
        if (body) {
          done++;
          r.bytes += body.byteLength;
        } else failed++;
        r.tilesDone = before + done;
        if ((done + failed) % 20 === 0) this.emit('downloadProgress', this.show(r));
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (this.stopped.has(r.id)) return;
    if (failed > 0) {
      r.status = 'failed';
      r.message = `${failed} map pieces could not be downloaded. Check the internet connection and try again.`;
    } else {
      r.partsDone++;
      r.status = r.partsDone < r.parts ? 'part_done' : 'ready';
      if (r.status === 'ready') await this.verifyRegion({ id: r.id });
    }
    this.dirty = true;
    this.emit('downloadProgress', this.show(r));
  }
  async pauseDownload({ id }: { id: string }) {
    const r = this.region(id);
    this.stopped.add(id);
    r.status = 'paused';
    this.dirty = true;
    this.emit('downloadProgress', this.show(r));
    return { region: this.show(r) };
  }
  resumeDownload(o: { id: string; wifiOnly: boolean }) {
    return this.downloadRegion(o);
  }
  async deleteRegion({ id }: { id: string }): Promise<void> {
    this.stopped.add(id);
    const gone = this.region(id);
    this.data.regions = this.data.regions.filter((r) => r.id !== id);
    const needed = new Set(this.data.regions.flatMap((r) => this.keys(r.groups.flat())).map((t) => tileKey(t.source, t.z, t.x, t.y)));
    const cache = await caches.open('tiles');
    for (const t of this.keys(gone.groups.flat())) {
      const k = tileKey(t.source, t.z, t.x, t.y);
      if (!needed.has(k)) await cache.delete(k);
    }
    this.dirty = true;
  }
  async verifyRegion({ id }: { id: string }) {
    const r = this.region(id);
    let missing = 0;
    for (const t of this.keys(r.groups.flat())) if (!(await this.saved(tileKey(t.source, t.z, t.x, t.y)))) missing++;
    r.verifiedAt = missing === 0 ? Date.now() : null;
    if (missing > 0) r.status = 'failed';
    this.dirty = true;
    return { region: this.show(r), missing };
  }
  async listRegions() {
    await this.ready;
    return { regions: this.data.regions.map((r) => this.show(r)) };
  }
  async storageInfo() {
    await this.ready;
    const regionBytes = this.data.regions.reduce((n, r) => n + r.bytes, 0);
    return { regionBytes, cacheBytes: 0, cacheLimit: 300e6, databaseBytes: JSON.stringify(this.data.points).length, freeBytes: this.freeBytes };
  }
  async clearCache(): Promise<void> {
    const needed = new Set(this.data.regions.flatMap((r) => this.keys(r.groups.flat())).map((t) => tileKey(t.source, t.z, t.x, t.y)));
    const cache = await caches.open('tiles');
    for (const r of await cache.keys()) if (!needed.has(new URL(r.url).pathname)) await cache.delete(r);
  }

  // Photos and files

  private file(name: string, blob: Blob): { uri: string; name: string; bytes: number } {
    const uri = `mock://${name}`;
    this.files.set(uri, blob);
    return { uri, name, bytes: blob.size };
  }
  async savePhoto(o: PhotoInput): Promise<{ photo: Photo }> {
    const id = uuid();
    const blob = async (b64: string) => (await fetch(`data:image/jpeg;base64,${b64}`)).blob();
    const clean = this.file(`${id}-clean.jpg`, await blob(o.clean));
    const stamped = this.file(`${id}.jpg`, await blob(o.stamped));
    const photo: Photo = {
      id, journeyId: o.journeyId, t: o.t, cleanUri: clean.uri, stampedUri: stamped.uri, src: `data:image/jpeg;base64,${o.stamped}`, cleanSrc: `data:image/jpeg;base64,${o.clean}`,
      lat: o.point?.lat ?? null, lon: o.point?.lon ?? null, altMsl: o.point?.altMsl ?? null, speed: o.point?.speed ?? null, fixAgeMs: o.point ? o.t - o.point.t : null,
    };
    this.data.photos.push(photo);
    const j = this.data.journeys.find((x) => x.id === o.journeyId);
    if (j) j.photoCount++;
    this.dirty = true;
    return { photo: copy(photo) };
  }
  async systemCamera(): Promise<{ jpeg: string | null }> {
    return { jpeg: null };
  }
  async exportBackup({ settings }: { settings: string }): Promise<{ uri: string; name: string; bytes: number }> {
    const { regions: _regions, ...rest } = this.data;
    return this.file('gps-buddy-backup.json', new Blob([JSON.stringify({ ...rest, settings })], { type: 'application/json' }));
  }
  async importBackup(): Promise<BackupResult | { cancelled: true }> {
    if (!this.backupToImport) return { cancelled: true };
    const d = JSON.parse(await this.backupToImport.text()) as Data;
    if (d.version !== 1 || !Array.isArray(d.journeys)) throw new Error('This is not a GPS Buddy backup.');
    const result: BackupResult = { journeys: 0, points: 0, photos: 0, skipped: 0, photosFailed: 0, settings: (d as { settings?: string }).settings ?? null };
    for (const j of d.journeys) {
      if (this.data.journeys.some((x) => x.id === j.id)) {
        result.skipped++;
        continue;
      }
      this.data.journeys.push({ ...j, status: 'finished' });
      this.data.points[j.id] = d.points[j.id] ?? [];
      this.data.events[j.id] = d.events[j.id] ?? [];
      const photos = d.photos.filter((p) => p.journeyId === j.id);
      this.data.photos.push(...photos);
      result.journeys++;
      result.points += this.data.points[j.id]!.length;
      result.photos += photos.length;
    }
    this.data.nextId = Math.max(this.data.nextId, d.nextId);
    this.dirty = true;
    return result;
  }
  async saveText({ name, text }: { name: string; text: string }) {
    return this.file(name, new Blob([text]));
  }
  async saveImage({ name, base64 }: { name: string; base64: string }) {
    return this.file(name, await (await fetch(`data:image/png;base64,${base64}`)).blob());
  }
  async shareFile(o: { uri: string; title: string }): Promise<void> {
    this.shared.push(o);
  }

  // Phone

  async problemReport({ appErrors }: { appErrors: string[] }): Promise<{ text: string }> {
    return { text: ['GPS Buddy problem report', 'Version: browser test', `Phone: ${navigator.userAgent}`, `Permissions: ${JSON.stringify(this.permissions)}`, `Journeys: ${this.data.journeys.length}`, 'Errors:', ...appErrors].join('\n') };
  }
  async openBatterySettings(): Promise<{ opened: string }> {
    return { opened: 'battery' };
  }
  async openAppSettings(): Promise<void> {}
  async openLocationSettings(): Promise<void> {}
  async deviceInfo() {
    return { manufacturer: 'Browser', model: 'Test', android: '-', version: __APP_VERSION__, batteryUnrestricted: false };
  }
  async setUnits(): Promise<void> {}
  async keepScreenOn(): Promise<void> {}
  async setBrightness(): Promise<void> {}
}
