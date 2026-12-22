import { useEffect, useRef, useState } from 'react';
import app from '../../app.config.json';
import type { Point } from '../core/model';
import { hideEnds } from '../core/replay';
import { localDate } from '../core/time';
import { altitude, distanceText, durationText, speed, type UnitSystem } from '../core/units';
import { loadWorld } from '../data/world';
import { recorder } from '../recorder';
import type { Journey } from '../recorder/types';
import { Button, Sheet, Switch } from '../ui/parts';
import { drawRoute } from './picture';
import { failed, settings, useSettings } from './store';

const W = 1080;
const H = 1350;
/** Everything closer than this to a private start or end is left out. */
const HIDE_M = 1500;

async function draw(c: HTMLCanvasElement, j: Journey, points: readonly Point[], hide: boolean, u: UnitSystem): Promise<void> {
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  let shown = points;
  if (hide && points.length > 0) {
    const world = await loadWorld();
    const airport = (p: Point) => j.mode === 'plane' && world.nearestAirport(p, 12_000) !== null;
    shown = hideEnds(points, HIDE_M, !airport(points[0]!), !airport(points.at(-1)!));
  }
  await drawRoute(ctx, W, H, shown, j.mode, { line: 9, pad: 0.12, maxZoom: hide ? 12 : 13 });
  const shade = ctx.createLinearGradient(0, H * 0.5, 0, H);
  shade.addColorStop(0, 'rgb(5 14 26 / 0)');
  shade.addColorStop(0.45, 'rgb(5 14 26 / 0.82)');
  shade.addColorStop(1, 'rgb(5 14 26 / 0.97)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);
  const font = (weight: number, px: number) => (ctx.font = `${weight} ${px}px Roboto, system-ui, sans-serif`);
  ctx.fillStyle = '#ffffff';
  let size = 84;
  font(700, size);
  while (ctx.measureText(j.name).width > W - 128 && size > 40) font(700, (size -= 4));
  ctx.fillText(j.name, 64, 1060, W - 128);
  ctx.fillStyle = '#ffb238';
  font(500, 36);
  ctx.fillText(localDate(j.startedAt, j.startZone) + (j.isDemo ? ' · Demo' : ''), 64, 1118);
  const s = j.stats;
  const facts: [string, string][] = [['Distance', one(distanceText(s.distanceM, u))], ['Duration', durationText(s.durationMs)], ...(j.mode === 'ship' || s.maxAltM === null ? [] : [['Highest', one(altitude(s.maxAltM, u))] as [string, string]]), ['Top speed', one(speed(s.maxSpeedMps, u))]];
  facts.forEach(([label, value], i) => {
    const x = 64 + (i * (W - 128)) / facts.length;
    ctx.fillStyle = '#a5b8cc';
    font(400, 28);
    ctx.fillText(label, x, 1190);
    ctx.fillStyle = '#ffffff';
    font(600, 44);
    ctx.fillText(value, x, 1240, (W - 128) / facts.length - 14);
  });
  ctx.fillStyle = 'rgb(255 255 255 / 0.62)';
  font(400, 23);
  ctx.fillText(`${app.appName}  ·  Sentinel-2 cloudless 2016 by EOX, contains modified Copernicus Sentinel data, CC BY 4.0`, 64, 1306, W - 128);
}
const one = (v: { value: string; unit: string }) => `${v.value} ${v.unit}`.trim();

export function ShareCard({ j, points, onClose }: { j: Journey; points: readonly Point[]; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hide = useSettings((s) => s.hideEnds);
  const u = useSettings((s) => s.units);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let on = true;
    // Drawn on a hidden canvas first, so two drawings can never mix.
    const c = document.createElement('canvas');
    draw(c, j, points, hide, u).then(() => {
      if (!on || !canvas.current) return;
      canvas.current.width = W;
      canvas.current.height = H;
      canvas.current.getContext('2d')!.drawImage(c, 0, 0);
      setReady(true);
    }, (e: unknown) => failed('picture', e));
    return () => void (on = false);
  }, [j, points, hide, u]);
  const share = async () => {
    try {
      const file = await recorder.saveImage({ name: 'gps-buddy-journey.png', base64: canvas.current!.toDataURL('image/png').split(',')[1]! });
      await recorder.shareFile({ uri: file.uri, title: j.name });
    } catch (e) {
      failed('share', e);
    }
  };
  return (
    <Sheet title="Share a picture" onClose={onClose}>
      <canvas ref={canvas} className="share-card" aria-label="Picture of the journey" />
      <div className="card"><Switch label="Hide the exact start and end" hint="So nobody sees where you live. Airports stay visible." checked={hide} onChange={(hideEnds) => { setReady(false); settings.set({ hideEnds }); }} /></div>
      <Button kind="primary" icon="share" wide disabled={!ready} onClick={() => void share()}>Share</Button>
    </Sheet>
  );
}
