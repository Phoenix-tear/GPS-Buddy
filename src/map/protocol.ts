// Gives MapLibre its tiles: saved file, then internet, then a cut-out from a lower-detail tile. So the map never has holes.
import { addProtocol } from 'maplibre-gl';
import { ancestor, type Source, type Tile } from '../core/tiles';
import { recorder } from '../recorder';
import type { TileJob, TileResult } from './tile-worker';

export const tileState = {
  /** Off in the "airplane mode" preview, and when the user wants no mobile data for the map. */
  network: true,
  /** How often a cut-out was needed, and how often nothing at all was found. For tests and the preview. */
  enlarged: 0,
  empty: 0,
};

const workers = Array.from({ length: 2 }, () => new Worker(new URL('./tile-worker.ts', import.meta.url), { type: 'module' }));
const waiting = new Map<number, (r: TileResult['data']) => void>();
let nextJob = 0;
for (const w of workers) {
  w.onmessage = (e: MessageEvent<TileResult>) => {
    waiting.get(e.data.id)?.(e.data.data);
    waiting.delete(e.data.id);
  };
}
function run(job: Omit<TileJob, 'id'>): Promise<TileResult['data']> {
  const id = nextJob++;
  return new Promise((done) => {
    waiting.set(id, done);
    workers[id % workers.length]!.postMessage({ ...job, id }, [job.bytes]);
  });
}

const EMPTY_VECTOR = new ArrayBuffer(0);

export async function loadTile(source: Source, tile: Tile, signal?: AbortSignal): Promise<ImageBitmap | ArrayBuffer> {
  for (let z = tile.z; z >= 0; z--) {
    const a = ancestor(tile, z);
    const bytes = await recorder.getTile({ source, z, x: a.x, y: a.y, network: tileState.network && z === tile.z });
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!bytes) continue;
    if (source === 'vector' && z === tile.z) return bytes;
    const data = await run({ source, bytes, scale: a.scale, ox: a.ox, oy: a.oy });
    if (!data) continue;
    if (z < tile.z) tileState.enlarged++;
    return data;
  }
  tileState.empty++;
  if (source === 'vector') return EMPTY_VECTOR;
  throw new Error('No tile');
}

export function installProtocol(): void {
  addProtocol('gps', async ({ url }, abort) => {
    const [, source, z, x, y] = /^gps:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)/.exec(url)!;
    const data = await loadTile(source as Source, { z: Number(z), x: Number(x), y: Number(y) }, abort.signal);
    return { data };
  });
}
