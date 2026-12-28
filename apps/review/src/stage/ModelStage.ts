import {
  AnimationMixer, Box3, Color, DirectionalLight, GridHelper, HemisphereLight, MathUtils, NeutralToneMapping, PerspectiveCamera, PMREMGenerator, PropertyBinding,
  Raycaster, Scene, Vector2, Vector3, WebGLRenderer, type AnimationAction, type Mesh, type Object3D, type SkinnedMesh, type Texture,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Model } from '@veyra/player/models';
import { drawsInSoftware } from '@veyra/player/view';
import { carry, describe, hitAt, whereIs, type Anchor, type Hit } from './anchor.ts';
import { playedTo, secondsOf, within, type Manifest } from './frames.ts';
import { shrink, type Listeners, type Pin, type Point, type Stage } from './stage.ts';

const array = (v: Vector3) => v.toArray().map((n) => Number(n.toFixed(5))) as [number, number, number];

/** A model or a shot in 3D, as its file has it: nothing of Veyra's own is added but light and a floor grid. */
export class ModelStage implements Stage {
  readonly element = document.createElement('div');
  frame: number;
  playing = false;
  /** The shot's own camera, if the file has one. */
  readonly own: PerspectiveCamera | null = null;
  #through = false;
  #renderer: WebGLRenderer;
  #scene = new Scene();
  #camera = new PerspectiveCamera(35, 1, 0.01, 1000);
  #controls: OrbitControls;
  #gate = document.createElement('div');
  #mixer: AnimationMixer;
  #actions: AnimationAction[];
  #box = new Box3();
  #surroundings: Texture | null = null;
  #resize: ResizeObserver;
  #due = 0;
  #began = { frame: 0, at: 0 };
  #gone = false;

  constructor(readonly model: Model, readonly manifest: Manifest, readonly on: Listeners) {
    this.frame = manifest.first;
    const renderer = this.#renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const slow = drawsInSoftware(renderer);
    renderer.setPixelRatio(slow ? 1 : Math.min(devicePixelRatio, 2));
    renderer.toneMapping = NeutralToneMapping; // Keeps the colours that the artist chose.
    const { canvas } = this;
    canvas.tabIndex = 0;
    this.element.className = 'stage';
    this.#gate.className = 'gate';
    this.element.append(canvas, this.#gate);

    this.#scene.background = new Color('#2b2b2b');
    this.#scene.add(model.root);
    const sun = new DirectionalLight('#ffffff', 1.6), fill = new DirectionalLight('#ffffff', 0.5);
    sun.position.set(3, 5, 4); fill.position.set(-4, 2, -3);
    this.#scene.add(sun, fill, new HemisphereLight('#ffffff', '#8a8a8a', slow ? 1.6 : 0.5));
    if (!slow) { // Metal is black without something to reflect.
      const light = new PMREMGenerator(renderer);
      this.#surroundings = light.fromScene(new RoomEnvironment(), 0.04).texture;
      this.#scene.environment = this.#surroundings;
      this.#scene.environmentIntensity = 0.6;
      light.dispose();
    }

    // A file from Blender moves everything at once. In others, each animation is another thing to do.
    this.#mixer = new AnimationMixer(model.root);
    this.#actions = (manifest.together ? model.clips : model.clips.slice(0, 1)).map((clip) => {
      const action = this.#mixer.clipAction(clip);
      action.play();
      action.paused = true;
      return action;
    });
    const cameras: PerspectiveCamera[] = [];
    model.root.traverse((o) => {
      if ((o as PerspectiveCamera).isPerspectiveCamera) cameras.push(o as PerspectiveCamera);
      if ((o as SkinnedMesh).isSkinnedMesh) o.frustumCulled = false; // Its pose can take it out of where the file says it is.
    });
    const called = PropertyBinding.sanitizeNodeName(manifest.camera ?? ''); // As three.js names it.
    this.own = cameras.find((c) => c.name === called || c.parent?.name === called) ?? cameras[0] ?? null;

    this.#pose();
    this.#box.setFromObject(model.root);
    if (this.#box.isEmpty()) this.#box.set(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
    const size = this.#box.getSize(new Vector3()).length() || 1, middle = this.#box.getCenter(new Vector3());
    this.#camera.near = size / 500; this.#camera.far = size * 50;
    if (!this.own) {
      const grid = new GridHelper(10 ** Math.ceil(Math.log10(size)) * 2, 20, '#4a4a4a', '#3a3a3a');
      grid.position.set(middle.x, this.#box.min.y, middle.z);
      this.#scene.add(grid);
    }
    // Before the controls hear of a press, it has to be their camera that is on show.
    canvas.addEventListener('pointerdown', () => { if (this.#controls.enabled) this.#stepOut(); });
    canvas.addEventListener('wheel', () => this.#stepOut(), { passive: true });
    this.#controls = new OrbitControls(this.#camera, canvas);
    this.#controls.addEventListener('change', () => this.#draw());
    this.frameAll();
    this.through = !!this.own;
    this.#resize = new ResizeObserver(() => this.#fit());
    this.#resize.observe(this.element);
  }

  get canvas() { return this.#renderer.domElement; }
  /** Whether the shot's own camera is the one in use. */
  get through() { return this.#through; }
  set through(through: boolean) { this.#through = through && !!this.own; this.#aim(); this.on.moved(); }
  /** While somebody points at a spot, a press must not turn the model. */
  set pointing(pointing: boolean) { this.#controls.enabled = !pointing; }

  /** Shows all of it, from a little above and to the side. */
  frameAll(): void {
    this.#through = false;
    const middle = this.#box.getCenter(new Vector3()), radius = this.#box.getSize(new Vector3()).length() / 2 || 1;
    const across = Math.min(1, this.#camera.aspect);
    this.#controls.target.copy(middle);
    this.#camera.fov = 35;
    this.#camera.position.copy(middle).addScaledVector(new Vector3(0.55, 0.35, 1).normalize(), radius * 1.05 / Math.sin(MathUtils.degToRad(35 / 2)) / across);
    this.#aim();
    this.on.moved();
  }

  /** From the shot's camera to one that can be moved, without a jump. */
  #stepOut(): void {
    if (!this.#through) return;
    this.#through = false;
    const ahead = this.#camera.getWorldDirection(new Vector3());
    const far = Math.max(this.#box.getCenter(new Vector3()).sub(this.#camera.position).dot(ahead), this.#camera.near * 10);
    this.#controls.target.copy(this.#camera.position).addScaledVector(ahead, far);
    this.#aim();
    this.on.moved();
  }

  #fit(): void {
    const { clientWidth: w, clientHeight: h } = this.element;
    if (!w || !h) return;
    const first = this.#camera.aspect === 1 && !this.#through;
    this.#renderer.setSize(w, h, false);
    this.#camera.aspect = w / h;
    if (first) this.frameAll();
    this.#aim();
    this.#paint(); // At once, or it is black until the next picture.
  }

  #aim(): void {
    const { own } = this, camera = this.#camera;
    this.#gate.hidden = !this.#through;
    if (this.#through && own) {
      own.updateWorldMatrix(true, false);
      own.matrixWorld.decompose(camera.position, camera.quaternion, new Vector3());
      // Whatever shape the page has, all of the shot's picture is in it, and a frame shows where it ends.
      const { clientWidth: w, clientHeight: h } = this.element, aspect = this.manifest.aspect ?? own.aspect;
      const height = Math.min(h, w / aspect);
      this.#gate.style.cssText = `width:${height * aspect}px;height:${height}px`;
      camera.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(own.fov / 2)) * (h / height || 1)));
    } else camera.lookAt(this.#controls.target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.#draw();
  }

  #pose(): void {
    const at = secondsOf(this.manifest, this.frame);
    for (const action of this.#actions) action.time = Math.min(action.getClip().duration, Math.max(0, at));
    this.#mixer.update(0);
    this.model.root.updateMatrixWorld(true);
  }

  show(frame: number): void {
    this.frame = within(this.manifest, frame);
    this.#began = { frame: this.frame, at: performance.now() };
    this.#pose();
    this.#aim();
    this.on.moved();
  }

  play(): void {
    if (this.playing || this.manifest.first === this.manifest.last) return;
    this.playing = true;
    this.#began = { frame: this.frame, at: performance.now() };
    this.on.moved();
    this.#draw();
  }
  pause(): void { if (this.playing) { this.playing = false; this.on.moved(); } }

  #draw(): void {
    if (!this.#gone && !this.#due) this.#due = requestAnimationFrame(() => {
      this.#due = 0;
      if (this.playing) {
        const frame = playedTo(this.manifest, this.#began.frame, (performance.now() - this.#began.at) / 1000);
        if (frame !== this.frame) { this.frame = frame; this.#pose(); this.#aim(); this.on.moved(); }
      }
      this.#paint();
      if (this.playing) this.#draw();
    });
  }
  #paint(): void { this.#renderer.render(this.#scene, this.#camera); this.on.drawn(); }

  #ray({ x, y }: Point): Raycaster {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((x / this.element.clientWidth) * 2 - 1, 1 - (y / this.element.clientHeight) * 2), this.#camera);
    return ray;
  }
  /** The first thing that a ray meets. */
  #meets(ray: Raycaster): { mesh: Mesh; triangle: number; point: Vector3; distance: number } | null {
    this.model.root.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) { (o as SkinnedMesh).boundingSphere = null; (o as SkinnedMesh).boundingBox = null; } }); // They are from another pose.
    for (const { object, faceIndex, point, distance } of ray.intersectObject(this.model.root)) {
      if ((object as Mesh).isMesh && faceIndex != null && shown(object)) return { mesh: object as Mesh, triangle: faceIndex, point, distance };
    }
    return null;
  }

  pick(point: Point): Anchor | null {
    const met = this.#meets(this.#ray(point)), hit = met && hitAt(met.mesh, met.triangle, met.point);
    if (!hit) return null;
    const { position, fov, aspect } = this.#camera;
    const target = this.#through ? position.clone().add(this.#camera.getWorldDirection(new Vector3()).multiplyScalar(met.distance)) : this.#controls.target;
    return { ...describe(hit), frame: this.frame, view: { position: array(position), target: array(target), camera: this.#through, fov: Number(fov.toFixed(3)), aspect: Number(aspect.toFixed(4)) } };
  }

  find(anchor: Anchor, exact: boolean): Pin {
    const carried = anchor.on === '3d' ? carry(anchor, this.model.root) : null;
    return { place: carried?.hit ?? null, frame: within(this.manifest, anchor.frame), unsure: !carried, near: !exact && carried?.how === 'near' };
  }

  point({ place }: Pin): (Point & { hidden: boolean }) | null {
    if (!place) return null;
    const { spot } = whereIs(place as Hit);
    const at = spot.clone().project(this.#camera);
    if (at.z > 1 || at.z < -1) return null;
    const { clientWidth: w, clientHeight: h } = this.element;
    return { x: (at.x + 1) / 2 * w, y: (1 - at.y) / 2 * h, hidden: false };
  }
  /** Whether something stands in front of it. Takes a while on a large model, so it is asked only when things rest. */
  covered({ place }: Pin): boolean {
    if (!place) return false;
    const { spot } = whereIs(place as Hit), way = spot.clone().sub(this.#camera.position), distance = way.length();
    const met = this.#meets(new Raycaster(this.#camera.position, way.normalize()));
    return !!met && met.distance < distance * 0.995;
  }

  recall(anchor: Anchor): void {
    this.pause();
    this.show(anchor.frame);
    if (anchor.on !== '3d') return;
    if (anchor.view.camera && this.own) { this.through = true; return; }
    this.#through = false;
    // In a narrower window than theirs, it shows more above and below, so that nothing is cut off at the sides.
    const { fov, aspect } = anchor.view;
    this.#camera.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(fov / 2)) * Math.max(1, aspect / this.#camera.aspect)));
    this.#camera.position.set(...anchor.view.position);
    this.#controls.target.set(...anchor.view.target);
    this.#controls.update();
    this.#aim();
    this.on.moved();
  }

  picture(mark?: Point): string | null {
    this.#paint(); // The browser forgets a drawing once it is on screen.
    const { width, height } = this.canvas, ratio = this.#renderer.getPixelRatio();
    return shrink(this.canvas, width, height, mark && { x: mark.x * ratio, y: mark.y * ratio });
  }

  dispose(): void {
    this.#gone = true;
    cancelAnimationFrame(this.#due);
    this.#resize.disconnect();
    this.#controls.dispose();
    this.#surroundings?.dispose();
    this.model.root.traverse((o: Object3D) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const m of [mesh.material].flat()) { for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) (v as Texture).dispose(); m.dispose(); }
    });
    this.#renderer.dispose();
    this.#renderer.forceContextLoss(); // Browsers allow only a few at a time.
    this.element.remove();
  }
}

const shown = (o: Object3D | null): boolean => !o || (o.visible && shown(o.parent));
