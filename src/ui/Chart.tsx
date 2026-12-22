import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

interface Props {
  title: string;
  /** Pieces of [time, value]. Between pieces there was no signal. */
  lines: [number, number][][];
  from: number;
  to: number;
  /** The moment shown on the map. */
  t: number;
  onSeek: (t: number) => void;
  format: (v: number) => string;
  value: string;
  zero?: boolean;
}
const W = 600;
const H = 150;
const TOP = 10;

/** One measure over time. Dragging moves the vehicle on the map. */
export function Chart({ title, lines, from, to, t, onSeek, format, value, zero }: Props) {
  const box = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState(false);
  const { path, area, min, max } = useMemo(() => {
    let lo = zero ? 0 : Infinity;
    let hi = -Infinity;
    for (const l of lines) for (const [, v] of l) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    if (!Number.isFinite(hi)) return { path: '', area: '', min: 0, max: 0 };
    const span = Math.max(hi - lo, zero ? 1 : 20);
    const px = (time: number) => (((time - from) / Math.max(1, to - from)) * W).toFixed(1);
    const py = (v: number) => (H - ((v - lo) / span) * (H - TOP)).toFixed(1);
    const parts = lines.filter((l) => l.length > 0).map((l) => l.map(([a, v]) => `${px(a)} ${py(v)}`).join('L'));
    return { path: parts.map((p) => `M${p}`).join(''), area: lines.filter((l) => l.length > 1).map((l, i) => `M${px(l[0]![0])} ${H}L${parts[i] ?? ''}L${px(l.at(-1)![0])} ${H}Z`).join(''), min: lo, max: lo + span };
  }, [lines, from, to, zero]);
  if (!path) return null;
  const seek = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    onSeek(from + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (to - from));
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -0.01, ArrowRight: 0.01 }[e.key];
    if (step) onSeek(Math.max(from, Math.min(to, t + step * (to - from))));
  };
  const x = Math.max(0, Math.min(1, (t - from) / Math.max(1, to - from))) * W;
  return (
    <figure className="chart">
      <figcaption><span>{title}</span><b>{value}</b></figcaption>
      <div className="plot">
        <svg ref={box} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="slider" tabIndex={0} aria-label={`${title}. Drag to move along the journey.`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((x / W) * 100)} aria-valuetext={value}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setActive(true); seek(e); }} onPointerMove={(e) => active && seek(e)} onPointerUp={() => setActive(false)} onPointerCancel={() => setActive(false)} onKeyDown={key}>
          <path d={`M0 ${H}H${W}M0 ${TOP}H${W}M0 ${(H + TOP) / 2}H${W}`} className="grid-line" />
          <path d={area} className="fill" />
          <path d={path} className="line" />
          <path d={`M${x} 0V${H}`} className="cursor" />
        </svg>
        <small className="max">{format(max)}</small>
        <small className="min">{format(min)}</small>
      </div>
    </figure>
  );
}
