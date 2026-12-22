// Map proof, first online, then with the internet blocked and tiles only from disk.
import assert from 'node:assert/strict';
import { launch, serve } from './browser.mjs';

const site = await serve('tests/output/proof');
const browser = await launch();
try {
  for (const mode of ['online', 'offline']) {
    site.state.online = mode === 'online';
    site.state.missing = 0;
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const outside = [];
    await page.route((u) => u.hostname !== '127.0.0.1', (r) => { outside.push(r.request().url()); return r.abort(); });
    page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
    page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 300)));
    await page.goto(site.url);
    await page.waitForFunction(() => window.proof);
    await page.evaluate(() => window.proof.ready());
    for (const view of ['globe', 'far', 'chase', 'side', 'close']) {
      const info = await page.evaluate((v) => Promise.race([window.proof.show(v), new Promise((r) => setTimeout(() => r('TIMEOUT'), 60000))]), view);
      await page.screenshot({ path: `tests/output/proof-${mode}-${view}.png` });
      console.log(mode, view, JSON.stringify(info));
    }
    console.log(mode, 'errors', await page.evaluate(() => window.proof.errors.slice(0, 5)), 'missing tiles', site.state.missing);
    assert.deepEqual(outside, [], 'the page itself never contacts the internet');
    await context.close();
  }
} finally {
  await browser.close();
  site.close();
}
