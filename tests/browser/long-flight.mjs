// A simulated 14-hour flight through the normal recording code: 25,200 positions. Measures memory, map speed and data size.
import assert from 'node:assert/strict';
import { launch } from './browser.mjs';
import { openApp } from './kit.mjs';
const POINTS = (14 * 3600) / 2;
const browser = await launch();
const a = await openApp(browser);
const cdp = await a.page.context().newCDPSession(a.page);
const heap = async () => {
  await cdp.send('HeapProfiler.collectGarbage');
  return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6;
};
await a.page.evaluate(() => window.mockRecorder.requestPermission({ what: 'location' }));
await a.button('Start').click();
await a.button('Pause').waitFor();
await a.page.evaluate(() => (window.t0 = Date.now() - 14 * 3600_000));
const feed = (from, to) => a.page.evaluate(async ([f, end]) => {
  for (let i = f; i < end; i++) {
    const s = i * 2;
    const lon = ((55 + s * 0.0027 + 180) % 360) - 180;
    const alt = Math.min(11_000, s * 8, (50_400 - s) * 6);
    window.mockRecorder.feedReal({ t: window.t0 + s * 1000, mono: 1000 + s * 1000, lat: 25 + 18 * Math.sin(s / 16_000), lon, altRaw: alt, altMsl: alt, speed: 250, heading: 80, hAcc: 6, vAcc: 9, sats: 10, pressure: 800 });
    if (i % 500 === 0) await new Promise((r) => setTimeout(r, 40));
  }
}, [from, to]);
/** Time that the app itself needs for one picture, without the software drawing of this computer. */
const cost = () => a.page.evaluate(async () => {
  const m = window.mapView;
  const times = [];
  for (let i = 0; i < 25; i++) {
    const t = performance.now();
    m.wake();
    m.raw.redraw();
    times.push(performance.now() - t);
    await new Promise((r) => setTimeout(r, 10));
  }
  return times.sort((x, y) => x - y)[12];
});
await feed(0, 900);
await a.page.waitForTimeout(3000);
const start = { heap: await heap(), ms: await cost() };
await feed(900, POINTS);
await a.page.waitForTimeout(3000);
const end = { heap: await heap(), ms: await cost() };
const info = await a.page.evaluate(async () => ({ trail: window.mapView.report().trail, stored: window.live.get().journey.stats.points, bytes: JSON.stringify(window.mockRecorder.data.points).length }));
// The browser mock keeps all points in memory, the phone keeps them in a file. Their size is subtracted.
const own = end.heap - start.heap;
await a.page.reload();
const t = Date.now();
await a.page.getByRole('dialog', { name: 'Unfinished journey found' }).waitFor({ timeout: 30_000 });
const reopen = Date.now() - t;
await a.button('Finish and save').click();
await a.button('Look at it').click();
await a.page.getByText('Highest altitude').waitFor();
const s = await a.page.evaluate(async () => (await window.mockRecorder.listJourneys({ includeDemo: false })).journeys[0].stats);
console.log(JSON.stringify({ start, end, ...info, addedHeapMB: own, reopenMs: reopen, hours: s.durationMs / 3.6e6, km: Math.round(s.distanceM / 1000) }, null, 1));
await a.shot('long-flight');
assert.equal(s.points, POINTS);
assert.ok(Math.abs(s.durationMs / 3.6e6 - 14) < 0.01);
assert.ok(own < 80, `memory grew by ${own} MB`);
assert.ok(end.ms < start.ms * 2 + 10, `a picture took ${start.ms} ms, at the end ${end.ms} ms`);
assert.ok(info.trail < 12_000);
await a.done();
await browser.close();
console.log('ok   14-hour flight');
