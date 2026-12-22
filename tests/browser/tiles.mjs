// Test helper: map tiles from the internet, kept on disk in tests/output/tiles. With online = false only the disk is used.
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('tests/output/tiles');
const agent = 'GPSBuddy/test (+https://github.com/Phoenix-tear/GPS-Buddy)';
const url = {
  satellite: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`,
  terrain: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
};
const type = { satellite: 'image/jpeg', terrain: 'image/png', vector: 'application/x-protobuf' };
let vectorUrl = null;
let running = 0;
const waiting = [];
const slot = async () => {
  if (running >= 4) await new Promise((go) => waiting.push(go));
  running++;
};
const free = () => {
  running--;
  waiting.shift()?.();
};

export async function tile(source, z, x, y, online) {
  if (!type[source] || ![z, x, y].every((v) => /^\d+$/.test(v))) return null;
  const file = path.join(dir, source, z, x, y);
  if (fs.existsSync(file)) return { type: type[source], body: fs.readFileSync(file) };
  if (!online) return null;
  await slot();
  try {
    if (source === 'vector' && !vectorUrl) {
      const info = await (await fetch('https://tiles.openfreemap.org/planet', { headers: { 'User-Agent': agent } })).json();
      vectorUrl = info.tiles[0];
    }
    const from = source === 'vector' ? vectorUrl.replace('{z}', z).replace('{x}', x).replace('{y}', y) : url[source](z, x, y);
    for (let attempt = 0; attempt < 3; attempt++) {
      // The time limit can also strike while the content is being read. That is an attempt that failed, not the end of the test.
      const res = await fetch(from, { headers: { 'User-Agent': agent }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
      const body = res?.ok ? await res.arrayBuffer().then((b) => Buffer.from(b), () => null) : null;
      if (body) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, body);
        return { type: type[source], body };
      }
      if (res && !res.ok && res.status < 500 && res.status !== 429) return null;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
    return null;
  } finally {
    free();
  }
}
