// The one MapLibre layer that draws everything in 3D. It shares the map's WebGL context.
import * as THREE from 'three';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { localToSphere, multiply, pixelsPerMetre } from './frame';
import { Trail } from './trail';

export interface VehiclePose {
  lat: number;
  lon: number;
  altM: number;
  headingDeg: number;
  /** Nose up is positive. */
  pitchDeg: number;
  /** Right wing down is positive. */
  rollDeg: number;
}

export interface SceneView {
  exaggeration: number;
  /** Length of the vehicle on screen, in CSS pixels. */
  vehiclePx: number;
  lineWidth: number;
  brightness: number;
}

const RAD = Math.PI / 180;

export class SceneLayer implements CustomLayerInterface {
  readonly id = 'gps-buddy-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  readonly trail = new Trail();
  readonly estimate = new Trail();
  view: SceneView = { exaggeration: 1, vehiclePx: 90, lineWidth: 6, brightness: 1 };
  pose: VehiclePose | null = null;
  /** Called at the start of each frame, so positions can move smoothly. */
  beforeDraw: (() => void) | null = null;
  /** Size of the vehicle in metres per model metre in the last frame. */
  vehicleScale = 1;

  private renderer: THREE.WebGLRenderer | null = null;
  private map: MapLibreMap | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly holder = new THREE.Group();
  private readonly sun = new THREE.DirectionalLight('#fff3df', 2.6);
  private readonly sky = new THREE.HemisphereLight('#dcebff', '#6b7480', 1.5);
  private vehicleLength = 40;

  constructor() {
    this.holder.rotation.order = 'ZXY';
    this.sun.position.set(-0.5, -0.4, 0.9);
    this.sky.position.set(0, 0, 1);
    this.scene.add(this.holder, this.sun, this.sky);
  }

  setVehicle(model: THREE.Object3D, lengthM: number): void {
    this.holder.clear();
    this.holder.add(model);
    this.vehicleLength = lengthM;
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
  }

  onRemove(): void {
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }

  render(_gl: WebGL2RenderingContext, input: CustomRenderMethodInput): void {
    const { renderer, map } = this;
    if (!renderer || !map) return;
    this.beforeDraw?.();
    const canvas = map.getCanvas();
    const ratio = map.getPixelRatio();
    const sphere = input.defaultProjectionData.mainMatrix as ArrayLike<number>;
    renderer.resetState();
    const line = { width: canvas.width, height: canvas.height, exaggeration: this.view.exaggeration, lineWidth: this.view.lineWidth * ratio };
    this.trail.draw(renderer, sphere, line);
    this.estimate.draw(renderer, sphere, line);
    if (this.pose) this.drawVehicle(renderer, sphere, this.pose, canvas, ratio);
    renderer.resetState();
  }

  private drawVehicle(renderer: THREE.WebGLRenderer, sphere: ArrayLike<number>, pose: VehiclePose, canvas: HTMLCanvasElement, ratio: number): void {
    const clip = multiply(sphere, localToSphere(pose.lat, pose.lon, pose.altM * this.view.exaggeration));
    const ppm = pixelsPerMetre(clip, canvas.width, canvas.height);
    if (ppm <= 0) return;
    // Real size when that is large enough to read, otherwise a fixed size on screen.
    this.vehicleScale = Math.max(1, (this.view.vehiclePx * ratio) / (ppm * this.vehicleLength));
    this.holder.scale.setScalar(this.vehicleScale);
    this.holder.rotation.set(pose.pitchDeg * RAD, pose.rollDeg * RAD, -pose.headingDeg * RAD);
    this.sun.intensity = 2.6 * this.view.brightness;
    this.sky.intensity = 1.5 * this.view.brightness;
    this.camera.projectionMatrix.fromArray(clip);
    // The vehicle has its own depth range, so it hides itself correctly but never sinks into the ground below it.
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
