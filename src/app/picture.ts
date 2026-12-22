// Flat pictures of a route: for the list, and for the card that can be shared.
import { rampColor, colorValue } from '../core/colors';
import { unwrapLons, type LatLon } from '../core/geo';
import type { Mode, Point } from '../core/model';
import { breaksBefore } from '../core/replay';
import { loadTile } from '../map/protocol';
import { readPoints } from '../data/journeys';
import type { Journey } from '../recorder/types';

const TILE = 256;
const project = (lon: number, lat: number): [number, number] => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};

/** Draws satellite tiles and the coloured route into a rectangle. area: what must be visible, if the points are not. */
export async function drawRoute(ctx: CanvasRenderingContext2D, w: number, h: number, points: readonly Point[], mode: Mode, opts: { pad?: number; line?: number; maxZoom?: number; area?: readonly LatLon[] } = {}): Promise<void> {
  const { pad = 0.16, line = 4, maxZoom = 12 } = opts;
  ctx.fillStyle = '#0b1c30';
  ctx.fillRect(0, 0, w, h);
  const all: readonly LatLon[] = points.length > 0 ? points : (opts.area ?? []);
  if (all.length === 0) return;
  const lons = unwrapLons(all.map((p) => p.lon));
  const xy = all.map((p, i) => project(lons[i]!, p.lat));
  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  const [x0, x1, y0, y1] = [low(xs), high(xs), low(ys), high(ys)];
  const world = Math.min((w * (1 - 2 * pad)) / Math.max(1e-9, x1 - x0), (h * (1 - 2 * pad)) / Math.max(1e-9, y1 - y0), TILE * 2 ** maxZoom);
  const z = Math.max(0, Math.min(maxZoom, Math.ceil(Math.log2(world / TILE) - 0.35)));
  const n = 2 ** z;
  const size = world / n;
  const ox = w / 2 - ((x0 + x1) / 2) * world;
  const oy = h / 2 - ((y0 + y1) / 2) * world;
  const jobs: Promise<void>[] = [];
  for (let ty = Math.max(0, Math.floor(-oy / size)); ty < Math.min(n, (h - oy) / size); ty++) {
    for (let tx = Math.floor(-ox / size); tx < (w - ox) / size; tx++) {
      jobs.push(loadTile('satellite', { z, x: ((tx % n) + n) % n, y: ty }).then((img) => {
        if (img instanceof ImageBitmap) ctx.drawImage(img, Math.floor(ox + tx * size), Math.floor(oy + ty * size), Math.ceil(size) + 1, Math.ceil(size) + 1);
      }, () => {}));
    }
  }
  await Promise.all(jobs);
  if (points.length === 0) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const at = (i: number): [number, number] => [ox + xy[i]![0] * world, oy + xy[i]![1] * world];
  for (const pass of [0, 1]) {
    ctx.lineWidth = pass ? line : line * 1.9;
    for (let i = 1; i < points.length; i++) {
      const gap = breaksBefore(points[i]!);
      ctx.setLineDash(gap ? [line * 1.5, line * 2] : []);
      ctx.strokeStyle = pass ? rampColor(colorValue(points[i]!, mode, 'altitude')) : 'rgb(4 12 22 / 0.65)';
      ctx.beginPath();
      ctx.moveTo(...at(i - 1));
      ctx.lineTo(...at(i));
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  for (const [i, fill] of [[0, '#ffffff'], [points.length - 1, '#ffb238']] as const) {
    ctx.beginPath();
    ctx.arc(...at(i), line * 1.7, 0, 7);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = line * 0.6;
    ctx.strokeStyle = '#07111f';
    ctx.stroke();
  }
}
const low = (v: number[]) => v.reduce((a, b) => Math.min(a, b), Infinity);
const high = (v: number[]) => v.reduce((a, b) => Math.max(a, b), -Infinity);

const made = new Map<string, Promise<string>>();
/** Small picture for the list. Made once for each start of the app. */
export function thumbnail(j: Journey): Promise<string> {
  const key = `${j.id}/${j.mode}`;
  let p = made.get(key);
  if (!p) {
    p = (async () => {
      const points = await readPoints({ id: j.id, maxPoints: 300 });
      const c = document.createElement('canvas');
      c.width = 224;
      c.height = 224;
      await drawRoute(c.getContext('2d')!, 224, 224, points, j.mode, { line: 6 });
      return c.toDataURL('image/jpeg', 0.82);
    })();
    made.set(key, p);
  }
  return p;
}
