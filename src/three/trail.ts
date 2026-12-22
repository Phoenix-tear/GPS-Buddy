// The trail in the air: a line with a constant width on screen, and a soft curtain below it.
import * as THREE from 'three';
import { multiply, originToSphere, toSphere, upAt, type Vec3 } from './frame';

export interface TrailPoint {
  lat: number;
  lon: number;
  /** Above sea level, without exaggeration. */
  altM: number;
  /** 0 to 1, position on the colour scale. */
  value: number;
  /** Not connected to the point before it, for example after a pause. */
  breakBefore?: boolean;
}

const CHUNK = 512;
const LINE_VERTEX = /* glsl */ `
  attribute vec3 up; attribute float alt; attribute float value;
  attribute vec3 position2; attribute vec3 up2; attribute float alt2; attribute float value2;
  attribute vec2 corner;
  uniform float exaggeration; uniform vec2 viewport; uniform float width;
  varying float vValue; varying float vSide;
  void main() {
    vec4 a = projectionMatrix * vec4(position + up * alt * exaggeration, 1.0);
    vec4 b = projectionMatrix * vec4(position2 + up2 * alt2 * exaggeration, 1.0);
    // Cut the piece that lies behind the camera, or the line would flip over.
    float near = 1e-6;
    if (a.w < near && b.w < near) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    if (a.w < near) a = mix(b, a, (b.w - near) / (b.w - a.w));
    if (b.w < near) b = mix(a, b, (a.w - near) / (a.w - b.w));
    vec2 dir = (b.xy / b.w - a.xy / a.w) * viewport;
    float len = length(dir);
    dir = len > 1e-4 ? dir / len : vec2(1.0, 0.0);
    vec4 p = corner.x < 0.5 ? a : b;
    vec2 off = (vec2(-dir.y, dir.x) * corner.y + dir * (corner.x * 2.0 - 1.0) * 0.5) * width;
    p.xy += off / viewport * p.w;
    // A hair closer to the camera, so the line stays above its own curtain.
    p.z -= 0.00002 * p.w;
    gl_Position = p;
    vValue = corner.x < 0.5 ? value : value2;
    vSide = corner.y;
  }`;
const RAMP = /* glsl */ `
  uniform vec3 ramp[5];
  vec3 colour(float v) {
    float x = clamp(v, 0.0, 1.0) * 4.0;
    vec3 c = mix(ramp[0], ramp[1], clamp(x, 0.0, 1.0));
    c = mix(c, ramp[2], clamp(x - 1.0, 0.0, 1.0));
    c = mix(c, ramp[3], clamp(x - 2.0, 0.0, 1.0));
    return mix(c, ramp[4], clamp(x - 3.0, 0.0, 1.0));
  }`;
const LINE_FRAGMENT = /* glsl */ `
  ${RAMP}
  uniform float opacity; varying float vValue; varying float vSide;
  void main() {
    float edge = 1.0 - smoothstep(0.55, 1.0, abs(vSide));
    float core = 1.0 - smoothstep(0.0, 0.5, abs(vSide));
    float a = edge * opacity;
    gl_FragColor = vec4((colour(vValue) + core * 0.18) * a, a);
  }`;
const CURTAIN_VERTEX = /* glsl */ `
  attribute vec3 up; attribute float alt; attribute float value; attribute float top;
  uniform float exaggeration; varying float vValue; varying float vTop;
  void main() {
    gl_Position = projectionMatrix * vec4(position + up * alt * exaggeration * top, 1.0);
    vValue = value; vTop = top;
  }`;
const CURTAIN_FRAGMENT = /* glsl */ `
  ${RAMP}
  uniform float opacity; varying float vValue; varying float vTop;
  void main() {
    float a = opacity * (0.05 + 0.4 * vTop * vTop);
    gl_FragColor = vec4(colour(vValue) * a, a);
  }`;

function material(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

/** Up to 512 points around their own origin, so that numbers stay small enough for the graphics card. */
class Chunk {
  readonly line: THREE.Mesh;
  readonly curtain: THREE.Mesh;
  readonly lineScene = new THREE.Scene();
  readonly curtainScene = new THREE.Scene();
  count = 0;
  private pieces = 0;
  private readonly data = new Float32Array(CHUNK * 8);
  private readonly lineBuffer: THREE.InstancedInterleavedBuffer;
  private readonly curtainBuffer: THREE.InterleavedBuffer;
  private readonly curtainData = new Float32Array(CHUNK * 2 * 9);
  private readonly index = new Uint16Array(CHUNK * 6);

  constructor(readonly origin: Vec3, line: THREE.Material, curtain: THREE.Material) {
    // One instance joins point i and i + 1: the second half of the attributes is the same buffer, one point further.
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), 2));
    quad.setIndex([0, 1, 2, 2, 1, 3]);
    this.lineBuffer = new THREE.InstancedInterleavedBuffer(new Float32Array(CHUNK * 16), 16, 1);
    this.lineBuffer.setUsage(THREE.DynamicDrawUsage);
    for (const [name, size, offset] of [['position', 3, 0], ['up', 3, 3], ['alt', 1, 6], ['value', 1, 7], ['position2', 3, 8], ['up2', 3, 11], ['alt2', 1, 14], ['value2', 1, 15]] as const) {
      quad.setAttribute(name, new THREE.InterleavedBufferAttribute(this.lineBuffer, size, offset));
    }
    quad.instanceCount = 0;
    this.line = new THREE.Mesh(quad, line);

    const wall = new THREE.BufferGeometry();
    this.curtainBuffer = new THREE.InterleavedBuffer(this.curtainData, 9);
    this.curtainBuffer.setUsage(THREE.DynamicDrawUsage);
    for (const [name, size, offset] of [['position', 3, 0], ['up', 3, 3], ['alt', 1, 6], ['value', 1, 7], ['top', 1, 8]] as const) {
      wall.setAttribute(name, new THREE.InterleavedBufferAttribute(this.curtainBuffer, size, offset));
    }
    wall.setIndex(new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage));
    wall.setDrawRange(0, 0);
    this.curtain = new THREE.Mesh(wall, curtain);
    for (const m of [this.line, this.curtain]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
    }
    this.lineScene.add(this.line);
    this.curtainScene.add(this.curtain);
  }

  get full(): boolean {
    return this.count >= CHUNK;
  }

  add(p: TrailPoint): void {
    const i = this.count++;
    this.write(i, p);
    if (i > 0 && !p.breakBefore) {
      const g = this.line.geometry as THREE.InstancedBufferGeometry;
      const n = this.pieces++;
      this.lineBuffer.set(this.data.subarray((i - 1) * 8, (i + 1) * 8), n * 16);
      this.lineBuffer.addUpdateRange(n * 16, 16);
      this.lineBuffer.needsUpdate = true;
      g.instanceCount = this.pieces;
      const v = i * 2;
      this.index.set([v - 2, v - 1, v, v, v - 1, v + 1], n * 6);
      const index = this.curtain.geometry.index!;
      index.addUpdateRange(n * 6, 6);
      index.needsUpdate = true;
      this.curtain.geometry.setDrawRange(0, this.pieces * 6);
    }
  }

  private write(i: number, p: TrailPoint): void {
    const at = toSphere(p.lat, p.lon, 0);
    const up = upAt(p.lat, p.lon);
    const row = [at[0] - this.origin[0], at[1] - this.origin[1], at[2] - this.origin[2], ...up, p.altM, p.value];
    this.data.set(row, i * 8);
    this.curtainData.set([...row, 1, ...row, 0], i * 18);
    this.curtainBuffer.addUpdateRange(i * 18, 18);
    this.curtainBuffer.needsUpdate = true;
  }

  dispose(): void {
    this.line.geometry.dispose();
    this.curtain.geometry.dispose();
  }
}

export class Trail {
  private chunks: Chunk[] = [];
  private last: TrailPoint | null = null;
  private readonly shared = {
    exaggeration: { value: 1 },
    ramp: { value: ['#3d8bff', '#23c9d8', '#5fe08a', '#ffd84d', '#ff6a3d'].map((c) => new THREE.Color().setStyle(c, THREE.LinearSRGBColorSpace)) },
  };
  private readonly lineMaterial = material(LINE_VERTEX, LINE_FRAGMENT, { ...this.shared, viewport: { value: new THREE.Vector2(1, 1) }, width: { value: 6 }, opacity: { value: 1 } });
  private readonly curtainMaterial = material(CURTAIN_VERTEX, CURTAIN_FRAGMENT, { ...this.shared, opacity: { value: 1 } });
  private readonly camera = new THREE.Camera();
  curtain = true;

  get pointCount(): number {
    return this.chunks.reduce((n, c) => n + c.count, 0);
  }

  setRamp(colours: readonly string[]): void {
    this.shared.ramp.value = colours.map((c) => new THREE.Color().setStyle(c, THREE.LinearSRGBColorSpace));
  }

  set(points: readonly TrailPoint[]): void {
    this.clear();
    for (const p of points) this.append(p);
  }

  append(p: TrailPoint): void {
    let chunk = this.chunks[this.chunks.length - 1];
    if (!chunk || chunk.full) {
      const from = this.last;
      chunk = new Chunk(toSphere(p.lat, p.lon, 0), this.lineMaterial, this.curtainMaterial);
      this.chunks.push(chunk);
      if (from && !p.breakBefore) chunk.add({ ...from, breakBefore: true });
    }
    chunk.add(p);
    this.last = p;
  }

  clear(): void {
    for (const c of this.chunks) c.dispose();
    this.chunks = [];
    this.last = null;
  }

  draw(renderer: THREE.WebGLRenderer, matrix: ArrayLike<number>, view: { width: number; height: number; exaggeration: number; lineWidth: number }): void {
    this.shared.exaggeration.value = view.exaggeration;
    this.lineMaterial.uniforms['viewport']!.value.set(view.width, view.height);
    this.lineMaterial.uniforms['width']!.value = view.lineWidth;
    const chunks = this.chunks.map((c) => ({ c, m: multiply(matrix, originToSphere(c.origin)) }));
    for (const layer of ['curtainScene', 'lineScene'] as const) {
      if (layer === 'curtainScene' && !this.curtain) continue;
      for (const { c, m } of chunks) {
        this.camera.projectionMatrix.fromArray(m);
        renderer.render(c[layer], this.camera);
      }
    }
  }

  dispose(): void {
    this.clear();
    this.lineMaterial.dispose();
    this.curtainMaterial.dispose();
  }
}
