import { drawStamp } from '../../src/camera/draw';
import { stampData, type StampInput, type StampKey } from '../../src/core/stamp';

const t = Date.UTC(2026, 0, 5, 4, 12);
const ALL: StampKey[] = ['altitude', 'speed', 'place', 'coordinates', 'heading', 'date', 'route', 'journey'];
const input: StampInput = { t, zone: 'Asia/Kolkata', point: { t: t - 1000, lat: 32.24, lon: 77.18, altMsl: 10_668, speed: 232, heading: 12 }, place: 'Manali, India', from: { code: 'DEL', name: 'Delhi Indira Gandhi', airport: true }, to: { code: 'IXL', name: 'Leh', airport: true }, journey: 'Delhi to Leh' };
const long: StampInput = { ...input, t: t + 130_000, place: 'Thiruvananthapuram, India', from: { code: 'FRA', name: 'Frankfurt am Main International', airport: true }, to: { code: 'TRV', name: 'Thiruvananthapuram International', airport: true }, journey: 'My very long journey name for the whole family' };

function photo(c: HTMLCanvasElement, kind: 'clouds' | 'night'): void {
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, c.height);
  if (kind === 'clouds') [[0, '#7db4ea'], [0.4, '#dcecfa'], [1, '#ffffff']].forEach(([o, v]) => g.addColorStop(o as number, v as string));
  else [[0, '#02040a'], [0.6, '#0a0d16'], [1, '#141008']].forEach(([o, v]) => g.addColorStop(o as number, v as string));
  x.fillStyle = g;
  x.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 90; i++) {
    x.fillStyle = kind === 'clouds' ? 'rgb(255 255 255 / 0.5)' : 'rgb(255 190 90 / 0.6)';
    x.beginPath();
    x.arc((i * 7919) % c.width, c.height * 0.45 + ((i * 104729) % (c.height * 0.55)), kind === 'clouds' ? c.width / 9 : c.width / 300, 0, 7);
    x.fill();
  }
}
Object.assign(window, { drawAll() {
  for (const [w, h, show] of [[1200, 1600, 270], [1600, 1200, 410]] as const) for (const kind of ['clouds', 'night'] as const) for (const style of ['minimal', 'cockpit', 'boarding'] as const) {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    c.style.cssText = `width:${show}px;margin:4px`;
    photo(c, kind);
    const i = kind === 'night' ? long : input;
    drawStamp(c.getContext('2d')!, w, h, style, stampData(i, ALL, kind === 'night' ? 'aviation' : 'metric'));
    document.body.append(c);
  }
  for (const style of ['minimal', 'cockpit', 'boarding'] as const) {
    const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 });
    c.style.cssText = 'width:410px;margin:4px';
    photo(c, 'clouds');
    drawStamp(c.getContext('2d')!, 1600, 1200, style, stampData({ ...input, demo: true }, ALL, 'metric'));
    document.body.append(c);
  }
  // Without GPS only the time and the route are left.
  for (const style of ['minimal', 'cockpit', 'boarding'] as const) {
    const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 });
    c.style.cssText = 'width:410px;margin:4px';
    photo(c, 'clouds');
    drawStamp(c.getContext('2d')!, 1600, 1200, style, stampData({ ...input, point: null, to: null }, ALL, 'metric'));
    document.body.append(c);
  }
} });
