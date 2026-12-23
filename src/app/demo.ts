// Plays a simulated journey. It only makes raw positions. The recorder treats them like real ones.
import { demoRoute, DEMOS, demoTrack, GpsSimulator, type DemoInfo } from '../sim/demos';
import type { RawFix } from '../core/model';
import { recorder } from '../recorder';

const TICK_MS = 250;
export type DemoSpeed = 1 | 10 | 60;

export class DemoPlayer {
  speed: DemoSpeed;
  second = 0;
  private readonly sim: GpsSimulator;
  private exact = 0;
  /** Up to here the recorder has everything. On a slow phone that is later than "exact", and it is not a lost GPS signal. */
  private stored = 0;
  private timer = 0;
  private busy = false;
  private last = performance.now();
  paused = false;

  private constructor(readonly info: DemoInfo, private readonly start: { t: number; mono: number }, private readonly onEnd: () => void) {
    this.sim = new GpsSimulator(demoTrack(info.id), start);
    this.speed = info.speed;
  }

  static async begin(id: string, onEnd: () => void): Promise<DemoPlayer> {
    const info = DEMOS.find((d) => d.id === id)!;
    const start = { t: Date.now(), mono: 1_000_000 };
    const player = new DemoPlayer(info, start, onEnd);
    await recorder.start({ mode: info.mode, isDemo: true, name: info.title, origin: info.origin, destination: info.destination, plannedRoute: demoRoute(info), zone: info.zone, demoStart: start });
    player.timer = window.setInterval(() => void player.tick(), TICK_MS);
    return player;
  }

  /** Time in the simulated world, on the clock of the positions. */
  get mono(): number {
    return this.start.mono + this.stored * 1000;
  }
  get seconds(): number {
    return this.sim.track.seconds;
  }

  private async tick(): Promise<void> {
    if (this.busy) return;
    // The time that really passed, so that 60x is 60x on a slow phone too. Long breaks do not count.
    const now = performance.now();
    const passed = Math.min(1500, now - this.last);
    this.last = now;
    if (this.paused || document.hidden) return;
    this.busy = true;
    try {
      this.exact = Math.min(this.seconds, this.exact + (this.speed * passed) / 1000);
      // At 60x a position every 5 simulated seconds is enough, otherwise every 2 as on a real journey.
      const step = this.speed === 60 ? 5 : 2;
      const fixes: RawFix[] = [];
      while (this.second + step <= this.exact) {
        this.second += step;
        const f = this.sim.fix(this.second);
        if (f) fixes.push(f);
      }
      if (fixes.length > 0) await recorder.feedDemo({ fixes });
      this.stored = this.exact;
      if (this.exact >= this.seconds) {
        this.end();
        this.onEnd();
      }
    } finally {
      this.busy = false;
    }
  }

  /** For tests: jumps forward. */
  async skip(seconds: number): Promise<void> {
    const until = Math.min(this.seconds, this.exact + seconds);
    while (this.second + 5 <= until) {
      const fixes: RawFix[] = [];
      for (let i = 0; i < 200 && this.second + 5 <= until; i++) {
        this.second += 5;
        const f = this.sim.fix(this.second);
        if (f) fixes.push(f);
      }
      await recorder.feedDemo({ fixes });
    }
    this.exact = until;
    this.stored = until;
  }

  end(): void {
    window.clearInterval(this.timer);
  }
}
