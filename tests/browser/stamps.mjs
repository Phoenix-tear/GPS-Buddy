// Draws all stamp styles on difficult invented photos and joins them in one picture: tests/output/stamps.png
import fs from 'node:fs';
import { build } from 'vite';
import { launch } from './browser.mjs';
await build({ logLevel: 'error', configFile: false, build: { outDir: 'tests/output/stamps', emptyOutDir: true, lib: { entry: 'tests/browser/stamps-entry.ts', formats: ['iife'], name: 'stamps', fileName: () => 's.js' } } });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1700, height: 1500 } });
await page.setContent('<body style="margin:0;background:#777"></body>');
await page.addScriptTag({ content: fs.readFileSync('tests/output/stamps/s.js', 'utf8') });
await page.evaluate(() => window.drawAll());
await page.screenshot({ path: 'tests/output/stamps.png', fullPage: true });
await browser.close();
