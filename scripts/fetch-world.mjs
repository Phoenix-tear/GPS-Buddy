// Downloads a low-detail satellite and terrain map of the whole world for the app itself, so the globe is never blank.
// Runs in the GitHub build (with a cache). Gentle: at most 4 requests at once, waits between retries, continues where it stopped.
// Terrain is stored in whole metres with the sea at 0, which makes the files several times smaller.
import fs from 'node:fs';
import path from 'node:path';
import { decodePng, encodePng } from './data/png.mjs';

const OUT = path.resolve('android/app/src/main/assets/world-tiles');
const AGENT = 'GPSBuddy/build (+https://github.com/Phoenix-tear/GPS-Buddy)';
const MAX_ZOOM = { satellite: 5, terrain: 5 };
const url = {
  satellite: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`,
  terrain: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
};
const ext = { satellite: 'jpg', terrain: 'png' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function smaller(png) {
  const { width, height, channels, data } = decodePng(png);
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const c = i * channels;
    const h = Math.max(0, Math.round(data[c] * 256 + data[c + 1] + data[c + 2] / 256 - 32768)) + 32768;
    rgb[i * 3] = h >> 8;
    rgb[i * 3 + 1] = h & 255;
  }
  return encodePng(width, height, rgb);
}

async function load({ source, z, x, y }) {
  const file = path.join(OUT, source, `${z}`, `${x}`, `${y}.${ext[source]}`);
  if (fs.existsSync(file)) return fs.statSync(file).size;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) await wait(1000 * 2 ** attempt);
    const res = await fetch(url[source](z, x, y), { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!res?.ok) continue;
    const raw = Buffer.from(await res.arrayBuffer());
    // Where the satellite server has no picture (Antarctica), it sends a tiny white PNG.
    const png = raw.subarray(1, 4).toString() === 'PNG' && raw.toString('latin1', raw.length - 8, raw.length - 4) === 'IEND';
    const jpeg = raw[0] === 0xff && raw[1] === 0xd8 && raw.at(-2) === 0xff && raw.at(-1) === 0xd9;
    const good = png || (source === 'satellite' && jpeg);
    if (!good) continue;
    const body = source === 'terrain' ? smaller(raw) : raw;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.part`, body);
    fs.renameSync(`${file}.part`, file);
    return body.length;
  }
  throw new Error(`Could not download ${source} ${z}/${x}/${y}`);
}

const queue = [];
for (const source of Object.keys(url)) for (let z = 0; z <= MAX_ZOOM[source]; z++) for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) queue.push({ source, z, x, y });
const total = queue.length;
const bytes = { satellite: 0, terrain: 0 };
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let t = queue.shift(); t; t = queue.shift()) bytes[t.source] += await load(t);
}));
console.log(`World map ready: ${total} tiles, satellite ${(bytes.satellite / 1e6).toFixed(1)} MB, terrain ${(bytes.terrain / 1e6).toFixed(1)} MB`);
