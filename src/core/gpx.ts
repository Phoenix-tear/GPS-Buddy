import { FLAG, type Point } from './model';

/** Control characters are not allowed in XML at all, not even escaped. */
const legal = (c: string) => c >= ' ' || c === '\n' || c === '\t';
const escape = (s: string) => [...s].filter(legal).join('').replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** GPX 1.1. Gaps and pauses start a new track segment, so other apps do not draw a line that was never measured. */
export function toGpx(name: string, points: readonly Point[], creator: string): string {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gpx version="1.1" creator="${escape(creator)}" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gb="https://github.com/Phoenix-tear/GPS-Buddy/gpx/1">`,
    `  <trk>`,
    `    <name>${escape(name)}</name>`,
  ];
  let open = false;
  for (const p of points) {
    if (open && p.flags & (FLAG.AFTER_GAP | FLAG.AFTER_PAUSE)) {
      out.push('    </trkseg>');
      open = false;
    }
    if (!open) {
      out.push('    <trkseg>');
      open = true;
    }
    const ele = p.altMsl === null ? '' : `<ele>${p.altMsl.toFixed(1)}</ele>`;
    const sat = p.sats === null ? '' : `<sat>${p.sats}</sat>`;
    const ext = [p.speed === null ? '' : `<gb:speed>${p.speed.toFixed(2)}</gb:speed>`, p.heading === null ? '' : `<gb:course>${p.heading.toFixed(1)}</gb:course>`].join('');
    out.push(`      <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${ele}<time>${new Date(p.t).toISOString()}</time>${sat}${ext ? `<extensions>${ext}</extensions>` : ''}</trkpt>`);
  }
  if (open) out.push('    </trkseg>');
  out.push('  </trk>', '</gpx>', '');
  return out.join('\n');
}
