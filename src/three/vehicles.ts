// Vehicles made in code. Nose points north (+y), z is up, the lowest point is at z = 0, unit is metres.
import * as THREE from 'three';
import type { Mode } from '../core/model';
import { airliner, loft } from './airliner';

const paint = (color: string, more: Partial<THREE.MeshLambertMaterialParameters> = {}) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, ...more });

class Builder {
  readonly group = new THREE.Group();
  add(geo: THREE.BufferGeometry, m: THREE.Material): this {
    this.group.add(new THREE.Mesh(geo, m));
    return this;
  }
  box(w: number, l: number, h: number, x: number, y: number, z: number, m: THREE.Material): this {
    const g = new THREE.BoxGeometry(w, l, h);
    g.translate(x, y, z + h / 2);
    return this.add(g, m);
  }
  /** A side view (y, z) with the given width. taper makes the top narrower. */
  profile(points: readonly (readonly [number, number])[], width: number, m: THREE.Material, taper = 1): this {
    const shape = new THREE.Shape(points.map(([y, z]) => new THREE.Vector2(y, z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, steps: 1 });
    g.translate(0, 0, -width / 2);
    const p = g.getAttribute('position');
    const zs = points.map(([, z]) => z);
    const low = Math.min(...zs);
    const high = Math.max(...zs);
    for (let i = 0; i < p.count; i++) {
      const y = p.getX(i);
      const z = p.getY(i);
      const x = p.getZ(i) * (1 - (1 - taper) * ((z - low) / (high - low)));
      p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return this.add(g, m);
  }
  wheel(r: number, w: number, x: number, y: number, m: THREE.Material, z = r): this {
    const g = new THREE.CylinderGeometry(r, r, w, 20);
    g.rotateZ(Math.PI / 2);
    g.translate(x, y, z);
    return this.add(g, m);
  }
  /** A round bar between two points. */
  bar(a: readonly number[], b: readonly number[], r: number, m: THREE.Material): this {
    const from = new THREE.Vector3(...(a as [number, number, number]));
    const to = new THREE.Vector3(...(b as [number, number, number]));
    const g = new THREE.CapsuleGeometry(r, from.distanceTo(to), 4, 10);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    g.applyQuaternion(q);
    const mid = from.add(to).multiplyScalar(0.5);
    g.translate(mid.x, mid.y, mid.z);
    return this.add(g, m);
  }
  ball(r: number, x: number, y: number, z: number, m: THREE.Material, stretch = 1): this {
    const g = new THREE.SphereGeometry(r, 16, 12);
    g.scale(1, 1, stretch);
    g.translate(x, y, z);
    return this.add(g, m);
  }
}

function car(accent: string): THREE.Group {
  const b = new Builder();
  const body = paint(accent);
  const glass = paint('#16222e');
  const black = paint('#1a1d21');
  const metal = paint('#c9d1d9');
  b.profile([[2.2, 0.35], [2.25, 0.75], [1.9, 0.92], [0.9, 1.0], [-1.7, 1.02], [-2.15, 0.95], [-2.2, 0.4]], 1.72, body);
  b.profile([[1.0, 0.98], [0.25, 1.5], [-1.15, 1.53], [-1.85, 1.0]], 1.56, glass, 0.8);
  b.box(1.16, 1.25, 0.07, 0, -0.42, 1.52, body);
  for (const x of [-0.84, 0.84]) for (const y of [1.38, -1.35]) b.wheel(0.36, 0.26, x, y, black).wheel(0.2, 0.28, x, y, metal);
  for (const x of [-0.6, 0.6]) b.box(0.36, 0.08, 0.14, x, 2.24, 0.62, paint('#fffbe6', { emissive: '#fff2b0', emissiveIntensity: 0.6 })).box(0.4, 0.08, 0.13, x, -2.22, 0.72, paint('#e2352b', { emissive: '#c01810', emissiveIntensity: 0.5 }));
  return b.group;
}

function train(accent: string): THREE.Group {
  const b = new Builder();
  const body = paint('#f1f4f7');
  const colour = paint(accent);
  const glass = paint('#17222e');
  const dark = paint('#2a3138');
  const roof = paint('#aeb8c2');
  // One carriage in front with a round nose, two behind it.
  const coach = (y0: number, y1: number, nose: boolean) => {
    const ring = (y: number, w: number, h: number, z: number) => [y, z, w, h] as const;
    b.add(loft(nose ? [ring(y1, 0.35, 0.3, 1.5), ring(y1 - 0.7, 1.0, 0.85, 1.7), ring(y1 - 1.9, 1.4, 1.4, 2.05), ring(y1 - 3.4, 1.5, 1.7, 2.3), ring(y0, 1.5, 1.7, 2.3)] : [ring(y1, 1.5, 1.7, 2.3), ring(y0, 1.5, 1.7, 2.3)], 24), body);
    const end = nose ? y1 - 3.6 : y1;
    const mid = (y0 + end) / 2;
    const len = end - y0;
    b.box(3.08, len - 0.8, 0.8, 0, mid, 2.35, glass).box(3.1, len, 0.26, 0, mid, 1.6, colour).box(1.7, len - 0.6, 0.12, 0, mid, 3.92, roof).box(2.3, len - 1, 0.6, 0, mid, 0.4, dark);
    for (const y of [y0 + 1.6, end - 1.2]) for (const x of [-0.75, 0.75]) b.wheel(0.42, 0.2, x, y, dark).wheel(0.42, 0.2, x, y - 1.0, dark);
  };
  coach(1.2, 14, true);
  coach(-6.4, 0.9, false);
  coach(-14, -6.7, false);
  b.add(loft([[13.2, 2.05, 0.7, 0.42], [12.2, 2.62, 1.12, 0.58], [11.4, 3.0, 1.16, 0.5]], 16), glass);
  return b.group;
}

function ship(accent: string): THREE.Group {
  const b = new Builder();
  const hull = new THREE.Shape([[0, 62], [5, 50], [8.6, 34], [9.6, 14], [9.6, -46], [8, -56], [-8, -56], [-9.6, -46], [-9.6, 14], [-8.6, 34], [-5, 50]].map(([x, y]) => new THREE.Vector2(x, y)));
  const deck = (z: number, h: number, scale: [number, number], shift: number, m: THREE.Material) => {
    const g = new THREE.ExtrudeGeometry(hull, { depth: h, bevelEnabled: false });
    g.scale(scale[0], scale[1], 1);
    g.translate(0, shift, z);
    b.add(g, m);
  };
  const white = paint('#f7fafc');
  const glass = paint('#28415a');
  deck(0, 2.2, [0.93, 0.96], 0, paint('#a3342c'));
  deck(2.2, 6.5, [1, 1], 0, paint('#17355a'));
  deck(8.7, 1, [1.02, 1.01], 0, white);
  for (let i = 0; i < 4; i++) {
    deck(9.7 + i * 3.1, 1.6, [0.86 - i * 0.05, 0.76 - i * 0.07], -6 - i * 1.5, white);
    deck(11.3 + i * 3.1, 1.5, [0.83 - i * 0.05, 0.75 - i * 0.07], -6 - i * 1.5, i === 3 ? white : glass);
  }
  b.box(15, 5, 3, 0, 17, 21.6, glass).box(17, 6.5, 0.7, 0, 17, 24.6, white);
  b.add(new THREE.CylinderGeometry(2.4, 3.2, 9, 20).rotateX(Math.PI / 2).translate(0, -24, 26), paint(accent)).add(new THREE.CylinderGeometry(2.42, 2.55, 2, 20).rotateX(Math.PI / 2).translate(0, -24, 30.2), paint('#1a222b'));
  b.bar([0, 10, 25], [0, 10, 36], 0.35, white);
  return b.group;
}

function rider(b: Builder, shirt: THREE.Material, seat: readonly [number, number], hands: readonly [number, number], pedal: number): void {
  const skin = paint('#c98d62');
  const trousers = paint('#26384c');
  const [sy, sz] = seat;
  b.bar([0, sy, sz + 0.08], [0, sy + 0.34, sz + 0.52], 0.15, shirt).ball(0.13, 0, sy + 0.5, sz + 0.84, skin, 1.1).ball(0.155, 0, sy + 0.48, sz + 0.89, paint('#f4f6f8'), 0.8);
  for (const s of [-1, 1]) {
    const y = s * pedal;
    b.bar([s * 0.16, sy + 0.3, sz + 0.5], [s * 0.24, hands[0], hands[1]], 0.05, shirt).bar([s * 0.1, sy, sz + 0.02], [s * 0.12, 0.28 + y, 0.62 + y * 0.5], 0.08, trousers).bar([s * 0.12, 0.28 + y, 0.62 + y * 0.5], [s * 0.12, 0.02 + y, 0.3 + y], 0.06, trousers);
  }
}

function bike(accent: string): THREE.Group {
  const b = new Builder();
  const frame = paint(accent);
  const black = paint('#1b2026');
  for (const y of [0.52, -0.52]) {
    const tyre = new THREE.TorusGeometry(0.33, 0.028, 10, 32);
    tyre.rotateY(Math.PI / 2);
    tyre.translate(0, y, 0.36);
    b.add(tyre, black);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI;
      b.bar([0, y + Math.cos(a) * 0.31, 0.36 + Math.sin(a) * 0.31], [0, y - Math.cos(a) * 0.31, 0.36 - Math.sin(a) * 0.31], 0.005, paint('#cfd6dd'));
    }
  }
  for (const [p, q] of [[[0, -0.52, 0.36], [0, -0.02, 0.3]], [[0, -0.02, 0.3], [0, -0.2, 0.86]], [[0, -0.52, 0.36], [0, -0.17, 0.78]], [[0, -0.02, 0.3], [0, 0.36, 0.8]], [[0, -0.17, 0.78], [0, 0.34, 0.86]], [[0, 0.52, 0.36], [0, 0.35, 0.92]]] as const) b.bar(p, q, 0.024, frame);
  b.bar([-0.24, 0.4, 0.98], [0.24, 0.4, 0.98], 0.022, black).bar([0, 0.35, 0.9], [0, 0.4, 0.98], 0.022, black).box(0.15, 0.27, 0.06, 0, -0.22, 0.88, black);
  rider(b, paint('#f2f5f8'), [-0.2, 0.95], [0.4, 1.0], 0.13);
  return b.group;
}

function walker(accent: string): THREE.Group {
  const b = new Builder();
  const skin = paint('#c98d62');
  const jacket = paint(accent);
  const trousers = paint('#26384c');
  const shoes = paint('#f2f5f8');
  b.bar([0, 0, 0.98], [0, 0.03, 1.36], 0.17, jacket).ball(0.13, 0, 0.06, 1.68, skin, 1.12).ball(0.142, 0, 0.035, 1.73, paint('#2b1d14'), 0.95);
  b.box(0.3, 0.18, 0.44, 0, -0.22, 1.0, paint('#2f7f86'));
  for (const s of [-1, 1]) {
    b.bar([s * 0.09, 0, 0.92], [s * 0.1, s * 0.17 + 0.05, 0.5], 0.085, trousers).bar([s * 0.1, s * 0.17 + 0.05, 0.5], [s * 0.1, s * 0.26, 0.12], 0.065, trousers);
    b.box(0.11, 0.27, 0.09, s * 0.1, s * 0.26 + 0.05, 0, shoes);
    b.bar([s * 0.21, 0.02, 1.38], [s * 0.26, -s * 0.13, 1.1], 0.055, jacket).bar([s * 0.26, -s * 0.13, 1.1], [s * 0.24, -s * 0.13 + 0.17, 0.92], 0.045, jacket).ball(0.055, s * 0.24, -s * 0.13 + 0.19, 0.9, skin);
  }
  return b.group;
}

export interface Vehicle {
  model: THREE.Object3D;
  lengthM: number;
  /** Size on the screen compared with the plane. */
  size: number;
}

export function makeVehicle(mode: Mode, accent = '#ffb238'): Vehicle {
  switch (mode) {
    case 'plane': return { model: airliner(accent), lengthM: 40, size: 1 };
    case 'car': return { model: car(accent), lengthM: 4.5, size: 0.62 };
    case 'train': return { model: train(accent), lengthM: 28, size: 0.95 };
    case 'ship': return { model: ship(accent), lengthM: 118, size: 0.95 };
    case 'bike': return { model: bike(accent), lengthM: 1.7, size: 0.6 };
    case 'walk': return { model: walker(accent), lengthM: 1.8, size: 0.62 };
  }
}
