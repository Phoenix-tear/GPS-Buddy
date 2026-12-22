// Makes the road and railway lines for the demo journeys: src/sim/routes.json. The result is committed, so this runs rarely.
// Usage: node scripts/data/make-routes.mjs car.json train.json
// car.json: OSRM route Manali to Keylong. train.json: Overpass, narrow gauge railway ways. Both are OpenStreetMap data (ODbL).
import fs from 'node:fs';
import { tile } from '../../tests/browser/tiles.mjs';
import { decodePng } from './png.mjs';

const R = 6371008.8, RAD = Math.PI / 180;
const dist = (a, b) => 2 * R * Math.asin(Math.sqrt(Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2));

function railway(elements, from, to) {
  const id = (p) => `${p.lat.toFixed(7)},${p.lon.toFixed(7)}`;
  const at = new Map(), next = new Map();
  for (const e of elements) for (let i = 0; i < e.geometry.length; i++) {
    const k = id(e.geometry[i]);
    at.set(k, [e.geometry[i].lon, e.geometry[i].lat]);
    if (!next.has(k)) next.set(k, new Set());
    if (i > 0) { next.get(k).add(id(e.geometry[i - 1])); next.get(id(e.geometry[i - 1])).add(k); }
  }
  // Join track ends that are almost at the same place.
  const ends = [...next].filter(([, n]) => n.size === 1).map(([k]) => k);
  for (const a of ends) for (const b of ends) if (a < b && dist(at.get(a), at.get(b)) < 40) { next.get(a).add(b); next.get(b).add(a); }
  const near = (p) => [...at].reduce((m, [k, q]) => (dist(p, q) < m[1] ? [k, dist(p, q)] : m), [null, Infinity])[0];
  const start = near(from), goal = near(to);
  const best = new Map([[start, 0]]), prev = new Map(), open = new Set([start]);
  while (open.size) {
    let k = null;
    for (const o of open) if (k === null || best.get(o) < best.get(k)) k = o;
    open.delete(k);
    if (k === goal) break;
    for (const n of next.get(k)) {
      const d = best.get(k) + dist(at.get(k), at.get(n));
      if (d < (best.get(n) ?? Infinity)) { best.set(n, d); prev.set(n, k); open.add(n); }
    }
  }
  if (!prev.has(goal)) throw new Error('The railway line has a hole');
  const line = [];
  for (let k = goal; k; k = prev.get(k)) line.unshift(at.get(k));
  return line;
}

function simplify(line, tolerance) {
  if (line.length < 3) return line;
  const [a, b] = [line[0], line.at(-1)];
  const k = Math.cos(a[1] * RAD), bx = (b[0] - a[0]) * k, by = b[1] - a[1], len = Math.hypot(bx, by) || 1e-12;
  let far = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const d = (Math.abs(((line[i][0] - a[0]) * k * by - (line[i][1] - a[1]) * bx) / len)) * RAD * R;
    if (d > far) { far = d; at = i; }
  }
  return far <= tolerance ? [a, b] : [...simplify(line.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(line.slice(at), tolerance)];
}

const images = new Map();
async function height([lon, lat]) {
  const z = 12, n = 2 ** z;
  const fx = ((lon + 180) / 360) * n, fy = ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * n;
  const key = `${Math.floor(fx)}/${Math.floor(fy)}`;
  if (!images.has(key)) images.set(key, decodePng((await tile('terrain', String(z), ...key.split('/'), true)).body));
  const { data, width, channels } = images.get(key);
  const i = (Math.floor((fy % 1) * width) * width + Math.floor((fx % 1) * width)) * channels;
  return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
}

/** Roads and tunnels do not follow every hill top, so slopes are limited and the line is smoothed. */
async function withHeights(line, maxSlope) {
  const h = [];
  for (const p of line) h.push(await height(p));
  const step = line.map((p, i) => (i ? dist(line[i - 1], p) : 0));
  const limit = (h) => {
    for (let i = 1; i < h.length; i++) h[i] = Math.min(h[i], h[i - 1] + step[i] * maxSlope);
    for (let i = h.length - 2; i >= 0; i--) h[i] = Math.min(h[i], h[i + 1] + step[i + 1] * maxSlope);
    return h;
  };
  limit(h);
  const soft = limit(h.map((v, i) => (h[Math.max(0, i - 1)] + v * 2 + h[Math.min(h.length - 1, i + 1)]) / 4));
  return line.map((p, i) => [Number(p[0].toFixed(5)), Number(p[1].toFixed(5)), Number(soft[i].toFixed(1))]);
}

const [carFile, trainFile] = process.argv.slice(2);
const car = JSON.parse(fs.readFileSync(carFile)).routes[0].geometry.coordinates;
const train = railway(JSON.parse(fs.readFileSync(trainFile)).elements, [76.9366, 30.8392], [77.1592, 31.1022]);
const length = (l) => l.reduce((s, p, i) => s + (i ? dist(l[i - 1], p) : 0), 0);
const out = { credit: '© OpenStreetMap contributors (ODbL)', car: await withHeights(simplify(car, 4), 0.08), train: await withHeights(simplify(train, 4), 0.035) };
fs.writeFileSync('src/sim/routes.json', JSON.stringify(out) + '\n');
for (const k of ['car', 'train']) console.log(k, `${(length(out[k]) / 1000).toFixed(1)} km`, out[k].length, 'points, heights', Math.min(...out[k].map((p) => p[2])), Math.max(...out[k].map((p) => p[2])), 'start', out[k][0], 'end', out[k].at(-1));
