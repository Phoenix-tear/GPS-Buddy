import assert from 'node:assert/strict';
import fs from 'node:fs';
import { launch, serve } from './browser.mjs';

fs.mkdirSync('tests/output', { recursive: true });
const site = await serve('dist');
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(site.url);
  await page.getByRole('heading', { name: 'GPS Buddy' }).waitFor();
  assert.match(await page.getByTestId('version').innerText(), /^Version \d+\.\d+\.\d+/);

  const webgl = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return null;
    gl.clearColor(1, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const px = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { px: [...px], version: gl.getParameter(gl.VERSION) };
  });
  assert.deepEqual(webgl?.px, [255, 0, 0, 255], 'WebGL2 must draw');

  await page.screenshot({ path: 'tests/output/start.png' });
  assert.deepEqual(errors, [], 'no errors in the browser console');
  console.log(`Browser ${browser.version()}: first screen and WebGL2 passed (${webgl.version})`);
} finally {
  await browser.close();
  site.close();
}
