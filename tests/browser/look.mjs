// Opens the built app, plays a demo and takes pictures, for looking at it while working.
// Usage: node tests/browser/look.mjs <demo> <theme> <seconds,seconds,...> [camera]
import { launch, serve } from './browser.mjs';
const [demo = 'del-ixl', theme = 'dark', at = '600', camera = 'chase', w = '412', h = '915'] = process.argv.slice(2);
const site = await serve('dist');
const browser = await launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && errors.push(m.text()));
await page.addInitScript((t) => localStorage.setItem('gps-buddy-settings', JSON.stringify({ welcomed: true, theme: t })), theme);
await page.goto(site.url);
await page.getByRole('button', { name: 'Start', exact: true }).waitFor();
await page.evaluate((id) => window.session.startDemo(id), demo);
await page.evaluate(() => window.session.setDemoSpeed(1));
for (const s of at.split(',').map(Number)) {
  const t0 = Date.now();
  await page.evaluate(async (s) => { const p = window.session.player; await p.skip(s - p.second); }, s);
  await page.evaluate((c) => window.mapView.setCamera(c), camera);
  await page.waitForTimeout(3000);
  await page.waitForFunction(() => window.mapView.report().tilesLoaded, null, { timeout: 25_000 }).catch(() => console.log('tiles not complete'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `tests/output/look-${demo}-${theme}-${camera}-${s}.png` });
  console.log(s, Date.now() - t0, 'ms', JSON.stringify(await page.evaluate(() => ({ ...window.mapView.report(), alt: window.live.get().altitude, speed: window.live.get().speed }))));
}
console.log('errors', errors);
await browser.close();
site.close();
