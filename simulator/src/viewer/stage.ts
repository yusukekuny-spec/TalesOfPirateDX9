import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { GameData, Manifest, Monster } from '../data.ts';
import { textureQuality } from './assets.ts';
import { Character, Creature } from './character.ts';
import { EffectPlayer } from './effects.ts';

/** Distance between the character and its target, in metres. */
const TARGET_DISTANCE = 4;

/** The 3D view: renderer, lights, camera, the character, its target and all effects. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
  readonly controls: OrbitControls;
  readonly effects: EffectPlayer;
  readonly character: Character;
  readonly target: Creature;
  private readonly scene = new THREE.Scene();
  /** Game axes: Z up, left-handed. Mirroring X makes them ours. */
  private readonly world = new THREE.Group();
  private readonly ground: THREE.Mesh;
  private readonly billboard = new THREE.Matrix4();
  private last = 0;
  private running = false;
  private readonly observer: ResizeObserver;
  private readonly tickers = new Set<(dt: number) => void>();

  constructor(canvas: HTMLCanvasElement, data: GameData, manifest: Manifest) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    // The game mixes colours as they are stored, without conversion to linear light.
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    THREE.ColorManagement.enabled = false;
    textureQuality.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    this.scene.up.set(0, 0, 1);
    this.camera.up.set(0, 0, 1);
    this.world.scale.x = -1;
    this.scene.add(this.world);
    this.effects = new EffectPlayer(data);
    this.character = new Character(data, manifest, this.effects);
    this.target = new Creature(manifest, this.effects);
    this.target.object.position.set(0, TARGET_DISTANCE, 0);
    this.target.object.rotation.z = Math.PI;
    this.target.object.visible = false;
    this.world.add(this.character.object, this.target.object, this.effects.batches.group);

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.9));
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.0);
    sun.position.set(-3, 6, 7);
    this.scene.add(sun);

    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(1, 64),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { reach: { value: 1 } },
        vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 p; uniform float reach;
          void main() {
            float d = length(p);
            float shadow = 0.42 * (1.0 - smoothstep(0.0, 0.55 / reach, d));
            float ring = 0.16 * (1.0 - smoothstep(0.008, 0.02, abs(d * reach - 1.2)));
            gl_FragColor = vec4(vec3(ring > shadow ? 0.75 : 0.0), max(shadow, ring));
          }`,
      }),
    );
    this.ground.scale.setScalar(3);
    (this.ground.material as THREE.ShaderMaterial).uniforms.reach.value = 3;
    this.ground.renderOrder = -1;
    this.scene.add(this.ground);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 25;
    this.controls.maxPolarAngle = Math.PI * 0.55;
    this.resetCamera();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement ?? canvas);
    this.resize();
  }

  /** Look at the character from the front, or from the side when there is a target. */
  resetCamera() {
    if (this.target.object.visible) {
      this.controls.target.set(0, TARGET_DISTANCE / 2, 0.9);
      this.camera.position.set(-8.5, TARGET_DISTANCE / 2 - 1.5, 3);
    } else {
      this.controls.target.set(0, 0, 1.05);
      this.camera.position.set(-1.6, 5.2, 1.9);
    }
    this.controls.update();
  }

  private resize() {
    const box = this.renderer.domElement.parentElement;
    if (!box) return;
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Narrow windows get a wider angle, so that the character always fits.
    this.camera.fov = w < h ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(16)) * Math.min(h / w, 1.6))) : 32;
    this.camera.updateProjectionMatrix();
    if (!this.running) this.draw();
  }

  async showTarget(monster: Monster | null): Promise<boolean> {
    const was = this.target.object.visible;
    const ok = await this.target.show(monster);
    this.target.object.visible = ok && monster !== null;
    if (was !== this.target.object.visible) this.resetCamera();
    return ok;
  }

  /** Called every frame with the seconds that went by. */
  onTick(run: (dt: number) => void) {
    this.tickers.add(run);
    return () => this.tickers.delete(run);
  }

  /** Move everything forward by a number of seconds. */
  advance(dt: number) {
    for (const t of this.tickers) t(dt);
    this.character.update(dt);
    if (this.target.object.visible) this.target.update(dt);
    this.effects.update(dt);
  }

  draw() {
    this.controls.update();
    const e = this.camera.matrixWorld.elements;
    // The camera's right, up and back, mirrored into game axes.
    this.billboard.set(-e[0], -e[4], e[8], 0, e[1], e[5], -e[9], 0, e[2], e[6], -e[10], 0, 0, 0, 0, 1);
    this.effects.draw(this.billboard);
    this.renderer.render(this.scene, this.camera);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.renderer.setAnimationLoop((now) => {
      const dt = Math.min((now - this.last) / 1000, 0.1);
      this.last = now;
      this.advance(Math.max(dt, 0));
      this.draw();
    });
  }

  stop() {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  dispose() {
    this.stop();
    this.observer.disconnect();
    this.controls.dispose();
    this.character.dispose();
    this.target.dispose();
    this.effects.clear();
    this.effects.batches.dispose();
    this.renderer.dispose();
  }
}
