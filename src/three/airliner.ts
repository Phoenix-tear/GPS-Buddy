// A twin-engine airliner, made in code. Nose points north (+y), z is up, unit is metres.
import * as THREE from 'three';

type Section = readonly [y: number, z: number, halfWidth: number, halfHeight: number];

/** Joins ellipses along the y axis to one smooth body. */
export function loft(sections: readonly Section[], sides = 20): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  for (const [y, z, w, h] of sections) for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pos.push(Math.cos(a) * w, y, z + Math.sin(a) * h);
  }
  for (let s = 0; s < sections.length - 1; s++) for (let i = 0; i < sides; i++) {
    const a = s * sides + i;
    const b = s * sides + ((i + 1) % sides);
    index.push(a, b, a + sides, b, b + sides, a + sides);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A tapered plate between an inner and an outer edge, used for wings and tail. Edges are [front y, back y, x, z]. */
export function plate(inner: readonly number[], outer: readonly number[], thickness: number, vertical = false): THREE.BufferGeometry {
  const edge = ([f, b, x, z]: readonly number[], t: number) => {
    const side = (d: number, y: number) => (vertical ? [x! + d, y, z!] : [x!, y, z! + d]);
    const mid = f! + (b! - f!) * 0.35;
    return [[...side(0, f!)], [...side(t, mid)], [...side(0, b!)], [...side(-t * 0.6, mid)]];
  };
  const v = [...edge(inner, thickness), ...edge(outer, thickness * 0.35)];
  const faces: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    faces.push(i, j, i + 4, j, j + 4, i + 4);
  }
  faces.push(4, 5, 6, 4, 6, 7);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  g.setIndex(faces);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

export function airliner(accent: string): THREE.Group {
  const g = new THREE.Group();
  const paint = (color: string, more: Partial<THREE.MeshLambertMaterialParameters> = {}) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, ...more });
  const white = paint('#f4f7fa');
  const grey = paint('#b9c4d0');
  const dark = paint('#1c2733');
  const colour = paint(accent);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material) => g.add(new THREE.Mesh(geo, m));

  add(loft([[20, -0.45, 0.05, 0.05], [19.5, -0.4, 0.7, 0.65], [18.4, -0.2, 1.35, 1.3], [16.8, 0, 1.85, 1.85], [14.5, 0, 2, 2.05], [-8, 0, 2, 2.05], [-13, 0.45, 1.5, 1.55], [-17.5, 1.1, 0.75, 0.8], [-20, 1.45, 0.2, 0.25]]), white);
  // Cockpit windows and the row of cabin windows.
  add(loft([[18.35, 0.52, 0.9, 0.62], [17.75, 0.72, 1.32, 0.78], [17.1, 0.98, 1.4, 0.72]], 16), dark);
  for (const s of [-1, 1]) {
    const windows = new THREE.BoxGeometry(0.06, 25, 0.42);
    windows.translate(s * 1.99, 1.5, 0.45);
    add(windows, dark);
    const stripe = new THREE.BoxGeometry(0.05, 28, 0.28);
    stripe.translate(s * 1.985, 0.5, -0.3);
    add(stripe, colour);
    add(plate([5.5, -2.5, s * 1.6, -0.9], [-1.4, -4.6, s * 10, -0.2], 0.42), grey);
    add(plate([-1.4, -4.6, s * 10, -0.2], [-5.6, -7.3, s * 17.2, 0.5], 0.22), grey);
    add(plate([-5.6, -7.3, s * 17.2, 0.5], [-7.4, -8.3, s * 17.7, 2.7], 0.12), colour);
    add(plate([-15.2, -18.2, s * 0.6, 1.2], [-18.6, -20.2, s * 6.4, 1.7], 0.2), grey);
    const engine = loft([[4.6, 0, 0.98, 0.98], [4.2, 0, 1.12, 1.12], [2.4, 0, 1.12, 1.12], [0.4, 0, 0.72, 0.72], [-0.4, 0, 0.3, 0.3]], 16);
    engine.translate(s * 5.7, 0.6, -1.95);
    add(engine, white);
    const intake = new THREE.CircleGeometry(0.93, 16);
    intake.rotateX(-Math.PI / 2);
    intake.translate(s * 5.7, 5.12, -1.95);
    add(intake, dark);
    add(plate([4.3, 0.2, s * 5.7, -0.95], [3, -1, s * 5.7, -0.5], 0.14, true), grey);
  }
  add(plate([-12.4, -18.6, 0, 1.3], [-18.2, -20.8, 0, 8.2], 0.24, true), colour);
  return g;
}
