// Terrarium terrain tiles: height = red * 256 + green + blue / 256 - 32768.
export function decodeHeight(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

export function encodeHeight(h: number): [number, number, number] {
  const v = Math.max(0, Math.min(65535.99609375, h + 32768));
  const r = Math.floor(v / 256);
  const g = Math.floor(v) % 256;
  return [r, g, Math.floor((v - Math.floor(v)) * 256)];
}

/**
 * Cuts one square out of a tile and enlarges it. Heights are decoded before blending and encoded afterwards,
 * because blending the raw colours makes spikes where red changes by one.
 */
export function enlargeTerrain(rgba: Uint8ClampedArray, size: number, scale: number, ox: number, oy: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(size * size * 4);
  const height = (x: number, y: number) => {
    const i = (Math.max(0, Math.min(size - 1, y)) * size + Math.max(0, Math.min(size - 1, x))) * 4;
    return decodeHeight(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!);
  };
  for (let y = 0; y < size; y++) {
    const sy = (oy * size + y + 0.5) / scale - 0.5;
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    for (let x = 0; x < size; x++) {
      const sx = (ox * size + x + 0.5) / scale - 0.5;
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      const top = height(x0, y0) * (1 - fx) + height(x0 + 1, y0) * fx;
      const bottom = height(x0, y0 + 1) * (1 - fx) + height(x0 + 1, y0 + 1) * fx;
      const [r, g, b] = encodeHeight(top * (1 - fy) + bottom * fy);
      const i = (y * size + x) * 4;
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = 255;
    }
  }
  return out;
}
