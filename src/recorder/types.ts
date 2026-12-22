// The contract between the app and the Recorder plugin. Kotlin (RecorderPlugin.kt) and the browser mock both follow it.
// Units are SI and UTC everywhere.
import type { LatLon } from '../core/geo';
import type { Mode, Point, RawFix } from '../core/model';
import type { Stats } from '../core/stats';
import type { Detail, Source } from '../core/tiles';
import type { UnitSystem } from '../core/units';

export interface Place extends LatLon {
  name: string;
  /** Airport code, if the place is an airport. */
  iata?: string;
  /** ISO country code. */
  country?: string;
}

export type JourneyStatus = 'recording' | 'paused' | 'finished';

export interface Journey {
  id: string;
  /** Empty until a name is made or typed. */
  name: string;
  mode: Mode;
  status: JourneyStatus;
  isDemo: boolean;
  startedAt: number;
  endedAt: number | null;
  startZone: string;
  endZone: string | null;
  origin: Place | null;
  destination: Place | null;
  plannedRoute: LatLon[] | null;
  seatSide: 'left' | 'right' | null;
  notes: string;
  stats: Stats;
  /** ISO codes in the order they were crossed. Null until worked out. */
  countries: string[] | null;
  photoCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface StartOptions {
  mode: Mode;
  isDemo?: boolean;
  name?: string;
  origin?: Place | null;
  destination?: Place | null;
  plannedRoute?: LatLon[] | null;
  seatSide?: 'left' | 'right' | null;
  zone: string;
  /** Start time of a simulated journey. Ignored for real ones. */
  demoStart?: { t: number; mono: number };
}

export type JourneyPatch = Partial<Pick<Journey, 'name' | 'mode' | 'notes' | 'origin' | 'destination' | 'plannedRoute' | 'seatSide' | 'countries' | 'endZone'>>;

export interface StoredPoint extends Point {
  id: number;
}

/** Points travel as plain rows, because names in every point would make long journeys several times larger. */
export type PointRow = [
  id: number, t: number, mono: number, lat: number, lon: number, altRaw: number | null, altMsl: number | null, speed: number | null,
  heading: number | null, hAcc: number | null, vAcc: number | null, sats: number | null, pressure: number | null, flags: number,
];

export function fromRow(r: PointRow): StoredPoint {
  return { id: r[0], t: r[1], mono: r[2], lat: r[3], lon: r[4], altRaw: r[5], altMsl: r[6], speed: r[7], heading: r[8], hAcc: r[9], vAcc: r[10], sats: r[11], pressure: r[12], flags: r[13] };
}
export function toRow(p: StoredPoint): PointRow {
  return [p.id, p.t, p.mono, p.lat, p.lon, p.altRaw, p.altMsl, p.speed, p.heading, p.hAcc, p.vAcc, p.sats, p.pressure, p.flags];
}

export interface PointQuery {
  id: string;
  /** Only points with a larger id. Used for pages and for catching up. */
  afterId?: number;
  fromTime?: number;
  toTime?: number;
  /** Thins the whole result evenly to about this many. First and last points and points after gaps are always kept. */
  maxPoints?: number;
}

export interface PointPage {
  rows: PointRow[];
  /** Pass as afterId to get the next page. Null when this was the last page. */
  next: number | null;
  /** Number of stored points in the asked range. */
  total: number;
}

export type EventType = 'gap_start' | 'gap_end' | 'moment' | 'takeoff' | 'landing' | 'service_restart' | 'pause' | 'resume';
export interface JourneyEvent {
  id: number;
  t: number;
  type: EventType;
  data: string;
}

export interface Photo {
  id: string;
  journeyId: string | null;
  t: number;
  cleanUri: string;
  stampedUri: string;
  /** Address that an <img> in the app can show. */
  src: string;
  cleanSrc: string | null;
  lat: number | null;
  lon: number | null;
  altMsl: number | null;
  speed: number | null;
  fixAgeMs: number | null;
}

export interface RecorderState {
  /** "interrupted": an unfinished journey exists, but nothing is recording it. */
  status: 'idle' | 'recording' | 'paused' | 'interrupted';
  journey: Journey | null;
  lastPointId: number | null;
  /** From the monotonic clock. Null without a recorded position, and for demos. */
  lastPointAgeMs: number | null;
}

export type Permission = 'granted' | 'denied' | 'prompt';
export interface GpsStatus {
  permission: Permission;
  /** Location is switched on in the phone's settings. */
  enabled: boolean;
  searching: boolean;
  satsSeen: number;
  satsUsed: number;
  /** How long the search without a position has lasted. */
  searchingMs: number;
  pressure: number | null;
  /** Where the phone is, also when nothing is recorded. */
  position: (LatLon & { hAcc: number | null; ageMs: number }) | null;
}

/** Tiles of one source and zoom: x and y one after the other. */
export interface TileGroup {
  source: Source;
  z: number;
  xy: number[];
}

export type RegionStatus = 'new' | 'downloading' | 'paused' | 'waiting' | 'part_done' | 'ready' | 'failed';
export interface Region {
  id: string;
  name: string;
  mode: Mode;
  detail: Detail;
  line: LatLon[];
  stops: Place[];
  status: RegionStatus;
  /** Why it waits or failed, in plain words. */
  message: string;
  tilesTotal: number;
  tilesDone: number;
  bytes: number;
  bytesEstimated: number;
  /** Large areas are several downloads, each started by the user (OpenFreeMap's rules). */
  parts: number;
  /** Number of finished parts. */
  partsDone: number;
  wifiOnly: boolean;
  verifiedAt: number | null;
  createdAt: number;
}

export interface NewRegion {
  name: string;
  mode: Mode;
  detail: Detail;
  line: LatLon[];
  stops: Place[];
  /** One entry for each download. */
  parts: TileGroup[][];
  bytesEstimated: number;
}

export interface RegionEstimate {
  tiles: number;
  /** Tiles that other saved maps already have. */
  alreadySaved: number;
  freeBytes: number;
  /** Measured average size per tile, "source/zoom" to bytes. Only for what was downloaded before. */
  measured: Record<string, number>;
}

export interface StorageInfo {
  regionBytes: number;
  cacheBytes: number;
  cacheLimit: number;
  databaseBytes: number;
  freeBytes: number;
}

export interface PhotoInput {
  journeyId: string | null;
  t: number;
  /** JPEG, base64 without a prefix. */
  clean: string;
  stamped: string;
  point: Pick<Point, 'lat' | 'lon' | 'altMsl' | 'speed' | 'heading' | 't'> | null;
  /** The position of a demo is not written into the photo file. */
  isDemo: boolean;
}

export interface BackupResult {
  journeys: number;
  points: number;
  photos: number;
  /** Journeys that were on the phone already. They are not changed. */
  skipped: number;
  /** Photos that could not be saved, for example because the phone is full. Restoring again tries them again. */
  photosFailed: number;
  settings: string | null;
}

export interface SavedFile {
  /** Only for backups: a copy is in Downloads/GPS Buddy. */
  inDownloads?: boolean;
  uri: string;
  name: string;
  bytes: number;
}

export interface RecorderEvents {
  fix: { journeyId: string; row: PointRow };
  gpsStatus: GpsStatus;
  stateChanged: RecorderState;
  downloadProgress: Region;
  error: { code: string; message: string };
}

export interface Recorder {
  start(o: StartOptions): Promise<RecorderState>;
  stop(o?: { zone: string }): Promise<RecorderState>;
  pause(): Promise<RecorderState>;
  resume(): Promise<RecorderState>;
  getState(): Promise<RecorderState>;
  markMoment(o: { note: string }): Promise<void>;
  /** Simulated positions, handled by exactly the same code as real ones. Only accepted for demo journeys. */
  feedDemo(o: { fixes: RawFix[] }): Promise<void>;

  /** Satellite search without recording, for the status on the map screen. */
  watchGps(o: { on: boolean }): Promise<GpsStatus>;
  requestPermission(o: { what: 'location' | 'notifications' | 'camera' }): Promise<{ result: Permission }>;
  checkPermissions(): Promise<{ location: Permission; notifications: Permission; camera: Permission }>;

  listJourneys(o: { includeDemo: boolean }): Promise<{ journeys: Journey[] }>;
  getJourney(o: { id: string }): Promise<{ journey: Journey; events: JourneyEvent[]; photos: Photo[] }>;
  getPoints(o: PointQuery): Promise<PointPage>;
  updateJourney(o: { id: string; patch: JourneyPatch }): Promise<{ journey: Journey }>;
  deleteJourney(o: { id: string }): Promise<void>;
  restoreJourney(o: { id: string }): Promise<void>;

  estimateRegion(o: { parts: TileGroup[][] }): Promise<RegionEstimate>;
  createRegion(o: NewRegion): Promise<{ region: Region }>;
  /** Starts the next part. */
  downloadRegion(o: { id: string; wifiOnly: boolean }): Promise<{ region: Region }>;
  pauseDownload(o: { id: string }): Promise<{ region: Region }>;
  resumeDownload(o: { id: string; wifiOnly: boolean }): Promise<{ region: Region }>;
  deleteRegion(o: { id: string }): Promise<void>;
  /** Opens every file of the region and checks it. */
  verifyRegion(o: { id: string }): Promise<{ region: Region; missing: number }>;
  listRegions(): Promise<{ regions: Region[] }>;
  storageInfo(): Promise<StorageInfo>;
  /** One map tile: from a saved map, the cache, or the internet if allowed. Null when none of them has it. */
  getTile(o: { source: Source; z: number; x: number; y: number; network: boolean }): Promise<ArrayBuffer | null>;
  clearCache(): Promise<void>;

  savePhoto(o: PhotoInput): Promise<{ photo: Photo }>;
  /** The phone's own camera app. Null when the user went back. */
  systemCamera(): Promise<{ jpeg: string | null }>;
  exportBackup(o: { photos: boolean; settings: string }): Promise<SavedFile>;
  importBackup(): Promise<BackupResult | { cancelled: true }>;
  saveText(o: { name: string; text: string }): Promise<SavedFile>;
  saveImage(o: { name: string; base64: string }): Promise<SavedFile>;
  shareFile(o: { uri: string; title: string }): Promise<void>;
  problemReport(o: { appErrors: string[] }): Promise<{ text: string }>;
  openBatterySettings(): Promise<{ opened: string }>;
  openAppSettings(): Promise<void>;
  openLocationSettings(): Promise<void>;
  deviceInfo(): Promise<{ manufacturer: string; model: string; android: string; version: string; batteryUnrestricted: boolean }>;
  /** Used by the notification, which works without the web view. */
  setUnits(o: { units: UnitSystem }): Promise<void>;
  keepScreenOn(o: { on: boolean }): Promise<void>;
  /** 0 to 1, or -1 for the phone's own brightness. */
  setBrightness(o: { value: number }): Promise<void>;

  addListener<K extends keyof RecorderEvents>(name: K, fn: (e: RecorderEvents[K]) => void): Promise<{ remove(): Promise<void> }>;
}
