// Draws the stamp. The same code makes the preview and the final photo, so both always look the same.
import type { StampData } from '../core/stamp';
import type { StampStyle } from '../app/store';

const FONT = 'Roboto, system-ui, sans-serif';
const ACCENT = '#ffb238';
type Ctx = CanvasRenderingContext2D;

export function drawStamp(ctx: Ctx, w: number, h: number, style: StampStyle, d: StampData): void {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const u = Math.min(w, h * 1.1) / 100;
  if (style === 'minimal') minimal(ctx, w, h, u, d);
  else if (style === 'cockpit') cockpit(ctx, w, h, u, d);
  else boarding(ctx, w, h, u, d);
  ctx.restore();
}

function text(ctx: Ctx, s: string, x: number, y: number, px: number, weight: number, fill: string, max?: number, align: CanvasTextAlign = 'left'): number {
  let size = px;
  ctx.font = `${weight} ${size}px ${FONT}`;
  let width = ctx.measureText(s).width;
  if (max && width > max) {
    size = Math.max(px * 0.8, (px * max) / width);
    ctx.font = `${weight} ${size}px ${FONT}`;
    width = ctx.measureText(s).width;
    while (max && width > max && s.length > 4) {
      s = `${s.slice(0, -2).trimEnd()}…`;
      width = ctx.measureText(s).width;
    }
  }
  ctx.fillStyle = fill;
  ctx.textAlign = align;
  ctx.fillText(s, x, y);
  ctx.textAlign = 'left';
  return width;
}
function number(ctx: Ctx, v: { value: string; unit: string }, x: number, y: number, px: number, fill: string, unitFill: string): number {
  const a = text(ctx, v.value, x, y, px, 700, fill);
  const b = v.unit ? text(ctx, v.unit, x + a + px * 0.16, y, px * 0.42, 500, unitFill) + px * 0.16 : 0;
  return a + b;
}
const route = (d: StampData) => (d.to ? (d.from ? (d.from.airport && d.to.airport ? `${d.from.code} → ${d.to.code}` : `${d.from.name} to ${d.to.name}`) : `To ${d.to.name}`) : null);
const when = (d: StampData) => (d.date ? `${d.date}  ${d.time}` : null);
const join = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join('  ·  ');

/** Large quiet numbers on a soft shadow at the bottom. */
function minimal(ctx: Ctx, w: number, h: number, u: number, d: StampData): void {
  const lines = [d.place, join([route(d), d.journey === route(d) ? null : d.journey]), join([when(d), d.coordinates])].filter((s): s is string => !!s);
  const big = [d.altitude, d.speed, d.heading].filter((v) => v !== null);
  const height = (big.length ? 15 : 3) * u + lines.length * 5 * u + 8 * u;
  const g = ctx.createLinearGradient(0, h - height * 1.7, 0, h);
  g.addColorStop(0, 'rgb(0 8 18 / 0)');
  g.addColorStop(0.45, 'rgb(0 8 18 / 0.5)');
  g.addColorStop(1, 'rgb(0 8 18 / 0.82)');
  ctx.fillStyle = g;
  ctx.fillRect(0, h - height * 1.7, w, height * 1.7);
  let y = h - 5.5 * u;
  for (const [i, s] of [...lines].reverse().entries()) {
    text(ctx, s, 6 * u, y, 3.3 * u, i === lines.length - 1 && d.place ? 500 : 400, i === lines.length - 1 && d.place ? '#fff' : 'rgb(255 255 255 / 0.84)', w - 12 * u);
    y -= 5 * u;
  }
  if (big.length) {
    y -= 1.8 * u;
    ctx.fillStyle = ACCENT;
    ctx.fillRect(6 * u, y + 0.7 * u, 9 * u, 0.55 * u);
    y -= 2.4 * u;
    let x = 6 * u;
    const px = Math.min(10.5 * u, ((w - 12 * u) / (big.length * 27)) * 7.6);
    for (const v of big) x += number(ctx, v, x, y, px, '#fff', 'rgb(255 255 255 / 0.85)') + 5 * u;
    if (d.note) text(ctx, d.note, 6 * u, y - px - 0.6 * u, 3.1 * u, 500, ACCENT);
  } else if (d.note) text(ctx, d.note, 6 * u, y, 3.1 * u, 500, ACCENT);
}

/** Three instruments in a dark panel, with a compass in the middle. */
function cockpit(ctx: Ctx, w: number, h: number, u: number, d: StampData): void {
  const width = Math.min(w - 8 * u, 104 * u);
  const left = (w - width) / 2;
  const foot = [join([d.place, d.coordinates]), join([when(d), route(d), d.journey === route(d) ? null : d.journey])].filter((s) => s !== '');
  const instruments = d.altitude !== null || d.speed !== null || d.heading !== null;
  const height = (instruments ? (d.note ? 26.5 : 23) : 3) * u + foot.length * 4.7 * u + 1.6 * u;
  const top = h - 4 * u - height;
  round(ctx, left, top, width, height, 3.6 * u);
  ctx.fillStyle = 'rgb(5 14 26 / 0.86)';
  ctx.fill();
  ctx.strokeStyle = 'rgb(255 178 56 / 0.75)';
  ctx.lineWidth = 0.35 * u;
  ctx.stroke();
  if (instruments) {
    const cy = top + 12.4 * u;
    const cx = w / 2;
    const side = width / 2 - 12.5 * u;
    if (d.altitude) box(ctx, left + 3 * u, cy, side - 1 * u, u, 'ALTITUDE', d.altitude, false);
    if (d.speed) box(ctx, left + width - 3 * u, cy, side - 1 * u, u, 'SPEED', d.speed, true);
    if (d.heading && d.headingDeg !== null) compass(ctx, cx, cy, 9 * u, u, d.headingDeg, d.heading.value);
    if (d.note) text(ctx, d.note, cx, top + 25.2 * u, 2.7 * u, 600, ACCENT, undefined, 'center');
  }
  else if (d.note) foot[foot.length - 1] = join([d.note, foot.at(-1) ?? null]);
  foot.forEach((s, i) => text(ctx, s, w / 2, top + height - 2.6 * u - (foot.length - 1 - i) * 4.7 * u, 3.1 * u, i === 0 ? 500 : 400, i === 0 ? '#fff' : '#b9c9da', width - 7 * u, 'center'));
}
function box(ctx: Ctx, x: number, cy: number, width: number, u: number, label: string, v: { value: string; unit: string }, right: boolean): void {
  const align = right ? 'right' : 'left';
  text(ctx, label, x, cy - 5.2 * u, 2.4 * u, 600, '#8fb0d0', undefined, align);
  text(ctx, v.value, x, cy + 3.6 * u, 8.6 * u, 700, '#fff', width, align);
  text(ctx, v.unit, x, cy + 7.6 * u, 3 * u, 500, ACCENT, undefined, align);
}
function compass(ctx: Ctx, cx: number, cy: number, r: number, u: number, deg: number, shown: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, 7);
  ctx.fillStyle = 'rgb(16 34 56 / 0.95)';
  ctx.fill();
  ctx.rotate((-deg * Math.PI) / 180);
  for (let a = 0; a < 360; a += 15) {
    ctx.save();
    ctx.rotate((a * Math.PI) / 180);
    const main = a % 90 === 0;
    ctx.fillStyle = main ? '#fff' : 'rgb(255 255 255 / 0.45)';
    if (!main) ctx.fillRect(-0.12 * u, -r + 0.7 * u, 0.24 * u, a % 45 === 0 ? 1.7 * u : 1.1 * u);
    else text(ctx, 'NESW'[a / 90]!, 0, -r + 3 * u, 2.7 * u, 700, a === 0 ? ACCENT : '#fff', undefined, 'center');
    ctx.restore();
  }
  ctx.rotate((deg * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, -r - 0.2 * u);
  ctx.lineTo(-1.2 * u, -r - 2 * u);
  ctx.lineTo(1.2 * u, -r - 2 * u);
  ctx.fillStyle = ACCENT;
  ctx.fill();
  text(ctx, shown, 0, 1.7 * u, 4.8 * u, 700, '#fff', undefined, 'center');
  ctx.restore();
}

/** A paper ticket with a stub. */
function boarding(ctx: Ctx, w: number, h: number, u: number, d: StampData): void {
  const width = Math.min(w - 8 * u, 108 * u);
  const left = (w - width) / 2;
  const cells: [string, string][] = [];
  if (d.altitude) cells.push(['ALTITUDE', `${d.altitude.value} ${d.altitude.unit}`]);
  if (d.speed) cells.push(['SPEED', `${d.speed.value} ${d.speed.unit}`]);
  if (d.heading) cells.push(['HEADING', `${d.heading.value} ${d.heading.unit}`]);
  if (d.date) cells.push(['DATE', d.date.replace(/ \d{4}$/, '')], ['TIME', d.time!]);
  const title = d.to?.name ?? d.journey ?? d.place;
  const extra = join([d.to || d.journey ? d.place : null, d.coordinates]);
  const rows = Math.ceil(cells.length / 3);
  const height = 7.5 * u + (title ? 12 * u : 1.5 * u) + rows * 9.2 * u + (extra ? 5 * u : 0) + 1.5 * u;
  const top = h - 4 * u - height;
  const stub = 15 * u;
  ctx.shadowColor = 'rgb(0 0 0 / 0.45)';
  ctx.shadowBlur = 3 * u;
  round(ctx, left, top, width, height, 2.6 * u);
  ctx.fillStyle = '#fbf7ee';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.save();
  round(ctx, left, top, width, height, 2.6 * u);
  ctx.clip();
  ctx.fillStyle = '#143a63';
  ctx.fillRect(left, top, width, 6.4 * u);
  text(ctx, d.note ? `GPS BUDDY  ·  ${d.note}` : 'GPS BUDDY', left + 4 * u, top + 4.4 * u, 2.8 * u, 700, d.note ? '#ffcb70' : '#fff');
  ctx.restore();
  const split = left + width - stub;
  ctx.setLineDash([1 * u, 1 * u]);
  ctx.strokeStyle = '#b9ad95';
  ctx.lineWidth = 0.3 * u;
  ctx.beginPath();
  ctx.moveTo(split, top + 7.6 * u);
  ctx.lineTo(split, top + height - 1.5 * u);
  ctx.stroke();
  ctx.setLineDash([]);
  // Lines on the stub, like on a ticket. They carry no information.
  let y = top + 9 * u;
  for (let i = 0; y < top + height - 3 * u; i++) {
    const t = [0.5, 1.1, 0.35, 0.8, 0.5, 0.35, 1.3][i % 7]! * u;
    ctx.fillStyle = '#1c2733';
    ctx.fillRect(split + 3.6 * u, y, stub - 7.2 * u, Math.min(t, top + height - 3 * u - y));
    y += t + [0.5, 0.35, 0.7][i % 3]! * u;
  }
  const inner = width - stub - 8 * u;
  let line = top + 7.5 * u;
  if (title) {
    if (d.to) {
      const half = d.from ? inner / 2 - 5 * u : inner;
      if (d.from) {
        text(ctx, d.from.code, left + 4 * u, line + 7 * u, 8 * u, 800, '#143a63', half);
        text(ctx, d.from.name, left + 4 * u, line + 10.6 * u, 2.8 * u, 500, '#5c5546', half);
        plane(ctx, left + 4 * u + inner / 2, line + 4.6 * u, 3.4 * u);
      }
      const x = left + 4 * u + (d.from ? inner / 2 + 5 * u : 0);
      text(ctx, d.to.code, x, line + 7 * u, 8 * u, 800, '#143a63', half);
      text(ctx, d.to.name, x, line + 10.6 * u, 2.8 * u, 500, '#5c5546', half);
    } else text(ctx, title, left + 4 * u, line + 7.6 * u, 6.4 * u, 800, '#143a63', inner);
    line += 12 * u;
  } else line += 1.5 * u;
  cells.forEach(([label, value], i) => {
    const x = left + 4 * u + ((i % 3) * inner) / 3;
    const top2 = line + Math.floor(i / 3) * 9.2 * u;
    text(ctx, label, x, top2 + 3 * u, 2.2 * u, 600, '#8a7f69');
    text(ctx, value, x, top2 + 7.2 * u, 4 * u, 700, '#1c2733', inner / 3 - 2 * u);
  });
  if (extra) text(ctx, extra, left + 4 * u, top + height - 2.6 * u, 2.9 * u, 500, '#5c5546', inner);
}
function plane(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 2);
  ctx.scale(r / 10, r / 10);
  ctx.translate(-12, -12);
  ctx.fillStyle = '#d98200';
  ctx.fill(new Path2D('M21.5 15.2v-1.9l-7.6-4.8V3.6a1.9 1.9 0 0 0-3.8 0v4.9l-7.6 4.8v1.9l7.6-2.4v4.9l-2 1.5v1.6l3.9-1 3.9 1v-1.6l-2-1.5v-4.9z'));
  ctx.restore();
}
function round(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
