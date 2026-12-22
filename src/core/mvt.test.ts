import { PbfReader, PbfWriter } from 'pbf';
import { describe, expect, it } from 'vitest';
import { clipLine, clipRing, cutVectorTile } from './mvt';

const zz = (n: number) => ((n << 1) ^ (n >> 31)) >>> 0;
const feature = (type: number, geometry: number[], tags: number[] = []) => {
  const f = new PbfWriter();
  f.writePackedVarint(2, tags);
  f.writeVarintField(3, type);
  f.writePackedVarint(4, geometry);
  return f.finish();
};
const tile = (features: Uint8Array[]) => {
  const l = new PbfWriter();
  l.writeStringField(1, 'roads');
  features.forEach((f) => l.writeBytesField(2, f));
  l.writeStringField(3, 'name');
  l.writeVarintField(5, 4096);
  l.writeVarintField(15, 2);
  const t = new PbfWriter();
  t.writeBytesField(3, l.finish());
  return t.finish();
};
function read(t: Uint8Array) {
  const layers: { name: string; keys: string[]; features: { type: number; tags: number[]; geometry: number[] }[] }[] = [];
  const r = new PbfReader(t);
  while (r.pos < r.length) {
    r.readVarint();
    const l = new PbfReader(r.readBytes());
    const layer: (typeof layers)[number] = { name: '', keys: [], features: [] };
    while (l.pos < l.length) {
      const tag = l.readVarint();
      if (tag >> 3 === 1) layer.name = l.readString();
      else if (tag >> 3 === 3) layer.keys.push(l.readString());
      else if (tag >> 3 === 2) {
        const f = new PbfReader(l.readBytes());
        const out = { type: 0, tags: [] as number[], geometry: [] as number[] };
        while (f.pos < f.length) {
          const ft = f.readVarint();
          f.type = ft & 7;
          if (ft >> 3 === 2) out.tags = f.readPackedVarint();
          else if (ft >> 3 === 3) out.type = f.readVarint();
          else if (ft >> 3 === 4) out.geometry = f.readPackedVarint();
        }
        layer.features.push(out);
      } else l.skip(tag);
    }
    layers.push(layer);
  }
  return layers;
}

describe('cutting a vector tile', () => {
  const point = (x: number, y: number) => feature(1, [9, zz(x), zz(y)], [0, 0]);

  it('keeps points of the right quarter and enlarges their position', () => {
    const [layer] = read(cutVectorTile(tile([point(3000, 1000), point(100, 100)]), 2, 1, 0));
    expect(layer).toMatchObject({ name: 'roads', keys: ['name'] });
    expect(layer!.features).toEqual([{ type: 1, tags: [0, 0], geometry: [9, zz(3000 * 2 - 4096), zz(2000)] }]);
  });

  it('leaves a layer out when nothing of it is inside', () => {
    expect(read(cutVectorTile(tile([point(3000, 1000)]), 2, 0, 1))).toEqual([]);
    expect(cutVectorTile(new Uint8Array(), 4, 0, 0)).toHaveLength(0);
  });

  it('never makes coordinates that are too large for the map', () => {
    // A line right through the tile, enlarged 256 times.
    const line = feature(2, [9, zz(0), zz(0), 10, zz(4096), zz(4096)]);
    const [layer] = read(cutVectorTile(tile([line]), 256, 100, 100));
    const g = layer!.features[0]!.geometry;
    expect(g[0]).toBe(9);
    expect(g.slice(1, 3)).toEqual([zz(-128), zz(-128)]);
    expect(g.slice(4)).toEqual([zz(4352), zz(4352)]);
  });

  it('fills the whole square when it lies inside an area', () => {
    const sea = feature(3, [9, zz(0), zz(0), 26, zz(4096), zz(0), zz(0), zz(4096), zz(-4096), zz(0), 15]);
    const [layer] = read(cutVectorTile(tile([sea]), 8, 3, 3));
    expect(layer!.features[0]!.geometry).toHaveLength(1 + 2 + 1 + 6 + 1);
    expect(layer!.features[0]!.geometry.at(-1)).toBe(15);
  });
});

it('splits a line that leaves the square and comes back', () => {
  expect(clipLine([[1, 1], [20, 1], [20, 5], [1, 5]], 0, 10)).toEqual([[[1, 1], [10, 1]], [[10, 5], [1, 5]]]);
  expect(clipLine([[20, 20], [30, 30]], 0, 10)).toEqual([]);
});

it('clips a ring at all sides', () => {
  const r = clipRing([[-5, -5], [15, -5], [15, 15], [-5, 15]], 0, 10);
  expect(new Set(r.map(String))).toEqual(new Set(['0,0', '10,0', '10,10', '0,10']));
  expect(clipRing([[20, 20], [30, 20], [30, 30]], 0, 10)).toEqual([]);
});
