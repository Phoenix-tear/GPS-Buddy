// The one map of the app. It stays alive the whole time and is moved between screens.
import { Map as MapLibreMap, type GeoJSONSource, LngLat, LngLatBounds } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './engine';
import { colorValue, rampColor, type ColorBy } from '../core/colors';
import { greatCircleLine, unwrapLons, type LatLon } from '../core/geo';
import { FLAG, type Mode, type Point } from '../core/model';
import { Thinner } from '../core/numbers';
import type { Place } from '../recorder/types';
import { SceneLayer } from '../three/scene-layer';
import { makeVehicle } from '../three/vehicles';
import { avoidGround, followCamera, Smooth, type CameraMode, type Frame, type Wishes } from './cameras';
import { installProtocol } from './protocol';
import { buildStyle, EXAGGERATION, LAND_TRAIL, rasterPaint, ROUTE, skyFor, type Theme } from './style';

export interface MapOptions {
  theme: Theme;
  battery: boolean;
}
/** Called for every drawn frame. Null means: nothing to follow. */
export type FrameSource = (now: number) => Frame | null;

const MIN_GAP: Record<Mode, number> = { plane: 1500, ship: 400, train: 60, car: 40, bike: 20, walk: 8 };
const feature = (coordinates: number[][], properties: object = {}) => ({ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates }, properties });
const collection = (features: object[]) => ({ type: 'FeatureCollection', features }) as Parameters<GeoJSONSource['setData']>[0];

export class MapView {
  readonly element = document.createElement('div');
  readonly scene = new SceneLayer();
  private map: MapLibreMap | null = null;
  private options: MapOptions = { theme: 'dark', battery: false };
  private source: FrameSource | null = null;
  private mode: Mode = 'plane';
  private colorBy: ColorBy = 'altitude';
  private camera: CameraMode = 'free';
  private wish: Wishes = { zoom: 0, bearing: 0 };
  private raf = 0;
  private lastFrame = 0;
  private idleFrames = 0;
  private lastPose = '';
  private covered = false;
  private readonly bearing = new Smooth(1.6, true);
  private readonly ground = new Smooth(0.8);
  private readonly pitch = new Smooth(0.6);
  private readonly height = new Smooth(0.25);
  /** Points of the trail that are drawn, thinned. */
  private shown: Point[] = [];
  private thinner = new Thinner(1000);
  private landDirty = false;
  private landDrawnAt = 0;
  private errors: string[] = [];
  onCamera: (mode: CameraMode) => void = () => {};
  onTap: ((p: LatLon) => void) | null = null;
  /** Reported to the problem report. */
  onError: (message: string) => void = () => {};

  start(options: MapOptions): void {
    this.options = options;
    this.element.className = 'map';
    installProtocol();
    const map = new MapLibreMap({
      container: this.element, style: buildStyle(options.theme), center: [78, 24], zoom: 1.7, maxPitch: 85, attributionControl: false,
      centerClampedToGround: true, pixelRatio: this.ratio(), canvasContextAttributes: { antialias: !options.battery, powerPreference: 'low-power' }, fadeDuration: 150, maxTileCacheZoomLevels: 3,
    });
    this.map = map;
    this.scene.view.exaggeration = EXAGGERATION;
    map.on('error', (e) => {
      const m = String(e.error?.message ?? 'unknown');
      if (m === 'No tile' || m === 'Aborted') return;
      this.errors.push(m);
      this.onError(`Map: ${m}`);
    });
    map.on('style.load', () => {
      if (!map.getLayer(this.scene.id)) map.addLayer(this.scene);
      this.applyTheme();
      this.redrawLand(true);
    });
    map.on('click', (e) => this.onTap?.({ lat: e.lngLat.lat, lon: ((((e.lngLat.lng + 180) % 360) + 360) % 360) - 180 }));
    this.scene.beforeDraw = null;
    this.watchGestures();
    document.addEventListener('visibilitychange', () => this.setHidden(this.covered));
    // A moment later, so the recorder has noticed the new connection too.
    window.addEventListener('online', () => window.setTimeout(() => this.reloadTiles(), 1500));
  }

  /** After the internet came back or was switched off, so that no old cut-outs stay. */
  reloadTiles(): void {
    for (const s of ['satellite', 'terrain', 'vector']) if (this.map?.getSource(s)) this.map.refreshTiles(s);
  }

  get ready(): boolean {
    return !!this.map?.isStyleLoaded();
  }
  get raw(): MapLibreMap | null {
    return this.map;
  }

  private ratio(): number {
    return this.options.battery ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  }

  setOptions(o: MapOptions): void {
    const before = this.options;
    this.options = o;
    if (before.battery !== o.battery) this.map?.setPixelRatio(this.ratio());
    if (before.theme !== o.theme) this.applyTheme();
    this.wake();
  }
  private applyTheme(): void {
    const map = this.map;
    if (!map?.getLayer('satellite')) return;
    for (const [k, v] of Object.entries(rasterPaint(this.options.theme))) map.setPaintProperty('satellite', k as 'raster-opacity', v);
    map.setSky(skyFor(this.options.theme));
    this.scene.view.brightness = this.options.theme === 'cabin' ? 0.35 : 1;
    const dim = this.options.theme === 'cabin' ? 0.55 : 1;
    for (const id of ['city', 'capital', 'country', 'village', 'peak', 'range', 'sea', 'road-name']) if (map.getLayer(id)) map.setPaintProperty(id, 'text-opacity', dim);
  }

  /** Puts the map into a screen. */
  attach(parent: HTMLElement): void {
    parent.prepend(this.element);
    this.map?.resize();
    this.wake();
  }
  /** Space that is covered by controls, so the vehicle is in the middle of what is visible. */
  setInsets(top: number, bottom: number): void {
    this.map?.setPadding({ top, bottom, left: 0, right: 0 });
    this.wake();
  }

  private get paused(): boolean {
    return this.covered || document.hidden;
  }
  /** Covered by another screen, or the phone's screen is off: draw nothing at all. */
  setHidden(hidden: boolean): void {
    this.covered = hidden;
    if (this.paused) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else this.wake();
  }

  // Trail

  setTrack(points: readonly Point[], mode: Mode, colorBy: ColorBy): void {
    this.mode = mode;
    this.colorBy = colorBy;
    this.thinner = new Thinner(MIN_GAP[mode]);
    this.shown = points.filter((p, i) => this.thinner.keep(p) || i === points.length - 1);
    this.scene.trail.clear();
    if (mode === 'plane') this.shown.forEach((p) => this.scene.trail.append(this.trailPoint(p)));
    this.redrawLand(true);
    this.map?.triggerRepaint();
  }
  addPoint(p: Point): void {
    if (!this.thinner.keep(p)) return;
    this.shown.push(p);
    if (this.mode === 'plane') this.scene.trail.append(this.trailPoint(p));
    else this.landDirty = true;
  }
  /** Vehicle and trail for a mode. */
  setVehicle(mode: Mode, brightness = 1): void {
    this.mode = mode;
    const v = makeVehicle(mode);
    this.scene.setVehicle(v.model, v.lengthM);
    this.scene.view.vehiclePx = 92 * v.size;
    this.scene.view.lineWidth = 5.5 * brightness;
  }
  private trailPoint(p: Point) {
    return { lat: p.lat, lon: p.lon, altM: Math.max(0, p.altMsl ?? p.altRaw ?? 0), value: colorValue(p, this.mode, this.colorBy), breakBefore: (p.flags & (FLAG.AFTER_GAP | FLAG.AFTER_PAUSE)) !== 0 };
  }

  /** On land and sea the trail lies on the ground. Pieces with the same colour are one line. */
  private redrawLand(now = false): void {
    const src = this.map?.getSource(LAND_TRAIL) as GeoJSONSource | undefined;
    if (!src) return;
    const t = performance.now();
    if (!now && (!this.landDirty || t - this.landDrawnAt < 1500)) return;
    this.landDirty = false;
    this.landDrawnAt = t;
    if (this.mode === 'plane') return void src.setData(collection([]));
    const lons = unwrapLons(this.shown.map((p) => p.lon));
    const out: object[] = [];
    let line: number[][] = [];
    let bucket = -1;
    const close = () => line.length > 1 && out.push(feature(line, { color: rampColor(bucket / 14) }));
    this.shown.forEach((p, i) => {
      const at = [lons[i]!, p.lat];
      const b = Math.round(colorValue(p, this.mode, this.colorBy) * 14);
      if ((p.flags & (FLAG.AFTER_GAP | FLAG.AFTER_PAUSE)) !== 0) {
        close();
        line = [at];
      } else if (b !== bucket && line.length > 0) {
        line.push(at);
        close();
        line = [at];
      } else line.push(at);
      bucket = b;
    });
    close();
    src.setData(collection(out));
  }

  /** Dashed way since the last real position. Only drawn, never stored. */
  setEstimate(line: readonly (LatLon & { altM: number })[] | null): void {
    const e = this.scene.estimate;
    e.clear();
    e.curtain = false;
    if (line) line.forEach((p, i) => e.append({ ...p, value: 0.75, breakBefore: i % 2 === 0 }));
  }

  setRoute(line: readonly LatLon[] | null): void {
    const src = this.map?.getSource(ROUTE) as GeoJSONSource | undefined;
    if (!src) return void this.map?.once('load', () => this.setRoute(line));
    if (!line || line.length < 2) return void src.setData(collection([]));
    const dense = greatCircleLine(line, 60_000);
    const lons = unwrapLons(dense.map((p) => p.lon));
    src.setData(collection([feature(dense.map((p, i) => [lons[i]!, p.lat]))]));
  }
  setPlaces(places: readonly (LatLon & { name: string })[]): void {
    const src = this.map?.getSource('points') as GeoJSONSource | undefined;
    if (!src) return void this.map?.once('load', () => this.setPlaces(places));
    src.setData(collection(places.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { n: p.name } }))));
  }
  /** Marks the squares of a map download. */
  setArea(polygons: number[][][]): void {
    const src = this.map?.getSource('area') as GeoJSONSource | undefined;
    if (!src) return void this.map?.once('load', () => this.setArea(polygons));
    src.setData(collection(polygons.length ? [{ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: polygons.map((r) => [r]) }, properties: {} }] : []));
  }

  // Camera

  setCamera(mode: CameraMode): void {
    if (mode !== this.camera) {
      this.wish = { zoom: 0, bearing: 0 };
      this.pitch.reset();
      this.map?.setCenterClampedToGround(mode === 'free');
    }
    this.camera = mode;
    this.onCamera(mode);
    this.wake();
  }
  get cameraMode(): CameraMode {
    return this.camera;
  }
  fit(points: readonly LatLon[], maxZoom = 11, pitch = 0): void {
    const map = this.map;
    if (!map || points.length === 0) return;
    this.setCamera('free');
    const lons = unwrapLons(points.map((p) => p.lon));
    const b = new LngLatBounds();
    points.forEach((p, i) => b.extend(new LngLat(lons[i]!, p.lat)));
    const c = map.cameraForBounds(b, { padding: { top: 60, bottom: 40, left: 40, right: 40 }, maxZoom });
    if (c) map.easeTo({ center: c.center!, zoom: Math.min(maxZoom, c.zoom ?? 5), pitch, bearing: 0, duration: 900 });
  }
  /** Nothing to follow any more: slowly back to the globe. */
  overview(): void {
    if (this.camera === 'free') return;
    this.setCamera('free');
    this.map?.easeTo({ zoom: 3, pitch: 0, bearing: 0, duration: 1600 });
  }
  flyTo(p: LatLon, zoom: number): void {
    this.setCamera('free');
    this.map?.easeTo({ center: [p.lon, p.lat], zoom, duration: 1200 });
  }

  /** While following, one finger releases the camera, two fingers zoom and turn without releasing it. */
  private watchGestures(): void {
    let start: { x: number; y: number } | null = null;
    let pair: { d: number; a: number } | null = null;
    const two = (t: TouchList) => {
      const dx = t[1]!.clientX - t[0]!.clientX;
      const dy = t[1]!.clientY - t[0]!.clientY;
      return { d: Math.hypot(dx, dy), a: (Math.atan2(dy, dx) * 180) / Math.PI };
    };
    const following = () => this.camera !== 'free' && this.source !== null;
    const o = { capture: true, passive: true };
    const el = this.element;
    el.addEventListener('touchstart', (e) => {
      start = e.touches.length === 1 ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } : null;
      pair = e.touches.length === 2 ? two(e.touches) : null;
    }, o);
    el.addEventListener('touchmove', (e) => {
      if (!following()) return;
      if (e.touches.length === 1 && start && Math.hypot(e.touches[0]!.clientX - start.x, e.touches[0]!.clientY - start.y) > 12) this.setCamera('free');
      if (e.touches.length === 2 && pair) {
        const now = two(e.touches);
        this.wish.zoom = Math.max(-9, Math.min(5, this.wish.zoom + Math.log2(now.d / pair.d)));
        this.wish.bearing -= ((now.a - pair.a + 540) % 360) - 180;
        pair = now;
        this.wake();
        e.stopPropagation();
      }
    }, o);
    el.addEventListener('mousedown', (e) => (start = { x: e.clientX, y: e.clientY }), o);
    el.addEventListener('mousemove', (e) => {
      if (following() && e.buttons && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) this.setCamera('free');
    }, o);
    el.addEventListener('wheel', (e) => {
      if (!following()) return;
      this.wish.zoom = Math.max(-9, Math.min(5, this.wish.zoom - e.deltaY / 400));
      this.wake();
      e.stopPropagation();
    }, o);
  }

  // Frames

  follow(source: FrameSource | null): void {
    this.source = source;
    this.bearing.reset();
    this.ground.reset();
    this.height.reset();
    if (!source) {
      this.scene.pose = null;
      this.setEstimate(null);
      this.map?.triggerRepaint();
    }
    this.wake();
  }

  /** Starts the frame loop again. It stops by itself when nothing moves. */
  wake(): void {
    this.idleFrames = 0;
    if (!this.raf && !this.paused && this.source) this.raf = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    const { map, source } = this;
    if (!map || !source || this.paused) return;
    const frameMs = this.options.battery ? 66 : 33;
    if (now - this.lastFrame < frameMs - 4) {
      this.raf = requestAnimationFrame(this.tick);
      return;
    }
    const dt = Math.min(500, now - this.lastFrame);
    this.lastFrame = now;
    const f = source(now);
    if (f && map.isStyleLoaded() !== undefined) this.draw(map, f, dt);
    this.redrawLand();
    // A second without any change: wait for the next position instead of drawing the same picture again.
    const pose = f ? `${f.lat.toFixed(6)},${f.lon.toFixed(6)},${f.altM.toFixed(1)},${this.bearing.value?.toFixed(1)},${f.rollDeg.toFixed(1)},${this.ground.value?.toFixed(0)},${this.wish.zoom},${this.wish.bearing}` : '';
    this.idleFrames = pose === this.lastPose ? this.idleFrames + 1 : 0;
    this.lastPose = pose;
    if (this.idleFrames < 1000 / frameMs) this.raf = requestAnimationFrame(this.tick);
    else window.setTimeout(() => this.wake(), 1000);
  };

  groundAt(p: LatLon): number | null {
    const g = this.map?.queryTerrainElevation([p.lon, p.lat]);
    return g === null || g === undefined ? null : g / EXAGGERATION;
  }

  private draw(map: MapLibreMap, f: Frame, dt: number): void {
    const measured = this.groundAt(f);
    const ground = this.ground.to(measured ?? this.ground.value ?? 0, dt);
    const flying = this.mode === 'plane';
    // GPS altitude can be a little below the drawn ground. The vehicle must never sink into it.
    const altM = flying ? Math.max(f.altM, ground) : this.mode === 'ship' ? 0 : ground;
    const pose = { ...f, altM: this.height.to(altM, dt) };
    this.scene.pose = this.camera === 'pilot' ? null : { lat: f.lat, lon: f.lon, altM: pose.altM, headingDeg: f.heading, pitchDeg: f.pitchDeg, rollDeg: f.rollDeg };
    const bearing = this.bearing.to(f.heading, dt);
    if (this.camera === 'free') {
      map.triggerRepaint();
      return;
    }
    if (this.camera === 'pilot') {
      const eye = Math.max(pose.altM, ground + (flying ? 25 : 3)) * EXAGGERATION;
      const c = map.calculateCameraOptionsFromCameraLngLatAltRotation(new LngLat(f.lon, f.lat), eye, bearing + this.wish.bearing, 80 + Math.min(4, this.wish.zoom));
      map.jumpTo(c);
      return;
    }
    const wanted = followCamera(this.camera, this.mode, pose, ground, EXAGGERATION, this.wish, bearing);
    const c = avoidGround(wanted, this.element.clientHeight, (p) => map.queryTerrainElevation([p.lon, p.lat]));
    map.jumpTo({ center: [c.center.lon, c.center.lat], zoom: c.zoom, bearing: c.bearing, pitch: this.pitch.to(c.pitch, dt), elevation: c.elevation });
  }

  /** For tests: everything that went wrong, and whether the map is complete. */
  report() {
    return { errors: [...this.errors], tilesLoaded: this.map?.areTilesLoaded() ?? false, zoom: this.map?.getZoom(), pitch: this.map?.getPitch(), trail: this.shown.length, camera: this.camera };
  }

  picture(): string | null {
    const map = this.map;
    if (!map) return null;
    map.redraw();
    return map.getCanvas().toDataURL('image/jpeg', 0.8);
  }
}

export const mapView = new MapView();
export const placeText = (p: Place) => (p.iata ? `${p.name} (${p.iata})` : p.name);
