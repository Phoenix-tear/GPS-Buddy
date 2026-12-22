// Shared helpers of the browser tests.
import assert from 'node:assert/strict';
import { launch, serve } from './browser.mjs';

export const PHONE = { width: 412, height: 915 };
export async function openApp(browser, { online = true, settings = {}, viewport = PHONE, scale = 1, fontSize, permissions = [] } = {}) {
  const site = await serve('dist');
  site.state.online = online;
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: true, permissions });
  const page = await context.newPage();
  // GitHub's computers draw 3D without a graphics card and are several times slower.
  page.setDefaultTimeout(process.env.CI ? 45_000 : 12_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('status of 404') && errors.push(m.text()));
  // Nothing may be asked from any server but the app's own.
  const foreign = [];
  page.on('request', (r) => !r.url().startsWith(site.url) && !/^(data|blob):/.test(r.url()) && foreign.push(r.url()));
  await page.addInitScript(({ s, f }) => {
    if (s && !localStorage.getItem('gps-buddy-settings')) localStorage.setItem('gps-buddy-settings', JSON.stringify(s));
    if (f) document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = f));
  }, { s: settings && { welcomed: true, theme: 'dark', battery: true, ...settings }, f: fontSize });
  await page.goto(site.url);
  return {
    page, site, errors,
    button: (name, exact = true) => page.getByRole('button', { name, exact }),
    shot: (name) => page.screenshot({ path: `tests/output/${name}.png` }),
    async tiles(ms = process.env.CI ? 60_000 : 45_000) {
      await page.waitForTimeout(800);
      await page.waitForFunction(() => window.mapView.report().tilesLoaded, null, { timeout: ms });
      await page.waitForTimeout(400);
    },
    async skipTo(second) {
      await page.evaluate(async (s) => { const p = window.session.player; await p.skip(s - p.second); }, second);
    },
    /** Plays a demo to its end in seconds, through the normal recording code. */
    async finishDemo(id) {
      await page.evaluate(async (d) => {
        await window.session.startDemo(d);
        await window.session.player.skip(1e9);
      }, id);
      await page.getByRole('dialog', { name: 'Journey saved' }).waitFor({ timeout: 60_000 });
    },
    /** Text or controls outside of the screen, and touch targets that are too small. */
    async layout(where) {
      const bad = await page.evaluate(() => {
        const out = [];
        const w = innerWidth;
        for (const el of document.querySelectorAll('button, input, h1, h2, p, b, .chip')) {
          const r = el.getBoundingClientRect();
          if (!r.width || !el.checkVisibility() || el.closest('.maplibregl-map') || el.closest('.photos')) continue;
          const name = (el.getAttribute('aria-label') || el.textContent || el.className).slice(0, 40);
          if (r.left < -1 || r.right > w + 1) out.push(`outside: ${name}`);
          if (el.tagName === 'BUTTON' && !el.classList.contains('credit') && (r.height < 47.5 || r.width < 47.5)) out.push(`small: ${name} ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
        for (const el of document.querySelectorAll('.value.big b, .mains, .segmented button, .btn span, .tabs button')) if (el.checkVisibility() && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') out.push(`cut off: ${el.textContent}`);
        return [...new Set(out)];
      });
      assert.deepEqual(bad, [], `layout of ${where}`);
    },
    async done() {
      assert.deepEqual(errors, [], 'no errors in the browser console');
      assert.deepEqual(foreign, [], 'no requests to other servers from the page');
      await context.close();
      site.close();
    },
  };
}

/** Runs the parts, a few at a time. Each has its own app and data. */
export async function runParts(parts, atOnce = process.env.CI ? 2 : 3) {
  const only = process.argv.slice(2);
  const queue = Object.entries(parts).filter(([n]) => only.length === 0 || only.includes(n));
  let failed = 0;
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const [name, fn] = job;
      const t = Date.now();
      const browser = await launch();
      try {
        const note = await fn(browser);
        console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(0)} s)${note ? `: ${note}` : ''}`);
      } catch (e) {
        failed++;
        for (const c of browser.contexts()) for (const [i, p] of c.pages().entries()) await p.screenshot({ path: `tests/output/failed-${name}-${i}.png` }).catch(() => {});
        console.log(`FAIL ${name}: ${e.stack?.split('\n').slice(0, 14).join('\n')}`);
      } finally {
        await browser.close();
      }
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  console.log(failed ? `${failed} browser test parts failed` : 'All browser test parts passed');
  process.exit(failed ? 1 : 0);
}
