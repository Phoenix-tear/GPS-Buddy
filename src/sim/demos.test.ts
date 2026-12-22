import { describe, expect, it } from 'vitest';
import { FixFilter } from '../core/filter';
import { angleDiff, distance } from '../core/geo';
import { FLAG, type Point } from '../core/model';
import { computeStats } from '../core/stats';
import { DEMOS, demoRoute, demoTrack, GpsSimulator } from './demos';

const EXPECT = {
  'del-ixl': { km: [620, 760], min: [50, 90], alt: [9900, 10200], kmh: [780, 880], gaps: 2 },
  'bom-lhr': { km: [7000, 7900], min: [470, 580], alt: [11150, 11400], kmh: [850, 930], gaps: 3 },
  'manali-keylong': { km: [66, 72], min: [75, 150], alt: [3150, 3280], kmh: [50, 65], gaps: 1 },
  'kalka-shimla': { km: [89, 95], min: [190, 300], alt: [2050, 2110], kmh: [25, 32], gaps: 1 },
  'mumbai-goa': { km: [390, 440], min: [580, 720], alt: [-1, 25], kmh: [38, 42], gaps: 0 },
} as const;

describe('demo journeys', () => {
  it.each(DEMOS.map((d) => [d.id, d] as const))('%s is believable and passes the real filter', (id, d) => {
    const want = EXPECT[id as keyof typeof EXPECT];
    const track = demoTrack(id);
    const s = track.samples;
    for (let i = 1; i < track.seconds; i++) {
      const k = i * 5;
      expect(Math.abs(angleDiff(s[k - 1]!, s[k + 4]!))).toBeLessThan(d.mode === 'plane' ? 3.5 : 60);
      expect(Math.abs(s[k + 2]! - s[k - 3]!)).toBeLessThan(d.mode === 'plane' ? 16 : 3);
      expect(Math.abs(s[k + 3]! - s[k - 2]!)).toBeLessThan(3);
    }
    const start = { lat: s[0]!, lon: s[1]! };
    const end = { lat: s[(track.seconds - 1) * 5]!, lon: s[(track.seconds - 1) * 5 + 1]! };
    expect(distance(start, d.origin)).toBeLessThan(5000);
    expect(distance(end, d.destination)).toBeLessThan(5000);

    const sim = new GpsSimulator(track, { t: Date.UTC(2026, 2, 1), mono: 0 });
    const filter = new FixFilter();
    const points: Point[] = [];
    let rejected = 0;
    for (let sec = 0; sec < track.seconds; sec += 2) {
      const fix = sim.fix(sec);
      if (!fix) continue;
      const r = filter.push(fix);
      if ('point' in r) points.push(r.point);
      else rejected++;
    }
    const st = computeStats(points);
    const between = (v: number, [a, b]: readonly [number, number]) => { expect(v).toBeGreaterThan(a); expect(v).toBeLessThan(b); };
    expect(rejected).toBe(0);
    expect(points.filter((p) => p.flags & FLAG.AFTER_GAP)).toHaveLength(want.gaps);
    between(st.distanceM / 1000, want.km);
    between(st.durationMs / 60_000, want.min);
    between(st.maxAltM!, want.alt);
    between(st.maxSpeedMps! * 3.6, want.kmh);
    expect(demoRoute(d).length).toBeGreaterThan(5);
  });
});
