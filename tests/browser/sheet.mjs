// Puts several screenshots side by side in one image, to look at many at once.
// Usage: node tests/browser/sheet.mjs out.png width a.png b.png ...
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './browser.mjs';

const [out, width, ...files] = process.argv.slice(2);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: files.length * (Number(width) + 8), height: 400 } });
const img = (f) => `<figure><img width="${width}" src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}"><figcaption>${path.basename(f, '.png')}</figcaption></figure>`;
await page.setContent(`<style>body{margin:0;background:#777;display:flex;gap:8px;font:14px sans-serif}figure{margin:0}</style>${files.map(img).join('')}`);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
