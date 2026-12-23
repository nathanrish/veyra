import {
  AmbientLight, AnimationMixer, BoxGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight,
  LoopOnce, LoopRepeat, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PropertyBinding,
  Raycaster, Scene as ThreeScene, SphereGeometry, Vector2, Vector3, WebGLRenderer,
  type AnimationClip, type BufferGeometry, type Material, type Object3D, type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneModel } from 'three/addons/utils/SkeletonUtils.js';
import {
  CAMERA, parseScene, Playback, type Action, type Scene, type SceneEvent, type SceneNode, type Track,
} from '@veyra/core';

export { SceneError } from '@veyra/core';

const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const RAD = Math.PI / 180;
/** A finger that moves further than this was scrolling or dragging, not tapping. */
const TAP_SLOP_PX = 10;

export interface MountOptions {
  /** Where the scene's relative asset paths start. Defaults to the page's address. */
  baseUrl?: string | URL;
  /** Supplies a model's bytes instead of downloading them, for example from browser storage. */
  loadAsset?: (file: string) => Promise<ArrayBuffer>;
  /** Overrides the visitor's system setting. */
  reducedMotion?: boolean;
  onFrame?: (info: FrameInfo) => void;
}

export interface FrameInfo {
  /** Time since the previous drawn frame, or null when the scene had been still. */
  gapMs: number | null;
  drawCalls: number;
  triangles: number;
}

export interface Player {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly playback: Playback;
  /** Runs whatever the scene says should happen, as if the visitor had done it. */
  trigger(event: SceneEvent): void;
  /** Where a node's origin appears, in CSS pixels from the canvas's top left. */
  project(nodeId: string): { x: number; y: number };
  dispose(): void;
}

/** Draws a scene in a container and plays it. Rejects with SceneError when the scene is not valid. */
export async function mount(container: HTMLElement, json: unknown, options: MountOptions = {}): Promise<Player> {
  const data = parseScene(json);
  const baseUrl = new URL(options.baseUrl ?? '.', document.baseURI);
  const models = new Map(await Promise.all(
    data.assets.map(async (a) => {
      const bytes = await (options.loadAsset?.(a.file) ?? download(new URL(a.file, baseUrl), a.file));
      return [a.id, await readModel(bytes, a.file)] as const;
    }),
  ));
  return new ScenePlayer(container, data, models, options);
}

interface Model { root: Object3D; clips: AnimationClip[] }

const tooBig = (label: string) => new Error(`${label} is larger than ${MAX_ASSET_BYTES / 1024 / 1024} MB`);

async function download(url: URL, label: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${label} (${response.status})`);
  if (Number(response.headers.get('content-length')) > MAX_ASSET_BYTES) throw tooBig(label);
  return response.arrayBuffer();
}

async function readModel(buffer: ArrayBuffer, label: string): Promise<Model> {
  if (buffer.byteLength > MAX_ASSET_BYTES) throw tooBig(label);

  const loader = new GLTFLoader();
  if (glbUses(buffer, 'EXT_meshopt_compression', label)) {
    // Fetched only for models that need it, to keep the common download small.
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  const gltf = await loader.parseAsync(buffer, '');
  return { root: gltf.scene, clips: gltf.animations };
}

/** Reads a GLB's JSON header, refusing files that point outside themselves. */
function glbUses(buffer: ArrayBuffer, extension: string, label: string): boolean {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error(`${label} is not a GLB file`);
  const length = view.getUint32(12, true);
  if (20 + length > buffer.byteLength) throw new Error(`${label} is damaged`);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
  const uris: unknown[] = [...(header.buffers ?? []), ...(header.images ?? [])].map((x) => x.uri).filter(Boolean);
  if (uris.some((u) => typeof u !== 'string' || !u.startsWith('data:'))) {
    throw new Error(`${label} depends on other files. Export it as one self-contained GLB`);
  }
  return (header.extensionsUsed ?? []).includes(extension);
}

type Setter = (value: number | string) => void;

class ScenePlayer implements Player {
  readonly canvas: HTMLCanvasElement;
  readonly playback: Playback;

  #container: HTMLElement;
  #options: MountOptions;
  #renderer: WebGLRenderer;
  #three = new ThreeScene();
  #camera = new PerspectiveCamera(40, 1, 0.05, 200);
  #target = new Vector3();
  #fov: number;
  #objects = new Map<string, Object3D>();
  #setters = new Map<Track, Setter>();
  #mixers = new Map<string, { mixer: AnimationMixer; clips: AnimationClip[]; playing: number }>();
  #models: Map<string, Model>;

  #raycaster = new Raycaster();
  /** Nodes that react to a pointer, so everything else can be skipped when picking. */
  #clickable = new Set<string>();
  #hoverable = new Set<string>();
  #hovered: string | null = null;
  #down: { id: number; x: number; y: number } | null = null;

  #frame = 0;
  #last: number | null = null;
  #resize: ResizeObserver;
  #abort = new AbortController();

  constructor(container: HTMLElement, readonly scene: Scene, models: Map<string, Model>, options: MountOptions) {
    this.#container = container;
    this.#options = options;
    this.#models = models;
    this.#fov = scene.camera.fov;

    this.#renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = PCFShadowMap;
    // Beyond 2x, phones pay for pixels nobody can see.
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.canvas = this.#renderer.domElement;
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', scene.name);
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:manipulation';

    this.#three.background = new Color(scene.background);
    this.#camera.position.fromArray(scene.camera.position);
    this.#target.fromArray(scene.camera.target);
    this.#build(models);
    for (const timeline of scene.timelines) {
      for (const track of timeline.tracks) this.#setters.set(track, this.#bind(track));
    }
    this.playback = new Playback(scene, (track, value) => this.#setters.get(track)!(value));

    for (const { when } of scene.interactions) {
      if (when.event === 'click') this.#clickable.add(when.node);
      if (when.event === 'hoverStart' || when.event === 'hoverEnd') this.#hoverable.add(when.node);
    }
    container.append(this.canvas);
    this.#listen();
    this.#resize = new ResizeObserver(() => this.#fit());
    this.#resize.observe(container);
    this.#fit();
    this.#start();
  }

  trigger(event: SceneEvent): void {
    for (const it of this.scene.interactions) {
      if (sameEvent(it.when, event)) it.do.forEach((a) => this.#run(a));
    }
    this.#wake();
  }

  project(nodeId: string): { x: number; y: number } {
    const p = this.#object(nodeId).getWorldPosition(new Vector3()).project(this.#camera);
    return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight };
  }

  dispose(): void {
    cancelAnimationFrame(this.#frame);
    this.#abort.abort();
    this.#resize.disconnect();
    for (const { mixer } of this.#mixers.values()) mixer.stopAllAction();
    const free = (root: Object3D) => root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      (o.geometry as BufferGeometry).dispose();
      for (const m of [o.material].flat() as Material[]) {
        for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) (v as Texture).dispose();
        m.dispose();
      }
    });
    free(this.#three);
    for (const model of this.#models.values()) free(model.root);
    this.#renderer.dispose();
    this.#renderer.forceContextLoss();
    this.canvas.remove();
  }

  // Building

  #build(models: Map<string, Model>): void {
    for (const node of this.scene.nodes) {
      const object = this.#create(node, models);
      object.userData.veyraId = node.id;
      object.visible = node.visible;
      object.position.fromArray(node.position);
      object.rotation.set(node.rotation[0] * RAD, node.rotation[1] * RAD, node.rotation[2] * RAD);
      object.scale.fromArray(node.scale);
      this.#objects.set(node.id, object);
    }
    for (const node of this.scene.nodes) {
      (node.parent ? this.#object(node.parent) : this.#three).add(this.#object(node.id));
    }
  }

  #create(node: SceneNode, models: Map<string, Model>): Object3D {
    if (node.light) return createLight(node.light);
    if (node.shape) {
      const { type, color, opacity } = node.shape;
      const material = new MeshStandardMaterial({ color, opacity, transparent: opacity < 1, roughness: 0.7 });
      return withShadows(new Mesh(SHAPES[type](), material));
    }
    const group = new Group();
    if (node.asset) {
      const model = models.get(node.asset)!;
      const root = cloneModel(model.root);
      group.add(withShadows(root));
      if (model.clips.length) {
        const mixer = new AnimationMixer(root);
        const entry = { mixer, clips: model.clips, playing: 0 };
        mixer.addEventListener('finished', () => { entry.playing--; });
        this.#mixers.set(node.id, entry);
      }
    }
    return group;
  }

  /** Resolves a track to a direct write once, so playing it needs no lookups. */
  #bind(track: Track): Setter {
    const [group, axis] = track.property.split('.') as [string, 'x' | 'y' | 'z' | undefined];
    if (track.node === CAMERA) {
      if (group === 'fov') return (v) => { this.#fov = v as number; };
      const vector = group === 'target' ? this.#target : this.#camera.position;
      return (v) => { vector[axis!] = v as number; };
    }
    let object = this.#object(track.node);
    if (track.part !== undefined) {
      // The loader rewrites names three.js cannot address, such as those with spaces.
      const part = object.getObjectByName(PropertyBinding.sanitizeNodeName(track.part));
      if (!part) throw new Error(`Node "${track.node}" has no part named "${track.part}"`);
      object = part;
    }
    switch (group) {
      case 'position': return (v) => { object.position[axis!] = v as number; };
      case 'rotation': return (v) => { object.rotation[axis!] = (v as number) * RAD; };
      case 'scale': return axis
        ? (v) => { object.scale[axis] = v as number; }
        : (v) => { object.scale.setScalar(v as number); };
    }
    const material = (object as Mesh).material as MeshStandardMaterial;
    if (group === 'color') return (v) => { material.color.set(v as string); };
    return (v) => {
      material.opacity = v as number;
      const transparent = (v as number) < 1;
      if (material.transparent !== transparent) { material.transparent = transparent; material.needsUpdate = true; }
    };
  }

  // Interactions

  /** Load events respect reduced motion: jump to the end of a timeline, and leave loops still. */
  #start(): void {
    const calm = this.#options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const it of this.scene.interactions) {
      if (it.when.event !== 'load') continue;
      for (const action of it.do) {
        if (action.action === 'openLink') continue; // Nobody asked to leave the page.
        if (calm && action.action === 'play') {
          const timeline = this.scene.timelines.find((t) => t.id === action.timeline)!;
          if (!timeline.loop) this.playback.seek(timeline.id, timeline.duration);
        } else if (!(calm && action.action === 'playClip')) this.#run(action);
      }
    }
    this.#wake();
  }

  #run(a: Action): void {
    switch (a.action) {
      case 'play': return this.playback.play(a.timeline);
      case 'pause': return this.playback.pause(a.timeline);
      case 'show': this.#object(a.node).visible = true; return;
      case 'hide': this.#object(a.node).visible = false; return;
      case 'openLink': window.open(a.url, '_blank', 'noopener,noreferrer'); return;
      case 'playClip': {
        const entry = this.#mixers.get(a.node);
        const clip = entry?.clips.find((c) => c.name === a.clip);
        if (!entry || !clip) { console.warn(`Veyra: node "${a.node}" has no clip "${a.clip}"`); return; }
        const action = entry.mixer.clipAction(clip);
        if (action.isRunning()) return;
        action.reset().setLoop(a.loop ? LoopRepeat : LoopOnce, Infinity).play();
        entry.playing++;
      }
    }
  }

  #listen(): void {
    const { signal } = this.#abort;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
      this.canvas.addEventListener(type, fn, { signal });

    on('pointerdown', (e) => { if (e.isPrimary && e.button === 0) this.#down = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    on('pointercancel', () => { this.#down = null; });
    on('pointerup', (e) => {
      const down = this.#down;
      if (!down || down.id !== e.pointerId) return;
      this.#down = null;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX) return;
      const node = this.#pick(e, this.#clickable);
      if (node) this.trigger({ event: 'click', node });
    });
    // Touch has no hover: a finger resting on something is about to tap it.
    on('pointermove', (e) => { if (e.pointerType === 'mouse') this.#hover(e); });
    on('pointerleave', () => this.#setHovered(null));
    on('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!this.scene.interactions.some((i) => i.when.event === 'key' && i.when.key === e.code)) return;
      e.preventDefault(); // Space would scroll the page.
      this.trigger({ event: 'key', key: e.code });
    });
  }

  #hover(e: PointerEvent): void {
    if (this.#clickable.size) this.canvas.style.cursor = this.#pick(e, this.#clickable) ? 'pointer' : '';
    if (this.#hoverable.size) this.#setHovered(this.#pick(e, this.#hoverable));
  }

  #setHovered(node: string | null): void {
    const before = this.#hovered;
    if (node === before) return;
    this.#hovered = node;
    if (before) this.trigger({ event: 'hoverEnd', node: before });
    if (node) this.trigger({ event: 'hoverStart', node });
  }

  /** The nearest visible thing under the pointer decides; whatever is behind it is not reachable. */
  #pick(e: PointerEvent, wanted: Set<string>): string | null {
    if (!wanted.size) return null;
    const box = this.canvas.getBoundingClientRect();
    const point = new Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
    this.#raycaster.setFromCamera(point, this.#camera);
    for (const hit of this.#raycaster.intersectObjects(this.#three.children, true)) {
      const chain: Object3D[] = [];
      for (let o: Object3D | null = hit.object; o; o = o.parent) chain.push(o);
      if (chain.some((o) => !o.visible)) continue;
      return chain.map((o) => o.userData.veyraId as string | undefined).find((id) => id && wanted.has(id)) ?? null;
    }
    return null;
  }

  // Drawing

  /** Draws only while something moves, so a still scene costs a phone no battery. */
  #wake(): void {
    if (!this.#frame && !this.#abort.signal.aborted) this.#frame = requestAnimationFrame(this.#tick);
  }

  #tick = (now: number): void => {
    this.#frame = 0;
    const gapMs = this.#last === null ? null : now - this.#last;
    // After a hidden tab, carry on from where it was instead of leaping ahead.
    const seconds = Math.min(gapMs ?? 0, 100) / 1000;
    this.playback.advance(seconds);
    let moving = this.playback.active;
    for (const entry of this.#mixers.values()) {
      if (!entry.playing) continue;
      entry.mixer.update(seconds);
      moving ||= entry.playing > 0;
    }
    this.#draw();
    this.#last = moving ? now : null;
    const { calls, triangles } = this.#renderer.info.render;
    this.#options.onFrame?.({ gapMs, drawCalls: calls, triangles });
    if (moving) this.#wake();
  };

  #draw(): void {
    const { aspect } = this.#camera;
    this.#camera.fov = aspect >= 1 ? this.#fov : (2 * Math.atan(Math.tan((this.#fov * RAD) / 2) / aspect)) / RAD;
    this.#camera.updateProjectionMatrix();
    this.#camera.lookAt(this.#target);
    this.#renderer.render(this.#three, this.#camera);
  }

  #fit(): void {
    const { clientWidth: width, clientHeight: height } = this.#container;
    if (!width || !height) return;
    this.#renderer.setSize(width, height, false);
    this.#camera.aspect = width / height;
    this.#draw(); // Resizing clears the canvas, so draw now to avoid a flash.
  }

  #object(id: string): Object3D {
    const object = this.#objects.get(id);
    if (!object) throw new Error(`No node "${id}" in this scene`);
    return object;
  }
}

function sameEvent(a: SceneEvent, b: SceneEvent): boolean {
  if (a.event !== b.event) return false;
  if ('node' in a) return a.node === (b as typeof a).node;
  if ('key' in a) return a.key === (b as typeof a).key;
  return true;
}

/** Every shape fits a 1 x 1 x 1 space; a node's scale sets its real size. */
const SHAPES: Record<NonNullable<SceneNode['shape']>['type'], () => BufferGeometry> = {
  box: () => new BoxGeometry(),
  sphere: () => new SphereGeometry(0.5, 32, 20),
  cylinder: () => new CylinderGeometry(0.5, 0.5, 1, 64),
  plane: () => new PlaneGeometry(),
};

function createLight(light: NonNullable<SceneNode['light']>): Object3D {
  if (light.type === 'ambient') {
    return light.ground
      ? new HemisphereLight(light.color, light.ground, light.intensity)
      : new AmbientLight(light.color, light.intensity);
  }
  const sun = new DirectionalLight(light.color, light.intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -6;
  sun.shadow.camera.right = sun.shadow.camera.top = 6;
  sun.shadow.normalBias = 0.03;
  return sun;
}

function withShadows<T extends Object3D>(root: T): T {
  root.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
  return root;
}
