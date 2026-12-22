// Finds an installed Edge or Chrome and serves the built app. Nothing is downloaded.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { tile } from './tiles.mjs';

const candidates = [
  process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/microsoft-edge',
];

export async function launch() {
  const executablePath = candidates.find((p) => p && fs.existsSync(p));
  if (!executablePath) throw new Error('No installed Edge or Chrome was found.');
  // SwiftShader draws WebGL in software, so 3D works without a graphics card.
  const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  return chromium.launch({ executablePath, headless: true, args });
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

export async function serve(dir) {
  const state = { online: true, missing: 0 };
  const root = path.resolve(dir);
  const server = http.createServer(async (req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (name.startsWith('/tiles/')) {
      const [, , source, z, x, y] = name.split('/');
      const t = await tile(source, z, x, y, state.online);
      if (!t) {
        state.missing++;
        return res.writeHead(404).end();
      }
      return res.writeHead(200, { 'Content-Type': t.type }).end(t.body);
    }
    // The world map that the GitHub build puts into the app (scripts/fetch-world.mjs).
    const file = name.startsWith('/world-tiles/') ? path.join(path.resolve('android/app/src/main/assets'), name) : path.join(root, name === '/' ? 'index.html' : name);
    if (name.includes('..') || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { state, url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}
