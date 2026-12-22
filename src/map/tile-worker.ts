// Tile work that would make the map stutter on the main thread: sea level for terrain, and cut-outs from lower-detail tiles.
import { cutVectorTile } from '../core/mvt';
import { enlargeTerrain } from '../core/terrain';
import type { Source } from '../core/tiles';

export interface TileJob {
  id: number;
  source: Source;
  bytes: ArrayBuffer;
  /** Which part of the tile to enlarge. Scale 1 is the whole tile. */
  scale: number;
  ox: number;
  oy: number;
}
export interface TileResult {
  id: number;
  data: ImageBitmap | ArrayBuffer | null;
}

const SIZE = 256;

async function terrain(job: TileJob): Promise<ImageBitmap> {
  const bitmap = await createImageBitmap(new Blob([job.bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = g.getImageData(0, 0, SIZE, SIZE);
  const px = image.data;
  // The data also has the sea floor. Ships should not sail kilometres above it, so everything below 0 m becomes 0 m.
  for (let i = 0; i < px.length; i += 4) {
    if (px[i]! < 128) {
      px[i] = 128;
      px[i + 1] = 0;
      px[i + 2] = 0;
    }
  }
  if (job.scale > 1) image.data.set(enlargeTerrain(px, SIZE, job.scale, job.ox, job.oy));
  g.putImageData(image, 0, 0);
  return canvas.transferToImageBitmap();
}

async function picture(job: TileJob): Promise<ImageBitmap> {
  const bitmap = await createImageBitmap(new Blob([job.bytes]));
  if (job.scale === 1) return bitmap;
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  const part = SIZE / job.scale;
  g.drawImage(bitmap, job.ox * part, job.oy * part, part, part, 0, 0, SIZE, SIZE);
  bitmap.close();
  return canvas.transferToImageBitmap();
}

async function work(job: TileJob): Promise<ImageBitmap | ArrayBuffer> {
  if (job.source === 'terrain') return terrain(job);
  if (job.source === 'satellite') return picture(job);
  return new Uint8Array(cutVectorTile(new Uint8Array(job.bytes), job.scale, job.ox, job.oy)).buffer;
}

self.onmessage = async (e: MessageEvent<TileJob>) => {
  let result: TileResult = { id: e.data.id, data: null };
  try {
    result = { id: e.data.id, data: await work(e.data) };
  } catch {
    // A damaged file. The map then uses a lower-detail tile.
  }
  self.postMessage(result, { transfer: result.data ? [result.data] : [] });
};
