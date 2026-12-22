// Test page for the risky part: globe, terrain, satellite, a plane at 11,000 m and its trail. See spec section D.
import { Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '../../src/map/engine';
import { bearing, destination } from '../../src/core/geo';
import { airliner } from '../../src/three/airliner';
import { SceneLayer } from '../../src/three/scene-layer';

const origin = location.origin;
const map = new MapLibreMap({
  container: 'map',
  style: {
    version: 8,
    projection: { type: 'vertical-perspective' },
    sources: {
      sat: { type: 'raster', tiles: [`${origin}/tiles/satellite/{z}/{x}/{y}`], tileSize: 256, maxzoom: 13 },
      dem: { type: 'raster-dem', tiles: [`${origin}/tiles/terrain/{z}/{x}/{y}`], tileSize: 256, maxzoom: 12, encoding: 'terrarium' },
    },
    layers: [
      { id: 'space', type: 'background', paint: { 'background-color': '#0b1a2c' } },
      { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-fade-duration': 0 } },
    ],
    terrain: { source: 'dem', exaggeration: 1.3 },
    sky: { 'sky-color': '#3f7fc4', 'horizon-color': '#cfe3f5', 'fog-color': '#b7cfe6', 'fog-ground-blend': 0.6, 'horizon-fog-blend': 0.6, 'sky-horizon-blend': 0.7, 'atmosphere-blend': 0.9 },
  },
  center: [77.3, 32.2],
  zoom: 2,
  maxPitch: 85,
  attributionControl: false,
  centerClampedToGround: false,
  canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
});
const scene = new SceneLayer();
scene.view.exaggeration = 1.3;
scene.setVehicle(airliner('#ffb238'), 40);
const at = { lat: 32.6, lon: 77.35 };
const track = [];
for (let km = 400; km >= 0; km -= 2) {
  const p = destination(at, 190 + km / 20, km * 1000);
  const alt = 11000 - Math.max(0, km - 120) * 34;
  track.push({ ...p, altM: alt, value: alt / 12000 });
}
const hdg = bearing(track.at(-2)!, at);
scene.pose = { ...at, altM: 11000, headingDeg: hdg, pitchDeg: 2, rollDeg: 12 };
scene.trail.set(track);

const views = {
  globe: { center: [77.3, 25], zoom: 1.6, pitch: 0, bearing: 0, elevation: 0 },
  far: { center: [77.35, 32.6], zoom: 5, pitch: 50, bearing: 20, elevation: 0 },
  chase: { center: [at.lon, at.lat], zoom: 10.3, pitch: 72, bearing: hdg - 25, elevation: 11000 * 1.3 },
  side: { center: [at.lon, at.lat - 0.3], zoom: 8.5, pitch: 68, bearing: 80, elevation: 6000 },
  close: { center: [at.lon, at.lat], zoom: 12.5, pitch: 74, bearing: hdg - 60, elevation: 11000 * 1.3 },
} as const;
const errors: string[] = [];
map.on('error', (e) => errors.push(String(e.error?.message ?? e)));
Object.assign(window, {
  proof: {
    errors,
    ready: () => new Promise<void>((done) => (map.loaded() ? done() : map.once('load', () => done()))),
    show: async (name: keyof typeof views) => {
      map.jumpTo(views[name] as never);
      const start = performance.now();
      await new Promise<void>((done) => { map.once('idle', () => done()); map.triggerRepaint(); });
      return { ms: Math.round(performance.now() - start), ground: map.queryTerrainElevation([at.lon, at.lat]), zoom: map.getZoom(), scale: scene.vehicleScale };
    },
  },
});
map.on('load', () => map.addLayer(scene));
