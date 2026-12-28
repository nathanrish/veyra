import {
  AnimationMixer, Box3, BoxGeometry, Color, CylinderGeometry, DirectionalLight, Fog, Group, HemisphereLight,
  Mesh, MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PointLight, PropertyBinding, Raycaster,
  Scene as ThreeScene, SphereGeometry, Vector2, Vector3, WebGLRenderer,
  type AnimationClip, type BufferGeometry, type Material, type Object3D, type Texture,
} from 'three';
import { clone as cloneModel } from 'three/addons/utils/SkeletonUtils.js';
import { CAMERA, poseInTake, secondsOf, type Pose, type Scene, type SceneNode, type Track } from '@veyra/core';
import { geometryOf } from './geometry.ts';
import { onlyParts, type Model } from './models.ts';
import { blend, Surroundings } from './surroundings.ts';

const RAD = Math.PI / 180;
/** How far shadows reach from where a light aims. */
const REACH = 8;
/** The share of the soft light that comes from straight above, so that things cast a soft shadow where they stand. */
const FROM_ABOVE = 0.35;

export type Setter = (value: number | string) => void;
export interface ModelClips { mixer: AnimationMixer; clips: AnimationClip[]; playing: number }

/**
 * Turns a scene into pixels. The player and the editor both draw through this class, so what an
 * author sees while editing is what a visitor gets.
 */
export class SceneView {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGLRenderer;
  readonly three = new ThreeScene();
  /** Holds the scene's own nodes, apart from anything the editor draws around them. */
  readonly root = new Group();
  /** What the picture is taken with. aim() decides where it stands. */
  readonly camera = new PerspectiveCamera(40, 1, 0.05, 200);
  readonly target = new Vector3();
  fov = 40;
  roll = 0;
  /** The scene's own camera, as animations and the player have moved it, whether or not it is the one in use. */
  readonly own = { position: new Vector3(), target: new Vector3(), fov: 40 };
  readonly clips = new Map<string, ModelClips>();
  aspect = 1;

  #scene: Scene;
  #models: ReadonlyMap<string, Model>;
  #objects = new Map<string, Object3D>();
  /** The model that each object shows. The studio can put another one in its place. */
  #drawnFrom = new Map<string, Model>();
  /** How model parts stood before any animation moved them. */
  #partsAtRest = new Map<Object3D, Object3D>();
  /** The middle of each thing a camera looks at, in its own space. */
  #middles = new Map<Object3D, Vector3>();
  #raycaster = new Raycaster();
  #surroundings: Surroundings;
  /** Stands in for the surroundings on a computer without a graphics chip, where they would make every picture slow. */
  #plain = new HemisphereLight();
  #slow: boolean;
  #above = new DirectionalLight();
  /** Far away, everything dissolves into the background, so a floor has no edge. */
  #haze = new Fog(0);
  #resize: ResizeObserver;

  constructor(readonly container: HTMLElement, scene: Scene, models: ReadonlyMap<string, Model>, onResize: () => void) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.toneMapping = NeutralToneMapping; // Keeps the colours people choose.
    // Beyond 2x, phones pay for pixels nobody can see.
    this.#slow = drawsInSoftware(this.renderer);
    this.renderer.setPixelRatio(this.#slow ? 1 : Math.min(devicePixelRatio, 2));
    this.canvas = this.renderer.domElement;
    this.canvas.tabIndex = 0;
    this.canvas.style.cssText = 'display:block;width:100%;height:100%';
    this.three.add(this.root);
    this.#surroundings = new Surroundings(this.renderer);
    this.three.fog = this.#haze;
    this.#above.position.set(0, 20, 0);
    castFrom(this.#above, 512, 3); // Few pixels spread wide make a soft edge.
    this.three.add(this.#above, this.#above.target, this.#plain);

    this.#models = models;
    this.#scene = { ...scene, nodes: [] };
    this.update(scene, models);
    this.aim(this.poseOf(null));
    container.append(this.canvas);
    this.#resize = new ResizeObserver(() => { if (this.#fit()) onResize(); });
    this.#resize.observe(container);
    this.#fit();
  }

  /** Brings the picture in line with a new version of the scene, touching only what changed. */
  update(scene: Scene, models: ReadonlyMap<string, Model>): void {
    this.#models = models;
    this.three.background = this.#haze.color.set(scene.background);
    const before = new Map(this.#scene.nodes.map((n) => [n.id, n]));
    const wanted = new Set(scene.nodes.map((n) => n.id));
    for (const id of before.keys()) if (!wanted.has(id)) this.#remove(id);
    for (const node of scene.nodes) {
      const old = before.get(node.id);
      const model = node.asset && models.get(node.asset), replaced = model !== undefined && model !== this.#drawnFrom.get(node.id);
      if (old === node && !replaced) continue;
      if (!old || replaced || !sameContent(old, node)) {
        if (old) this.#remove(node.id);
        this.#objects.set(node.id, this.#create(node));
      }
      this.#place(node);
    }
    for (const node of scene.nodes) {
      const parent = node.parent ? this.object(node.parent) : this.root;
      const object = this.object(node.id);
      if (object.parent !== parent) parent.add(object);
    }
    this.#surround(scene);
    this.#scene = scene;
    this.#middles.clear();
    this.#placeCamera();
  }

  /** Soft light is all around a scene, so it is not an object in it. */
  #surround(scene: Scene): void {
    const lights = scene.nodes.flatMap((n) => (n.light?.type === 'ambient' && n.visible ? n.light : []));
    // Metal is black without something to reflect.
    if (this.#slow && !scene.nodes.some((n) => n.shape?.metalness)) {
      const { sky, ground, intensity } = blend(lights);
      this.three.environment = null;
      this.#above.visible = false;
      this.#plain.color.copy(sky);
      this.#plain.groundColor.copy(ground);
      this.#plain.intensity = intensity;
      return;
    }
    this.#plain.intensity = 0;
    const { texture, intensity } = this.#surroundings.of(lights);
    this.three.environment = texture;
    this.three.environmentIntensity = intensity * (1 - FROM_ABOVE);
    this.#above.visible = intensity > 0;
    this.#above.intensity = intensity * FROM_ABOVE;
  }

  /** Puts everything back where the scene says it stands, undoing what tracks have moved. */
  rest(): void {
    for (const node of this.#scene.nodes) this.#place(node);
    for (const [part, before] of this.#partsAtRest) {
      part.position.copy(before.position);
      part.quaternion.copy(before.quaternion);
      part.scale.copy(before.scale);
    }
    this.#placeCamera();
    this.moveShadows(0, 0, 0);
  }

  /** Shadows reach only so far from where a sun aims, so its aim moves along with the player. */
  moveShadows(x: number, y: number, z: number): void {
    this.#above.target.position.set(x, y, z);
    this.#above.position.set(x, y + 20, z);
    for (const { id, light, position } of this.#scene.nodes) {
      if (light?.type !== 'sun') continue;
      const sun = this.object(id) as DirectionalLight;
      sun.target.position.set(x, y, z);
      sun.target.updateMatrixWorld();
      sun.position.set(position[0] + x, position[1] + y, position[2] + z);
    }
  }

  #placeCamera(): void {
    const { position, target, fov } = this.#scene.camera;
    this.own.position.fromArray(position);
    this.own.target.fromArray(target);
    this.own.fov = fov;
  }

  /** Where one of the scene's cameras stands now, or the scene's own camera for null. A filmed one moves on as it is shown. */
  poseOf(camera: string | null, played = 0): Pose {
    const shot = this.#scene.cameras.find((c) => c.id === camera);
    if (!shot) return { position: this.own.position.toArray(), target: this.own.target.toArray(), fov: this.own.fov };
    if (shot.take) return poseInTake(shot, shot.take, played);
    return { position: shot.position, target: shot.lookAt ? this.#middleOf(shot.lookAt) : shot.target, fov: shot.fov };
  }

  /** How long a filmed camera moves by itself. */
  lasts(camera: string | null): number {
    const take = this.#scene.cameras.find((c) => c.id === camera)?.take;
    return take ? secondsOf(take) : 0;
  }

  aim({ position, target, fov, roll = 0 }: Pose): void {
    this.camera.position.set(...position);
    this.target.set(...target);
    this.fov = fov;
    this.roll = roll;
  }

  /** The middle of a thing, wherever it has moved to. Measured once, because that takes long for a detailed model. */
  #middleOf(id: string): [number, number, number] {
    const object = this.object(id);
    object.updateWorldMatrix(true, true);
    let middle = this.#middles.get(object);
    if (!middle) {
      const box = new Box3().setFromObject(object);
      middle = box.isEmpty() ? new Vector3() : object.worldToLocal(box.getCenter(new Vector3()));
      this.#middles.set(object, middle);
    }
    return object.localToWorld(middle.clone()).toArray();
  }

  /** A named part of a node's model, if it has one. */
  part(node: string, name: string): Object3D | undefined {
    // The loader rewrites names three.js cannot address, such as those with spaces.
    const part = this.object(node).getObjectByName(PropertyBinding.sanitizeNodeName(name));
    if (part && !this.#partsAtRest.has(part)) this.#partsAtRest.set(part, part.clone(false));
    return part;
  }

  object(id: string): Object3D {
    const object = this.#objects.get(id);
    if (!object) throw new Error(`No node "${id}" in this scene`);
    return object;
  }

  /** Resolves a track to a direct write once, so playing it needs no lookups. */
  bind(track: Track): Setter {
    const [group, axis] = track.property.split('.') as [string, 'x' | 'y' | 'z' | undefined];
    if (track.node === CAMERA) {
      if (group === 'fov') return (v) => { this.own.fov = v as number; };
      const vector = this.own[group as 'position' | 'target'];
      return (v) => { vector[axis!] = v as number; };
    }
    let object = this.object(track.node);
    if (track.part !== undefined) {
      const part = this.part(track.node, track.part);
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
    if (group === 'color') return (v) => setColor(material, v as string);
    return (v) => setOpacity(material, v as number);
  }

  /** Ids of the nearest visible thing at a point on the page, innermost node first. */
  pick(clientX: number, clientY: number, camera = this.camera): string[] {
    const chain = this.reach(clientX, clientY, camera)?.chain ?? [];
    return chain.flatMap((o) => (o.userData.veyraId as string | undefined) ?? []);
  }

  /** The nearest visible thing at a point on the page: itself and all it is inside of, and how far away it is. */
  reach(clientX: number, clientY: number, camera = this.camera, among = this.root.children): { chain: Object3D[]; distance: number; triangle: number; point: Vector3 } | null {
    const box = this.canvas.getBoundingClientRect();
    const point = new Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2);
    if (camera === this.camera) this.look();
    this.#raycaster.setFromCamera(point, camera);
    for (const hit of this.#raycaster.intersectObjects(among, true)) {
      const chain: Object3D[] = [];
      for (let o: Object3D | null = hit.object; o; o = o.parent) chain.push(o);
      if (chain.every((o) => o.visible)) return { chain, distance: hit.distance, triangle: hit.faceIndex ?? 0, point: hit.point };
    }
    return null;
  }

  /** Turns the camera to where aim() put it. Until then nothing can be found through it, and a tap can come before the first picture. */
  look(): void {
    this.frame(this.camera, this.fov);
    this.camera.lookAt(this.target);
    if (this.roll) this.camera.rotateZ(this.roll);
    this.camera.updateMatrixWorld();
  }

  /** Draws from where aim() put the camera, or through another one such as the editor's. */
  draw(camera?: PerspectiveCamera, looksAt?: Vector3): void {
    if (!camera) this.look();
    const from = camera ?? this.camera;
    // Seen from further away, more has to stay clear.
    this.#haze.near = Math.max(10, from.position.distanceTo(looksAt ?? this.target) * 1.3);
    this.#haze.far = this.#haze.near * 2.4;
    this.renderer.render(this.three, from);
  }

  /** Applies a field of view across the shorter side, so portrait phones see the whole subject. */
  frame(camera: PerspectiveCamera, fov: number): void {
    camera.aspect = this.aspect;
    camera.fov = this.aspect >= 1 ? fov : (2 * Math.atan(Math.tan((fov * RAD) / 2) / this.aspect)) / RAD;
    camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.#above.dispose();
    this.#resize.disconnect();
    for (const { mixer } of this.clips.values()) mixer.stopAllAction();
    free(this.root);
    for (const model of this.#models.values()) free(model.root);
    this.#surroundings.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  #fit(): boolean {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return false;
    this.renderer.setSize(width, height, false);
    this.aspect = width / height;
    return true;
  }

  #place(node: SceneNode): void {
    const object = this.object(node.id);
    placeObject(object, node);
    if (node.shape) {
      const material = (object as Mesh).material as MeshStandardMaterial;
      setColor(material, node.shape.color);
      material.roughness = node.shape.roughness;
      material.metalness = node.shape.metalness;
      material.emissiveIntensity = node.shape.glow;
      setOpacity(material, node.shape.opacity);
    }
    if (node.asset) this.#finish(object, node);
  }

  /** Makes the surfaces of a model rougher or smoother. Copies of a model share their materials, so this one gets its own. */
  #finish(object: Object3D, { finish }: SceneNode): void {
    if (!finish && !object.userData.finished) return;
    object.userData.finished = true;
    const visit = (o: Object3D): void => {
      if (o !== object && o.userData.veyraId) return; // Something else that is inside it.
      if (o instanceof Mesh) {
        const { own } = o.userData as { own?: Material | Material[] };
        const before = (o.userData.own = own ?? o.material) as Material | Material[];
        const made = [before].flat().map((m) => {
          if (!finish || !(m instanceof MeshStandardMaterial) || m.roughnessMap) return m;
          const next = m.clone();
          next.roughness = m.roughness + (finish.roughness - m.roughness) * finish.share;
          return next;
        });
        for (const m of [o.material].flat() as Material[]) if (![before].flat().includes(m)) m.dispose();
        o.material = Array.isArray(before) ? made : made[0]!;
      }
      o.children.forEach(visit);
    };
    visit(object);
  }

  #create(node: SceneNode): Object3D {
    const object = node.light ? createLight(node.light) : createObject(node);
    object.userData.veyraId = node.id;
    if (node.asset) {
      const model = this.#models.get(node.asset);
      if (!model) throw new Error(`The model for "${node.name ?? node.id}" is missing`);
      const root = cloneModel(model.root);
      if (node.parts || node.without) onlyParts(root, node);
      this.#drawnFrom.set(node.id, model);
      object.add(withShadows(root));
      if (model.clips.length) {
        const entry: ModelClips = { mixer: new AnimationMixer(root), clips: model.clips, playing: 0 };
        entry.mixer.addEventListener('finished', () => { entry.playing--; });
        this.clips.set(node.id, entry);
      }
    }
    return object;
  }

  #remove(id: string): void {
    const object = this.object(id);
    // Nodes inside it are nodes of their own: update() removes them or gives them a new parent.
    for (const child of [...object.children]) if (child.userData.veyraId) object.remove(child);
    object.removeFromParent();
    // Copies of a model share its geometry, so only a shape's own parts can be freed here.
    if (object instanceof Mesh) free(object);
    this.clips.get(id)?.mixer.stopAllAction();
    this.clips.delete(id);
    object.traverse((o) => { this.#partsAtRest.delete(o); });
    this.#objects.delete(id);
  }
}

/** A shape, or an empty group for its model or its contents. */
export function createObject(node: SceneNode): Object3D {
  const object = node.shape
    ? withShadows(new Mesh(node.shape.mesh ? geometryOf(node.shape.mesh) : SHAPES[node.shape.type](), node.shape.mesh?.paint ? paintedMaterial() : new MeshStandardMaterial()))
    : new Group();
  object.userData.veyraId = node.id;
  return object;
}

/**
 * A material for shapes with coloured faces. A face's own colour takes the place of the shape's, which
 * three.js cannot do by itself: its vertex colours are mixed into the shape's colour instead.
 */
function paintedMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.paintGlow = { get value() { return material.emissiveIntensity; } };
    shader.vertexShader = `attribute vec4 paint; varying vec4 vPaint;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;');
    shader.fragmentShader = `uniform float paintGlow; varying vec4 vPaint;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vPaint.rgb, step(.5, vPaint.a));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, vPaint.rgb * paintGlow, step(.5, vPaint.a));');
  };
  material.customProgramCacheKey = () => 'painted';
  return material;
}

export function placeObject(object: Object3D, node: SceneNode): void {
  object.visible = node.visible;
  object.position.fromArray(node.position);
  object.rotation.set(node.rotation[0] * RAD, node.rotation[1] * RAD, node.rotation[2] * RAD);
  object.scale.fromArray(node.scale);
}

/** Whether two versions of a node can share one object, needing only a new position or colour. */
function sameContent(a: SceneNode, b: SceneNode): boolean {
  return a.asset === b.asset && `${a.parts}/${a.without}` === `${b.parts}/${b.without}` && a.shape?.type === b.shape?.type && a.shape?.mesh === b.shape?.mesh && a.light === b.light;
}

/** What glows, glows in its own colour. */
function setColor(material: MeshStandardMaterial, color: string): void {
  material.color.set(color);
  material.emissive.copy(material.color);
}

function setOpacity(material: MeshStandardMaterial, opacity: number): void {
  material.opacity = opacity;
  if (material.transparent !== opacity < 1) { material.transparent = opacity < 1; material.needsUpdate = true; }
}

function free(root: Object3D): void {
  root.traverse((o) => {
    if (o instanceof DirectionalLight) o.dispose();
    if (!(o instanceof Mesh)) return;
    (o.geometry as BufferGeometry).dispose();
    for (const m of [o.material].flat() as Material[]) {
      for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) (v as Texture).dispose();
      m.dispose();
    }
  });
}

/** Every plain shape fits a 1 x 1 x 1 space; a node's scale sets its real size. */
const SHAPES: Record<NonNullable<SceneNode['shape']>['type'], () => BufferGeometry> = {
  box: () => new BoxGeometry(),
  sphere: () => new SphereGeometry(0.5, 32, 20),
  cylinder: () => new CylinderGeometry(0.5, 0.5, 1, 64),
  plane: () => new PlaneGeometry(),
};

function createLight(light: NonNullable<SceneNode['light']>): Object3D {
  if (light.type === 'ambient') return new Group(); // Drawn as the scene's surroundings.
  // Without shadows, which would take six more pictures of the scene for every lamp.
  if (light.type === 'lamp') return new PointLight(light.color, light.intensity);
  const sun = new DirectionalLight(light.color, light.intensity);
  castFrom(sun, 2048, 4);
  return sun;
}

/** Such as a virtual machine, or a browser with its graphics acceleration turned off. */
export function drawsInSoftware(renderer: WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|basic render/i.test(name) && !(globalThis as { veyraFullLight?: boolean }).veyraFullLight; // Set by tests of the light itself.
}

function castFrom(light: DirectionalLight, pixels: number, blur: number): void {
  light.castShadow = true;
  light.shadow.mapSize.set(pixels, pixels);
  light.shadow.radius = blur;
  light.shadow.camera.left = light.shadow.camera.bottom = -REACH;
  light.shadow.camera.right = light.shadow.camera.top = REACH;
  light.shadow.normalBias = 0.03;
}

function withShadows<T extends Object3D>(root: T): T {
  root.traverse((o) => { if (o instanceof Mesh) o.castShadow = o.receiveShadow = true; });
  return root;
}
