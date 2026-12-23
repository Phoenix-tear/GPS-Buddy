// Browser tests on a phone-sized screen. Usage: node tests/browser/run.mjs [part ...]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openApp, runParts } from './kit.mjs';

fs.mkdirSync('tests/output', { recursive: true });

await runParts({
  // Android's back button closes one thing after the other. A lost graphics context comes back by itself.
  async back(browser) {
    const a = await openApp(browser, { settings: { battery: false } });
    const back = () => a.page.evaluate(() => window.androidBack());
    const visible = (name) => a.page.getByRole('heading', { name, exact: true, level: 1 }).waitFor();
    assert.equal(await back(), false, 'on the map screen the app goes to the background');
    await a.page.getByRole('button', { name: 'Settings', exact: true }).click();
    await a.page.getByRole('button', { name: /^How to use it in a plane/ }).first().click();
    await visible('Help');
    assert.equal(await back(), true);
    await visible('Settings');
    assert.equal(await back(), true);
    await a.button('Start').waitFor();
    await a.button('Try it with a demo journey').click();
    await a.page.getByRole('dialog').waitFor();
    assert.equal(await back(), true);
    await a.page.getByRole('dialog').waitFor({ state: 'detached' });
    assert.equal(await back(), false);

    await a.page.evaluate(() => window.session.startDemo('del-ixl'));
    await a.page.evaluate(() => window.session.player.skip(900));
    await a.page.getByRole('radio', { name: '1x', exact: true }).click();
    await a.tiles();
    await a.page.evaluate(async () => {
      const x = window.mapView.raw.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context');
      x.loseContext();
      await new Promise((r) => setTimeout(r, 1000));
      x.restoreContext();
    });
    await a.page.waitForTimeout(2000);
    await a.tiles();
    assert.ok(await a.page.evaluate(() => !!window.mapView.raw.getLayer(window.mapView.scene.id)), 'the 3D layer is back');
    await a.shot('context-restored');
    assert.equal(await back(), false, 'a running journey continues in the background');
    assert.equal(await a.page.evaluate(() => window.live.get().status), 'recording');
    await a.done();
  },

  // First launch without any internet: three short screens, then a complete globe.
  async first(browser) {
    const a = await openApp(browser, { online: false, settings: null });
    await a.page.getByRole('heading', { name: /See where you are/ }).waitFor();
    await a.shot('welcome-1');
    await a.layout('welcome');
    await a.button('Next').click();
    await a.button('Next').click();
    await a.shot('welcome-3');
    await a.button('Go to the map').click();
    await a.button('Start').waitFor();
    await a.tiles();
    await a.shot('globe-offline');
    await a.layout('map');
    // The middle of the globe has real pictures: many different colours.
    const colours = await a.page.evaluate(async () => {
      const img = new Image();
      img.src = window.mapView.picture();
      await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: 60, height: 60 });
      const x = c.getContext('2d');
      x.drawImage(img, img.width * 0.3, img.height * 0.2, img.width * 0.4, img.width * 0.4, 0, 0, 60, 60);
      const d = x.getImageData(0, 0, 60, 60).data;
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
      return seen.size;
    });
    assert.ok(colours > 25, `the globe shows a picture (${colours} colours)`);
    await a.done();
    return `${colours} colours on the globe`;
  },

  // Starting a real recording with permissions, positions, pause, screen reload and stop.
  async record(browser) {
    const a = await openApp(browser);
    await a.page.getByRole('radio', { name: 'Walk' }).click();
    await a.page.evaluate(() => (window.mockRecorder.answer = 'denied'));
    await a.button('Start').click();
    await a.button('Continue').click();
    await a.page.getByRole('dialog', { name: /switched off/ }).waitFor();
    await a.shot('permission-refused');
    await a.page.evaluate(() => (window.mockRecorder.answer = 'granted'));
    await a.button('Ask again').click();
    await a.page.getByText(/Searching for satellites/).waitFor();
    await a.shot('searching');
    const feed = (from, n) => a.page.evaluate(([f, c]) => {
      const t0 = (window.t0 ??= Date.now() - 600_000);
      for (let i = f; i < f + c; i++) window.mockRecorder.feedReal({ t: t0 + i * 3000, mono: 5000 + i * 3000, lat: 15 + i * 0.00004, lon: 60, altRaw: 10, altMsl: 12, speed: 1.4, heading: 0, hAcc: 5, vAcc: 6, sats: 11, pressure: null });
    }, [from, n]);
    await feed(0, 40);
    await a.page.waitForFunction(() => window.live.get().speed !== null);
    assert.equal(await a.page.evaluate(() => window.live.get().altitude), 12);
    await a.button('Pause').click();
    await a.page.getByText(/Paused/).waitFor();
    await a.button('Resume').click();
    await a.button('Mark this moment').click();
    // The app is closed in the middle. It must offer to continue the same journey.
    await a.page.waitForTimeout(1500);
    await a.page.reload();
    await a.page.getByRole('dialog', { name: 'Unfinished journey found' }).waitFor();
    await a.shot('interrupted');
    // The location permission was taken away in the meantime: the sheet explains it and does not get stuck.
    await a.page.evaluate(() => { window.mockRecorder.permissions.location = 'denied'; window.mockRecorder.answer = 'denied'; });
    await a.button('Continue').click();
    await a.button('Open settings').waitFor();
    await a.layout('refused after an interruption');
    await a.page.evaluate(() => { window.mockRecorder.answer = 'granted'; });
    await a.button('Continue').click();
    await a.button('Pause').waitFor();
    await a.page.evaluate(() => (window.t0 = Date.now() - 480_000 + 40 * 3000 - 120_000));
    await a.button('Stop').click();
    await a.button('Finish and save').click();
    await a.page.getByRole('dialog', { name: 'Journey saved' }).waitFor();
    const { journeys } = await a.page.evaluate(() => window.mockRecorder.listJourneys({ includeDemo: false }));
    assert.equal(journeys.length, 1);
    assert.equal(journeys[0].stats.points, 40);
    await a.done();
  },

  // Car above 10 km/h: glance view until "I'm a passenger".
  async glance(browser) {
    const a = await openApp(browser, { settings: { mode: 'car' } });
    await a.page.evaluate(() => window.mockRecorder.requestPermission({ what: 'location' }));
    await a.button('Start').click();
    await a.button('Pause').waitFor();
    await a.page.evaluate(() => {
      for (let i = 0; i < 10; i++) window.mockRecorder.feedReal({ t: Date.now() - (10 - i) * 1000, mono: i * 1000, lat: 15 + i * 0.0002, lon: 60, altRaw: 10, altMsl: 12, speed: 22, heading: 0, hAcc: 5, vAcc: 6, sats: 11, pressure: null });
    });
    await a.button("I'm a passenger").waitFor();
    await a.shot('glance');
    // A tunnel: the speed is unknown, but the controls must not come back while driving.
    await a.page.waitForFunction(() => window.live.get().position.kind === 'estimated', null, { timeout: 30_000 });
    await a.page.waitForTimeout(1000);
    assert.ok(await a.button("I'm a passenger").isVisible(), 'no controls in a tunnel');
    await a.button("I'm a passenger").click();
    await a.button('Pause').click();
    await a.button('Resume').waitFor();
    await a.page.waitForTimeout(800);
    assert.deepEqual(await a.page.evaluate(() => { const l = window.live.get(); return [l.altitude, l.speed]; }), [null, null], 'no old numbers while paused');
    await a.done();
  },

  // On a slow phone the positions of a demo arrive late. That is not a lost GPS signal.
  async slowphone(browser) {
    const a = await openApp(browser);
    await a.page.evaluate(() => { window.mockRecorder.feedDelayMs = 1400; });
    await a.button('Try it with a demo journey').click();
    await a.button(/Delhi to Leh/, false).click();
    await a.page.getByText('DEMO', { exact: true }).waitFor();
    await a.page.getByRole('radio', { name: '10x', exact: true }).click();
    await a.page.waitForFunction(() => window.live.get().altitude !== null);
    const seen = await a.page.evaluate(async () => {
      const kinds = [];
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 200));
        const l = window.live.get();
        kinds.push(l.altitude === null ? 'none' : l.position.kind);
      }
      return { kinds: [...new Set(kinds)], second: window.session.player.second };
    });
    assert.ok(seen.second < 900, 'still before the first planned gap');
    assert.deepEqual(seen.kinds, ['live'], 'always live values');
    await a.done();
  },

  // Delhi to Leh from start to finish, through the buttons.
  async flight(browser) {
    const a = await openApp(browser);
    await a.button('Try it with a demo journey').click();
    await a.shot('demos');
    await a.button(/Delhi to Leh/, false).click();
    await a.page.getByText('DEMO', { exact: true }).waitFor();
    await a.page.getByRole('radio', { name: '1x', exact: true }).click();
    await a.skipTo(1800);
    await a.tiles();
    await a.shot('flight-cruise');
    await a.button('Show more numbers').click();
    await a.page.waitForTimeout(700);
    await a.shot('flight-numbers');
    await a.layout('live');
    const l = await a.page.evaluate(() => window.live.get());
    assert.ok(l.altitude > 9000 && l.speed > 190, `cruise: ${l.altitude} m, ${l.speed} m/s`);
    assert.equal(l.country, 'India');
    assert.ok(l.aboveGround > 1000 && l.aboveGround < l.altitude, `above ground ${l.aboveGround}`);
    assert.ok(l.cabinM > 1000 && l.cabinM < 2600, `cabin ${l.cabinM}`);
    assert.ok(l.left > 0 && l.arrival !== null && l.city);
    // The GPS gap: measured numbers disappear, the position is labelled as estimated, nothing is stored.
    const gap = await a.page.evaluate(async () => {
      const p = window.session.player;
      for (let s = p.second; s < 3300; s += 20) {
        await p.skip(20);
        await new Promise((r) => setTimeout(r, 30));
        window.session.numbers();
        const v = window.live.get();
        if (v.gapText && v.position.kind === 'estimated' && p.second - s >= 0) {
          await p.skip(20);
          await new Promise((r) => setTimeout(r, 600));
          const w = window.live.get();
          return { text: w.gapText, altitude: w.altitude, speed: w.speed, second: p.second };
        }
      }
      return null;
    });
    assert.ok(gap, 'the demo has a gap');
    assert.match(gap.text, /^Estimated - no GPS for/);
    assert.deepEqual([gap.altitude, gap.speed], [null, null]);
    await a.button('Show fewer numbers').click();
    await a.tiles();
    await a.shot('flight-gap');
    await a.page.evaluate(() => window.session.player.skip(1e9));
    await a.page.getByRole('dialog', { name: 'Journey saved' }).waitFor({ timeout: process.env.CI ? 60_000 : 20_000 });
    await a.shot('flight-saved');
    await a.button('Look at it').click();
    await a.page.getByText('Highest altitude').waitFor();
    const coverage = await a.page.evaluate(async () => (await window.mockRecorder.listJourneys({ includeDemo: true })).journeys[0].stats.coveragePct);
    assert.ok(coverage < 99.5 && coverage > 80, `coverage ${coverage}`);
    await a.done();
    return `gap shown as "${gap.text}", coverage ${coverage.toFixed(1)} %`;
  },

  // Journey page, replay, edit, GPX, share picture, delete with undo, backup and restore.
  async journeys(browser) {
    const a = await openApp(browser);
    await a.finishDemo('manali-keylong');
    await a.button('Look at it').click();
    await a.page.getByText('Highest altitude').waitFor();
    await a.tiles();
    await a.shot('journey');
    await a.layout('journey');
    const chart = a.page.getByRole('slider', { name: /^Altitude/ });
    const box = await chart.boundingBox();
    await a.page.mouse.click(box.x + box.width * 0.6, box.y + 40);
    await a.page.waitForTimeout(400);
    const at = await a.page.getByLabel('Position in the journey').inputValue();
    assert.ok(Math.abs(Number(at) - 600) < 15, `the chart moves the replay (${at})`);
    await a.button('Play the replay').click();
    await a.page.waitForTimeout(1500);
    await a.button('Pause the replay').click();
    assert.ok(Number(await a.page.getByLabel('Position in the journey').inputValue()) > Number(at));
    await a.tiles();
    await a.shot('journey-replay');
    await a.button('Share a picture').click();
    await a.page.waitForFunction(() => document.querySelector('.share-card')?.width === 1080);
    await a.page.waitForTimeout(500);
    fs.writeFileSync('tests/output/share-card.png', Buffer.from((await a.page.evaluate(() => document.querySelector('.share-card').toDataURL('image/png'))).split(',')[1], 'base64'));
    await a.shot('journey-share');
    await a.button('Share').click();
    await a.button('Close').click();
    await a.button('More').click();
    await a.shot('journey-menu');
    await a.button(/Export as GPX/, false).click();
    await a.page.waitForFunction(() => window.mockRecorder.shared.length === 2);
    const gpx = await a.page.evaluate(async () => {
      const text = await window.mockRecorder.files.get(window.mockRecorder.shared[1].uri).text();
      const { journeys } = await window.mockRecorder.listJourneys({ includeDemo: true });
      const xml = new DOMParser().parseFromString(text, 'application/xml');
      return { broken: xml.querySelectorAll('parsererror').length, points: xml.getElementsByTagName('trkpt').length, stored: journeys[0].stats.points };
    });
    assert.deepEqual([gpx.broken, gpx.points], [0, gpx.stored]);
    await a.button('More').click();
    await a.button(/Edit name/, false).click();
    await a.page.getByLabel('Name', { exact: true }).fill('Over the pass');
    await a.page.getByLabel('Notes').fill('Snow at the top.');
    await a.shot('journey-edit');
    await a.button('Save').click();
    await a.page.getByRole('heading', { name: 'Over the pass' }).waitFor();
    await a.button('More').click();
    await a.button('Delete').click();
    await a.page.getByText('No journeys yet').waitFor();
    await a.button('Undo').click();
    await a.page.getByText('Over the pass').first().waitFor();
    // Backup, wipe the phone, restore: everything must be identical.
    const same = await a.page.evaluate(async () => {
      const m = window.mockRecorder;
      const read = async () => {
        const { journeys } = await m.listJourneys({ includeDemo: true });
        return JSON.stringify(await Promise.all(journeys.map(async (j) => [j, await m.getJourney({ id: j.id }), m.data.points[j.id]])));
      };
      const before = await read();
      const file = await m.exportBackup({ photos: true });
      m.backupToImport = m.files.get(file.uri);
      const twice = await m.importBackup();
      m.data = { ...m.data, journeys: [], points: {}, events: {}, photos: [] };
      const empty = await read();
      const r = await m.importBackup();
      return { equal: before === (await read()), empty, skipped: twice.skipped, journeys: r.journeys, points: r.points };
    });
    assert.deepEqual([same.equal, same.empty, same.skipped, same.journeys], [true, '[]', 1, 1]);
    await a.done();
    return `${gpx.points} points in the GPX file`;
  },

  // Download a map, pause, continue, then use it with the internet blocked.
  // At home: download the map of Delhi to Leh. Then airplane mode, and the whole demo flight on that map.
  async offlineflight(browser) {
    const a = await openApp(browser, { settings: { battery: false } });
    await a.button('Saved maps').click();
    await a.button('Map for a route').click();
    for (const [field, code] of [['Start', 'DEL'], ['Destination', 'IXL']]) {
      await a.button(field).click();
      await a.page.getByRole('searchbox').fill(code);
      await a.page.locator('.fullscreen .row').filter({ hasText: `(${code})` }).click();
    }
    await a.page.getByRole('radio', { name: 'Light' }).click();
    await a.page.getByText(/^Size/).waitFor();
    await a.shot('offline-1-planner');
    await a.button(/^Download/, false).last().click();
    await a.page.getByText('Ready for airplane mode').waitFor({ timeout: 240_000 });
    const { tilesTotal, bytes } = await a.page.evaluate(async () => (await window.mockRecorder.listRegions()).regions[0]);
    a.site.state.online = false;
    a.site.state.missing = 0;
    await a.page.evaluate(() => (window.tileState.empty = 0));
    await a.button('Map').click();
    await a.button('Try it with a demo journey').click();
    await a.button(/Delhi to Leh/, false).click();
    await a.page.getByText('DEMO', { exact: true }).waitFor();
    await a.page.getByRole('radio', { name: '1x', exact: true }).click();
    for (const [name, second] of [['2-start', 60], ['3-climb', 500], ['4-cruise', 1800], ['5-descent', 3000]]) {
      await a.skipTo(second);
      await a.tiles();
      await a.page.waitForTimeout(4000);
      await a.shot(`offline-${name}`);
    }
    assert.equal(await a.page.evaluate(() => window.tileState.empty), 0, 'no holes in the map');
    await a.page.evaluate(() => window.session.player.skip(1e9));
    await a.page.getByRole('dialog', { name: 'Journey saved' }).waitFor({ timeout: 60_000 });
    await a.button('Look at it').click();
    await a.page.getByText('Highest altitude').waitFor();
    await a.tiles();
    await a.shot('offline-6-journey');
    await a.done();
    return `${tilesTotal} tiles, ${(bytes / 1e6).toFixed(0)} MB, whole flight without internet and without holes`;
  },

  async download(browser) {
    const a = await openApp(browser);
    await a.button('Saved maps').click();
    await a.page.getByText('No saved maps yet').waitFor();
    await a.shot('maps-empty');
    await a.button('Map for a route').click();
    await a.page.getByRole('radio', { name: 'Car' }).click();
    await a.button('Start').click();
    await a.page.getByRole('searchbox').fill('Manali');
    await a.page.waitForTimeout(400);
    await a.shot('place-search');
    await a.page.locator('.fullscreen .row').first().click();
    await a.button('Destination').click();
    await a.page.getByRole('searchbox').fill('IXL');
    await a.page.getByText(/\(IXL\)/).waitFor();
    await a.button('Back').last().click();
    await a.button('Destination').click();
    await a.button('Choose on the map').click();
    await a.page.waitForTimeout(1200);
    await a.shot('planner-tap');
    await a.page.locator('.planner-map canvas').first().click({ position: { x: 206, y: 330 } });
    await a.page.getByText(/^Size/).waitFor();
    // A short and light route keeps this test gentle to the map servers.
    await a.page.getByRole('radio', { name: 'Light' }).click();
    await a.page.waitForTimeout(1500);
    await a.shot('planner');
    await a.layout('planner');
    await a.button('Back').first().click();
    const region = await a.page.evaluate(async () => {
      const at = (lat, lon) => ({ name: `${lat}`, lat, lon });
      const stops = [{ ...at(32.2432, 77.1892), name: 'Manali' }, { ...at(32.31, 77.18), name: 'Solang' }];
      const parts = [[]];
      const n = (z) => 2 ** z;
      for (const [source, zooms, reach] of [['satellite', [8, 10, 12, 13], 1], ['terrain', [8, 10, 12], 1], ['vector', [6, 8, 10, 12, 13], 1]]) for (const z of zooms) {
        const xy = new Map();
        for (let f = 0; f <= 10; f++) {
          const lat = 32.2432 + 0.0067 * f, r = (lat * Math.PI) / 180;
          const x = Math.floor(((77.185 + 180) / 360) * n(z)), y = Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n(z));
          for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) xy.set(`${x + dx},${y + dy}`, [x + dx, y + dy]);
        }
        parts[0].push({ source, z, xy: [...xy.values()].flat() });
      }
      return (await window.mockRecorder.createRegion({ name: 'Manali to Solang', mode: 'car', detail: 'light', line: stops, stops, parts, bytesEstimated: 6e6 })).region;
    });
    await a.button('Map', true).click();
    await a.button('Saved maps').click();
    await a.page.evaluate(() => (window.mockRecorder.tileDelayMs = 250));
    await a.button('Download').click();
    await a.page.getByText(/^Downloading/).waitFor();
    await a.page.waitForTimeout(1500);
    await a.shot('maps-downloading');
    await a.button('Pause').click();
    await a.page.getByText(/^Paused/).waitFor();
    const half = await a.page.evaluate(async () => (await window.mockRecorder.listRegions()).regions[0]);
    assert.ok(half.tilesDone > 0 && half.tilesDone < half.tilesTotal);
    await a.page.evaluate(() => (window.mockRecorder.tileDelayMs = 0));
    await a.button('Continue').click();
    await a.page.getByText('Ready for airplane mode').waitFor({ timeout: process.env.CI ? 180_000 : 90_000 });
    await a.shot('maps-ready');
    await a.layout('saved maps');
    a.site.state.online = false;
    a.site.state.missing = 0;
    await a.button('Preview without internet').click();
    await a.page.getByText('Internet is off inside the app').waitFor();
    await a.tiles();
    await a.page.waitForTimeout(6000);
    await a.tiles();
    await a.shot('preview-offline');
    assert.equal(a.site.state.missing, 0, 'the preview asked for nothing from the internet');
    const empty = await a.page.evaluate(() => window.tileState.empty);
    assert.equal(empty, 0, 'no holes in the map');
    await a.button('Back').click();
    await a.button(/^Delete/, false).click();
    await a.shot('maps-delete');
    await a.button('Delete').click();
    await a.page.getByText('No saved maps yet').waitFor();
    await a.done();
    return `${region.tilesTotal} tiles, ${(region.bytesEstimated / 1e6).toFixed(1)} MB expected, ${(half.bytes / 1e6).toFixed(1)} MB at the pause`;
  },

  // Camera with a fake video, all three styles.
  async camera(browser) {
    const a = await openApp(browser, { settings: { stampFields: ['altitude', 'speed', 'place', 'coordinates', 'heading', 'date', 'route', 'journey'] } });
    await a.page.evaluate(() => window.session.startDemo('del-ixl'));
    await a.page.getByRole('radio', { name: '1x', exact: true }).click();
    await a.skipTo(1800);
    await a.button('Photo').click();
    // Without its own start picture, Android shows a huge grey play symbol until the camera is ready.
    assert.match(await a.page.locator('.camera video').getAttribute('poster'), /^data:image/);
    const names = { Minimal: 'minimal', Cockpit: 'cockpit', 'Boarding pass': 'boarding' };
    for (const [label, file] of Object.entries(names)) {
      await a.page.getByRole('radio', { name: label }).click();
      await a.page.waitForFunction(() => document.querySelector('.camera canvas')?.width > 300);
      await a.page.waitForTimeout(1200);
      await a.shot(`camera-${file}`);
      const before = await a.page.evaluate(() => window.mockRecorder.data.photos.length);
      await a.button('Take a photo').click();
      await a.page.waitForFunction((n) => window.mockRecorder.data.photos.length === n + 1, before, { timeout: process.env.CI ? 60_000 : 20_000 });
      const p = await a.page.evaluate(() => window.mockRecorder.data.photos.at(-1));
      assert.ok(p.src.length > 1000 && p.cleanSrc.length > 1000 && p.src !== p.cleanSrc, 'two different photos');
      assert.ok(p.altMsl > 9000 && p.speed > 190 && p.lat > 28 && p.journeyId);
      await a.button('Take a photo').isEnabled();
    }
    await a.button('What the stamp shows').click();
    await a.shot('camera-options');
    await a.button('Close').click();
    await a.button('Close the camera').click();
    // Refused camera: a way forward is offered.
    await a.page.evaluate(() => {
      window.mockRecorder.permissions.camera = 'prompt';
      window.mockRecorder.answer = 'denied';
    });
    await a.button('Photo').click();
    await a.button('Open settings').waitFor();
    await a.shot('camera-refused');
    await a.button('Close the camera').click();
    await a.done();
  },

  // Every main screen in every theme.
  ...Object.fromEntries(['light', 'dark', 'cabin'].map((theme) => [`theme-${theme}`, async (browser) => {
    const a = await openApp(browser, { settings: { theme } });
    await a.tiles();
    await a.shot(`t-${theme}-map`);
    await a.finishDemo('kalka-shimla');
    await a.shot(`t-${theme}-saved`);
    await a.button('Close').click();
    await a.button('Journeys').click();
    await a.page.locator('.thumb img').first().waitFor();
    await a.shot(`t-${theme}-journeys`);
    await a.page.locator('.journey').first().click();
    await a.page.getByText('Highest altitude').waitFor();
    await a.tiles();
    await a.shot(`t-${theme}-journey`);
    await a.button('Back').click();
    await a.button('Settings').click();
    await a.shot(`t-${theme}-settings`);
    await a.layout('settings');
    await a.button(/How to use it in a plane/, false).click();
    await a.shot(`t-${theme}-help`);
    await a.button('Back').click();
    await a.button(/About/, false).click();
    await a.shot(`t-${theme}-about`);
    await a.button('Back').click();
    await a.button(/Problem report/, false).click();
    await a.button('Copy the report').click();
    await a.shot(`t-${theme}-report`);
    await a.done();
  }])),

  // The screens that lie over the map, in every theme.
  ...Object.fromEntries(['light', 'dark', 'cabin'].map((theme) => [`theme2-${theme}`, async (browser) => {
    const a = await openApp(browser, { settings: { theme } });
    await a.button('Try it with a demo journey').click();
    await a.page.waitForTimeout(400);
    await a.shot(`u-${theme}-demos`);
    await a.button(/Mumbai to Goa/, false).click();
    await a.page.getByText('DEMO', { exact: true }).waitFor();
    await a.page.getByRole('radio', { name: '1x', exact: true }).click();
    await a.skipTo(9000);
    await a.tiles();
    await a.page.waitForTimeout(2500);
    await a.shot(`u-${theme}-live`);
    await a.layout('live');
    await a.button('Photo').click();
    await a.button('Take a photo').waitFor();
    await a.page.waitForTimeout(2500);
    await a.shot(`u-${theme}-camera`);
    await a.layout('camera');
    await a.button('What the stamp shows').click();
    await a.page.waitForTimeout(400);
    await a.shot(`u-${theme}-stamp`);
    await a.button('Close').click();
    await a.button('Close the camera').click();
    await a.button('Stop').click();
    await a.page.waitForTimeout(1500);
    await a.shot(`u-${theme}-stop`);
    await a.button('Finish and save').click();
    await a.button('Look at it').click();
    await a.page.getByText('Highest altitude').waitFor();
    await a.button('Share a picture').click();
    await a.page.waitForFunction(() => document.querySelector('.share-card')?.width === 1080);
    await a.page.waitForTimeout(500);
    await a.shot(`u-${theme}-share`);
    await a.button('Close').click();
    await a.button('Back').click();
    await a.button('Saved maps').click();
    await a.shot(`u-${theme}-maps`);
    await a.button('Map for a route').click();
    await a.page.waitForTimeout(1200);
    await a.shot(`u-${theme}-planner`);
    await a.layout('planner');
    await a.button('Destination').click();
    await a.page.getByRole('searchbox').fill('Lon');
    await a.page.waitForTimeout(500);
    await a.shot(`u-${theme}-search`);
    await a.done();
  }])),

  // Small phone, large text, and a phone turned sideways.
  async sizes(browser) {
    for (const [name, o] of [['small', { viewport: { width: 340, height: 640 } }], ['large-text', { fontSize: '21px' }], ['landscape', { viewport: { width: 860, height: 400 } }]]) {
      const a = await openApp(browser, { ...o, settings: { numbers: ['left', 'arrival', 'time', 'climb', 'ground', 'city', 'country', 'gps', 'cabin', 'travelled'] } });
      await a.shot(`s-${name}-start`);
      await a.layout(`${name} start`);
      await a.page.evaluate(() => window.session.startDemo('del-ixl'));
      await a.page.getByRole('radio', { name: '1x', exact: true }).click();
      await a.skipTo(1800);
      await a.tiles();
      await a.shot(`s-${name}-live`);
      await a.layout(`${name} live`);
      await a.page.evaluate(() => window.session.player.skip(1e9));
      await a.button('Look at it').click();
      await a.page.getByText('Highest altitude').waitFor();
      await a.shot(`s-${name}-journey`);
      await a.layout(`${name} journey`);
      await a.done();
    }
  },
});
