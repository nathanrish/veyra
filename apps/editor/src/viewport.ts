import {
  Box3, Box3Helper, BoxGeometry, BoxHelper, BufferGeometry, Euler, Float32BufferAttribute, Color, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh,
  MeshBasicMaterial, PerspectiveCamera, Quaternion, SphereGeometry, Vector3, type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ViewHelper } from 'three/addons/helpers/ViewHelper.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { mount, type Player } from '@veyra/player';
import { showLamp } from '@veyra/player/things';
import { SceneView, type Setter } from '@veyra/player/view';
import { CAMERA, flatten, nearestRotation, sampleTrack, thingOf, withDescendants, type Property, type Scene, type Pose, type SceneNode, type Shot, type Track, type Values } from '@veyra/core';
import { isOfRoom, kept, withGuests } from '@veyra/core/room';
import type { Item, Side } from '@veyra/core/versions';
import { createGrid } from './grid.ts';
import { DetailView } from './engine/view.ts';
import { ShapeView, type PartsView } from './shapeView.ts';
import { meshOf } from './shaping.ts';
import { TryOut, TurningView } from './turning.ts';
import { messageOf, round, type EditorState, type EditorStore, type Tool } from './store.ts';

const DEG = 180 / Math.PI;
const TAP_SLOP_PX = 6;
type Placement = Pick<SceneNode, 'position' | 'rotation' | 'scale'>;
const LABELS: Record<Tool, string> = { translate: 'Move', rotate: 'Turn', scale: 'Resize' };
const GROUPS: Record<Tool, string> = { translate: 'position', rotate: 'rotation', scale: 'scale' };

/** The same as what is chosen in the panels. */
const ACCENT = 0x7aa2ff;

/** What only this version changed, what only the other one did, and what both did. The same as in the list of differences. */
const MARKS: Record<Item['by'], number> = { here: 0x7aa2ff, there: 0x62cf8a, both: 0xf2b84b };

/** Closer than this to the free camera, a camera in the scene would only fill the picture with its own lines. */
const TOO_CLOSE = 0.8;

/** A style that is being tried is drawn, although it is not in the scene yet. */
const drawn = ({ scene, styling }: EditorState): Scene => (styling && !styling.before ? styling.scene : scene);

export type Acted = { tracks: readonly Track[]; time: number } | { pose: () => void };

/** The 3D editing view: the shared scene drawing, plus a free camera, handles and a selection box. */
export class Viewport {
  #view: SceneView;
  #camera = new PerspectiveCamera(40, 1, 0.05, 500);
  #orbit: OrbitControls;
  #handles: TransformControls;
  #outline: BoxHelper | null = null;
  #helpers = new Group();
  #grid = createGrid();
  /** The small axes in a corner, which show how the view is turned. */
  #compass: ViewHelper;
  #own: ShapeView;
  #detail: DetailView;
  #turning: TurningView;
  #trying: TryOut | null = null;
  /** Shows where the scene's cameras stand. */
  #markers = new Map<string, Object3D>();
  /** Shows where the scene's lamps hang, because light itself cannot be seen or pressed. */
  #lamps = new Map<string, Mesh>();
  #tracks: { track: Track; set: Setter }[] = [];
  /** The version of the animation that #tracks belongs to. */
  #bound: readonly Track[] | null = null;
  #shown: EditorState;
  /** The scene as it plays, in this same picture. */
  #live: Player | null = null;
  /** Where the free view stood before play began, and what is played from if there is nobody to follow. */
  #left: { position: Vector3; target: Vector3 } | null = null;
  #playedFrom: Scene['camera'] | null = null;
  /** Another version of the scene in a picture of its own, seen from the same place. */
  #other: { view: SceneView; camera: PerspectiveCamera; orbit: OrbitControls } | null = null;
  #differences = new Map<SceneView, Group>();
  #starting = false;
  #frame = 0;
  #abort = new AbortController();
  #unsubscribe: (() => void)[];

  constructor(container: HTMLElement, private store: EditorStore) {
    const state = store.state;
    this.#shown = state;
    this.#view = new SceneView(container, state.scene, store.models, () => this.#render());
    const { canvas, three } = this.#view;
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-label', '3D view');

    this.#helpers.add(this.#grid);
    three.add(this.#helpers);
    this.#own = new ShapeView(three);
    this.#detail = new DetailView(three);
    this.#turning = new TurningView(this.#helpers, () => this.#view);

    this.#camera.position.copy(this.#view.camera.position);
    this.#orbit = new OrbitControls(this.#camera, canvas);
    this.#orbit.target.copy(this.#view.target);
    this.#orbit.maxDistance = 200;
    this.#orbit.addEventListener('change', this.#redraw);

    this.#compass = new ViewHelper(this.#camera, canvas);
    this.#compass.setLabels('X', 'Y', 'Z');
    this.#compass.location = { top: 4, right: 4, bottom: 0, left: null };

    this.#handles = new TransformControls(this.#camera, canvas);
    this.#handles.setColors('#e5484d', '#3aa655', '#3e63dd', '#ffd84d');
    three.add(this.#handles.getHelper());
    this.#handles.addEventListener('change', this.#redraw);
    this.#handles.addEventListener('objectChange', () => {
      if (this.#shape.active) this.#shape.preview(); else this.#outline?.update();
    });
    this.#handles.addEventListener('dragging-changed', (e) => {
      this.#orbit.enabled = !e.value;
      if (e.value) { store.clock.pause(); if (!this.#shown.shaping) this.#live?.hold(this.#shown.selection); } else { this.#commitDrag(); this.#live?.hold(null); }
    });

    this.#listenForTurning(canvas);
    this.#listenForTaps(canvas);
    this.#listenForPointing(canvas);
    this.#unsubscribe = [
      store.subscribe(() => this.#sync(store.state)),
      store.clock.subscribe(() => { this.#pose(); this.#redraw(); }),
    ];
    this.#syncMarkers();
    this.#syncLamps();
    this.#sync(state);
    this.#orbit.update();
    this.#redraw();
  }

  /** What is on screen now, as a camera of the scene. */
  currentView(): Pick<Shot, 'position' | 'target' | 'fov'> {
    return this.#shown.through
      ? { position: rounded(this.#view.camera.position), target: rounded(this.#view.target), fov: this.#view.fov }
      : { position: rounded(this.#camera.position), target: rounded(this.#orbit.target), fov: this.#fov };
  }

  /** While a camera is being set up, the free view is as wide as that camera's, so taking it over changes nothing. */
  get #fov(): number {
    const { scene, panel } = this.#shown;
    const chosen = panel && panel !== 'journey' ? scene.cameras.find((c) => c.id === panel.camera) : null;
    return (chosen ?? scene.camera).fov;
  }

  /** Where a new object should land: the middle of the view, or beside whatever already stands there. Something wide needs more room. */
  dropPoint(half = 0.5): [number, number, number] {
    const [tx, , tz] = rounded(this.#playing ? this.#view.target : this.#orbit.target);
    let x = Math.round(tx * 2) / 2;
    const z = Math.round(tz * 2) / 2;
    const taken = this.#shown.scene.nodes
      .filter((n) => !n.light && n.shape?.type !== 'plane')
      .map((n) => this.#view.object(n.id).getWorldPosition(new Vector3()));
    const wide = this.#shown.scene.nodes
      .filter((n) => !n.parent && !n.light && n.shape?.type !== 'plane' && (n.kind || half > 0.5))
      .map((n) => new Box3().setFromObject(this.#view.object(n.id)))
      .filter((b) => !b.isEmpty() && b.max.x - b.min.x < 8); // Not the ground itself.
    while (taken.some((p) => Math.abs(p.x - x) < 1 && Math.abs(p.z - z) < 1)
      || wide.some((b) => x + half > b.min.x && x - half < b.max.x && z + half > b.min.z && z - half < b.max.z)) x += 1.5;
    return [x, 0, z];
  }

  focus(id: string): void {
    const box = new Box3().setFromObject(this.#view.object(id));
    if (box.isEmpty()) box.setFromCenterAndSize(this.#view.object(id).getWorldPosition(new Vector3()), new Vector3(1, 1, 1).multiplyScalar(2 / Math.sqrt(3)));
    this.#frameBox(box);
  }
  #frameBox(box: Box3): void {
    const center = box.getCenter(new Vector3());
    const radius = Math.min(box.getSize(new Vector3()).length() / 2, 15);
    const away = this.#camera.position.clone().sub(this.#orbit.target).normalize();
    const shorterFov = this.#fov / DEG;
    this.#orbit.target.copy(center);
    this.#camera.position.copy(center).addScaledVector(away, Math.max(radius, 0.2) * 1.2 / Math.sin(shorterFov / 2));
    this.#orbit.update();
    this.#redraw();
  }

  /** Where a place in the scene is in the picture, from -1 to 1 each way, and where a place in an object is in the scene. Used by the browser tests. */
  project(at: [number, number, number]): [number, number, number] { this.#camera.updateMatrixWorld(); return new Vector3(...at).project(this.#camera).toArray(); }
  placeIn(id: string, at: [number, number, number]): [number, number, number] { const o = this.#view.object(id); o.updateWorldMatrix(true, false); return o.localToWorld(new Vector3(...at)).toArray(); }

  /**
   * Pictures of one thing by itself, or of the whole scene, seen from some directions. Handles and outlines are not in
   * them, and the view on screen stays as it is: everything happens before the browser shows the next picture.
   */
  photograph(id: string | null, from: readonly (readonly [number, number, number])[], size = 512): string[] {
    const { scene } = this.#shown, view = this.#view, inside = id ? withDescendants(scene, id) : null;
    const box = new Box3(), hidden: Object3D[] = [];
    view.three.updateMatrixWorld(true);
    view.three.traverse((o) => {
      if (!('isMesh' in o || 'isLine' in o || 'isPoints' in o || 'isSprite' in o)) return;
      let owner: Object3D | null = o;
      while (owner && !owner.userData.veyraId) owner = owner.parent;
      const node = owner && scene.nodes.find((n) => n.id === owner.userData.veyraId);
      if (!node || (inside && !inside.has(node.id))) { if (o.layers.isEnabled(0)) { o.layers.disable(0); hidden.push(o); } return; }
      if (inside || node.shape?.type !== 'plane') box.expandByObject(o);
    });
    try {
      if (box.isEmpty()) return [];
      const middle = box.getCenter(new Vector3()), radius = Math.max(box.getSize(new Vector3()).length() / 2, 0.01);
      const camera = new PerspectiveCamera(), paper = document.createElement('canvas'), pen = paper.getContext('2d')!;
      paper.width = paper.height = size;
      return from.map((way) => {
        view.frame(camera, 30);
        camera.position.copy(middle).addScaledVector(new Vector3(...way).normalize(), (radius * 1.06) / Math.sin(15 / DEG));
        camera.near = radius / 50;
        camera.far = radius * 60;
        camera.updateProjectionMatrix();
        if (Math.abs(way[0]) + Math.abs(way[2]) < 1e-6) camera.up.set(0, 0, way[1] > 0 ? -1 : 1); else camera.up.set(0, 1, 0);
        camera.lookAt(middle);
        camera.updateMatrixWorld();
        view.draw(camera, middle);
        const { width, height } = view.canvas, side = Math.min(width, height);
        pen.drawImage(view.canvas, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size);
        return paper.toDataURL('image/jpeg', 0.85);
      });
    } finally {
      for (const o of hidden) o.layers.enable(0);
      this.#render();
    }
  }

  /** Steps back until something new can be seen whole, with everything else still in the picture. */
  reveal(id: string): void {
    if (this.#live) return;
    const box = new Box3().setFromObject(this.#view.object(id));
    if (box.isEmpty()) return;
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    this.#view.frame(this.#camera, this.#fov);
    for (let i = 0; i < 40; i++) {
      this.#camera.updateMatrixWorld();
      // The bar at the foot covers part of the picture.
      if (corners.every((c) => { const p = c.clone().project(this.#camera); return Math.abs(p.x) < 0.95 && p.y < 0.95 && p.y > -0.75 && p.z < 1; })) break;
      this.#camera.position.sub(this.#orbit.target).multiplyScalar(1.06).add(this.#orbit.target);
    }
    this.#orbit.update();
    this.#redraw();
  }

  /** The placement that keeps a node where it is on screen after it moves into another one. */
  placementInside(id: string, parent: string | null): Placement {
    const world = this.#view.object(id).matrixWorld;
    const base = parent ? this.#view.object(parent).matrixWorld : new Matrix4();
    const position = new Vector3(), turn = new Quaternion(), scale = new Vector3();
    base.clone().invert().multiply(world).decompose(position, turn, scale);
    return placement(position, new Euler().setFromQuaternion(turn), scale);
  }

  /** Where a node or a camera appears on the page. Used by the browser tests. */
  pagePosition(id: string): { x: number; y: number } {
    this.#render(); // A change made just now may not have been drawn yet.
    const object = this.#markers.get(id) ?? this.#view.object(id);
    return this.#onPage(object.getWorldPosition(new Vector3()));
  }

  // Comparing

  /** Draws the version that is compared with in another place, until the answer is called. */
  besides(container: HTMLElement): () => void {
    const { compare } = this.#shown;
    if (!compare) return () => {};
    const view = new SceneView(container, compare.scene, this.store.models, () => this.#render());
    view.canvas.style.touchAction = 'none';
    view.canvas.setAttribute('aria-label', `3D view of ${compare.name}`);
    // Turning either picture turns both.
    const orbit = new OrbitControls(this.#camera, view.canvas);
    orbit.target = this.#orbit.target;
    orbit.maxDistance = this.#orbit.maxDistance;
    orbit.addEventListener('change', this.#redraw);
    this.#other = { view, camera: new PerspectiveCamera(40, 1, 0.05, 500), orbit };
    this.#markDifferences();
    this.#redraw();
    return () => {
      if (this.#other?.view !== view) return;
      this.#other = null;
      orbit.dispose();
      this.#markDifferences();
      view.dispose();
      this.#redraw();
    };
  }

  /** Puts a box around everything that differs, in both pictures. */
  #markDifferences(): void {
    for (const group of this.#differences.values()) { group.removeFromParent(); for (const box of group.children as Box3Helper[]) box.dispose(); }
    this.#differences.clear();
    const { compare } = this.#shown;
    if (!compare || !this.#other) return;
    for (const [side, view] of [['here', this.#view], ['there', this.#other.view]] as const) {
      const group = new Group();
      for (const item of compare.merging.items) {
        const box = this.#boxOf(item, side);
        if (box) group.add(new Box3Helper(box.expandByScalar(0.03), MARKS[item.ask ? 'both' : item.by]));
      }
      view.three.add(group);
      this.#differences.set(view, group);
    }
  }
  /** The room that something takes up in one of the two versions, or null if it is not there. */
  #boxOf(item: Item, side: Side): Box3 | null {
    const view = side === 'here' ? this.#view : this.#other?.view, scene = side === 'here' ? this.#shown.scene : this.#shown.compare?.scene;
    const box = new Box3();
    if (!view || !scene) return null;
    for (const { id, light } of scene.nodes) {
      if (!item.nodes.includes(id) || (light && light.type !== 'lamp')) continue;
      const object = view.object(id);
      object.updateWorldMatrix(true, true);
      if (light) box.union(new Box3().setFromCenterAndSize(object.getWorldPosition(new Vector3()), new Vector3(0.3, 0.3, 0.3))); else box.expandByObject(object);
    }
    return box.isEmpty() ? null : box;
  }
  /** Goes to something that differs, wherever it is. */
  showItem(item: Item): void {
    const boxes = (['here', 'there'] as const).flatMap((side) => this.#boxOf(item, side) ?? []);
    if (boxes.length) this.#frameBox(boxes.reduce((all, b) => all.union(b)));
    const { scene } = this.#shown;
    if (scene.nodes.some((n) => n.id === item.id)) this.store.select(item.id);
  }
  /** The two scenes as they are drawn. Used by the browser tests. */
  get marks(): { here: number; there: number } | null {
    return this.#other && { here: this.#differences.get(this.#view)!.children.length, there: this.#differences.get(this.#other.view)!.children.length };
  }

  // Playing

  /** Whether presses and keys go to the scene. */
  get #playing(): boolean { return !!this.#live && this.#shown.running === 'play'; }
  /** The scene as it plays here. Used by the browser tests. */
  get live(): Player | null { return this.#live; }

  /** With no player to follow, it is played from where its author is looking. */
  #staged(scene: Scene): Scene {
    const played = scene.player || !this.#playedFrom ? scene : { ...scene, camera: this.#playedFrom };
    if (!this.#guests.length) return played;
    return this.#peopled = kept(this.#peopled, withGuests(played, this.#guests));
  }
  #guests: readonly number[] = [];
  #peopled: Scene | null = null;
  /** Lets guests into the scene while it plays, each with a figure. */
  setGuests(guests: readonly number[]): void {
    this.#guests = guests;
    this.#live?.update(this.#staged(drawn(this.#shown)));
    this.#redraw();
  }

  async #play(): Promise<void> {
    if (this.#starting) return; // Stopped and played again before it had begun: the first start will do.
    this.#starting = true;
    this.#left = { position: this.#camera.position.clone(), target: this.#orbit.target.clone() };
    this.#playedFrom = this.currentView();
    const running = () => this.#shown.running !== null && !this.#abort.signal.aborted;
    try {
      const live = await mount(this.#view.container, this.#staged(this.#shown.scene), {
        inside: { view: this.#view, models: this.store.models, draw: () => this.#render() }, scroller: this.#view.container,
        // Whoever presses Play here has asked for movement.
        reducedMotion: false,
      });
      if (!running()) { live.dispose(); return this.#backToWork(); }
      this.#live = live;
      live.update(this.#staged(this.#shown.scene)); // It may have changed while the player was loading.
      this.#lend();
    } catch (e) {
      if (running()) this.store.stopPlay(`This scene could not play. ${messageOf(e)}`);
    } finally {
      this.#starting = false;
    }
  }

  /** Gives the presses and keys to the scene or to the studio. */
  #lend(): void {
    const live = this.#live!, playing = this.#playing;
    live.listening = playing;
    this.#orbit.enabled = !playing;
    if (playing) live.focus(); else {
      // The free view takes over from where the picture is now.
      this.#camera.position.copy(this.#view.camera.position);
      this.#orbit.target.copy(this.#view.target);
      this.#orbit.update();
    }
    this.#showSelection();
    this.#redraw();
  }

  /** Puts everything back where its author left it. */
  #backToWork(): void {
    this.#live?.dispose();
    this.#live = null;
    this.#view.update(this.#shown.scene, this.store.models);
    this.#bound = null;
    if (this.#left) { this.#camera.position.copy(this.#left.position); this.#orbit.target.copy(this.#left.target); }
    this.#left = null;
    this.#orbit.enabled = !this.#shown.through;
    this.#orbit.update();
    this.#pose();
    this.#showSelection(); // What the handles held may have been rebuilt.
    this.#redraw();
  }

  dispose(): void {
    this.#live?.dispose();
    this.#live = null;
    for (const stop of this.#unsubscribe) stop();
    this.#abort.abort();
    cancelAnimationFrame(this.#frame);
    this.#handles.dispose();
    this.#orbit.dispose();
    this.#compass.dispose();
    this.#grid.geometry.dispose();
    this.#grid.material.dispose();
    this.#outline?.dispose();
    for (const marker of [...this.#markers.values(), ...this.#lamps.values()]) freeMarker(marker);
    this.#own.dispose();
    this.#detail.dispose();
    this.#trying = null;
    this.#turning.dispose();
    this.#other?.orbit.dispose();
    this.#other?.view.dispose();
    this.#other = null;
    this.#view.dispose();
  }

  /** The parts of the shape being edited, whichever kind it is. */
  get #shape(): PartsView { return this.#detail.active ? this.#detail : this.#own; }

  #sync(state: EditorState): void {
    const before = this.#shown;
    this.#shown = state;
    const scene = drawn(state), changed = scene !== drawn(before) || state.restored !== before.restored;
    if (changed) {
      if (this.#live) this.#live.update(this.#staged(scene)); else this.#view.update(scene, this.store.models);
      this.#bound = null; // Objects may have been rebuilt.
    }
    if (this.#other && state.compare && (state.compare !== before.compare || state.restored !== before.restored)) {
      if (state.compare.scene !== before.compare?.scene || state.restored !== before.restored) this.#other.view.update(state.compare.scene, this.store.models);
      this.#markDifferences();
    }
    if (!this.#live && (changed || state.timelineId !== before.timelineId)) this.#pose();
    if (state.scene.cameras !== before.scene.cameras) this.#syncMarkers();
    if (state.scene.nodes !== before.scene.nodes) this.#syncLamps();
    // Stepping out of a camera leaves the free view where it stood, ready to be adjusted from there.
    if (before.through && before.through !== CAMERA && !state.through) {
      this.#camera.position.copy(this.#view.camera.position);
      this.#orbit.target.copy(this.#view.target);
      this.#orbit.update();
    }
    const shaped = this.store.shaped;
    const detail = this.store.detail;
    if (changed || state.shaping !== before.shaping || state.selection !== before.selection || state.working !== before.working) {
      if (shaped?.shape) this.#own.show(this.#view.object(shaped.id), meshOf(shaped), state.shaping!); else this.#own.hide();
      if (shaped && detail) this.#detail.show(this.#view.object(shaped.id), detail, state.shaping!); else this.#detail.hide();
    }
    this.#handles.setSpace(shaped ? 'local' : 'world');
    this.#handles.setMode(state.selection ? state.tool : 'translate');
    if (!this.#handles.dragging) this.#orbit.enabled = !state.through && !this.#playing && !this.#filmed;
    if (this.#other) this.#other.orbit.enabled = !state.through;
    this.#placeMarkers();
    this.#showSelection();
    if (state.trying !== before.trying) if (state.trying) this.#try(state.trying); else this.#stopTrying();
    this.#showTurning(before);
    if (state.running !== before.running) {
      if (!before.running) void this.#play(); else if (!state.running) { if (this.#live) this.#backToWork(); } else if (this.#live) this.#lend();
    }
    this.#redraw();
  }

  /** Shows what the chosen thing turns around, while it stands still. */
  #showTurning(before: EditorState): void {
    const { scene, selection } = this.#shown;
    const shown = (s: EditorState) => s.selection && s.mode === 'shape' && !s.running && !s.through && !s.shaping && !s.compare && !s.pressing && !s.trying && !s.acting;
    if (!selection || !shown(this.#shown)) return this.#turning.hide();
    if (scene.nodes !== before.scene.nodes || selection !== before.selection || !shown(before)) this.#turning.show(scene, selection);
  }

  #try(id: string): void {
    const trying = this.#trying = new TryOut(this.#shown.scene, this.#view, id, this.#camera.position);
    let last = performance.now();
    const next = (now: number) => {
      if (this.#trying !== trying) return;
      const more = trying.step(Math.min((now - last) / 1000, 0.05));
      last = now;
      this.#outline?.update();
      this.#redraw();
      if (more) requestAnimationFrame(next); else this.store.tryOut(null);
    };
    requestAnimationFrame(next);
  }
  #stopTrying(): void {
    this.#trying?.stop();
    this.#trying = null;
    if (!this.#live) this.#pose();
  }

  /** Shows what someone acts instead of the open animation, until it is called without: tracks, or a way to pose the model. */
  act(acted: Acted | null): void {
    this.#acted = acted;
    if (this.#live) return;
    this.#pose();
    this.#redraw();
  }
  #acted: Acted | null = null;

  /** Shows the scene as a camera in someone's hand sees it, until it is called with null. */
  film(pose: Pose | null): void {
    const changed = !pose !== !this.#filmed;
    if (changed && !pose && this.#filmed) { // The free view goes on from where the camera was.
      this.#camera.position.set(...this.#filmed.position);
      this.#orbit.target.set(...this.#filmed.target);
    }
    this.#filmed = pose;
    if (changed) { this.#orbit.enabled = !pose; if (!pose) this.#orbit.update(); this.#showSelection(); }
    this.#redraw();
  }
  #filmed: Pose | null = null;
  /** The camera in someone's hand. Used by the browser tests. */
  get inHand(): { position: readonly number[]; heading: number; roll: number } | null {
    const pose = this.#filmed;
    return pose && { position: pose.position, heading: Math.atan2(pose.position[0] - pose.target[0], pose.position[2] - pose.target[2]), roll: pose.roll ?? 0 };
  }
  /** What is on screen as a film that goes on, for as long as something changes. */
  picture(): MediaStream { return this.#view.canvas.captureStream(30); }
  /** Draws once more, though nothing has changed. */
  refresh(): void { this.#redraw(); }
  /** A model as it stands before anything moves it. All of its parts will go back to this. */
  atRest(node: string): Object3D {
    const model = this.#view.object(node);
    model.traverse((o) => { if (o !== model && o.name) this.#view.part(node, o.name); });
    this.#view.rest();
    return model;
  }
  /** What the picture is drawn in, for what is shown on top of it. */
  get around(): HTMLElement { return this.#view.canvas.parentElement!; }

  /** Where parts of a model are in the picture, in pixels from its top left. */
  partsOnScreen(node: string, names: readonly string[]): { name: string; x: number; y: number }[] {
    const box = this.#view.canvas.getBoundingClientRect();
    this.#view.object(node).updateWorldMatrix(true, true);
    return names.flatMap((name) => {
      const part = this.#view.part(node, name);
      if (!part) return [];
      const { x, y } = this.#onPage(part.getWorldPosition(new Vector3()));
      return { name, x: x - box.left, y: y - box.top };
    });
  }

  /** Shows the open animation at the playhead, or everything at rest. */
  #pose(): void {
    const acted = this.#acted, tracks = acted ? 'tracks' in acted ? acted.tracks : null : this.store.timeline?.tracks ?? null;
    const time = acted && 'tracks' in acted ? acted.time : this.store.clock.time;
    if (tracks !== this.#bound || tracks === null) {
      this.#bound = tracks;
      this.#tracks = [];
      for (const track of tracks ?? []) {
        // A replaced model may lack a part. The preview says so; the editor stays usable.
        if (track.part !== undefined && !this.#view.part(track.node, track.part)) continue;
        this.#tracks.push({ track, set: this.#view.bind(track) });
      }
    }
    this.#view.rest();
    for (const { id, kind } of this.#shown.scene.nodes) if (kind?.is === 'lamp') showLamp(this.#shown.scene, id, this.#view, kind.on);
    for (const { track, set } of this.#tracks) set(sampleTrack(track, time));
    if (acted && 'pose' in acted) acted.pose();
    this.#outline?.update();
  }

  #showSelection(): void {
    const { selection, part, panel, through } = this.#shown;
    const marker = panel && panel !== 'journey' ? this.#markers.get(panel.camera) : undefined;
    // Seen through one of the scene's cameras, the picture should be what a visitor sees.
    const { shaping, pressing, acting, filming } = this.#shown;
    const object = through || pressing || acting || filming || this.#playing ? null // The handles would be in front of the part to press.
      : shaping ? (shaping.chosen.length && this.#shape.active && !this.#shown.mending ? this.#shape.grip : null)
      : selection ? (part && this.#view.part(selection, part)) || this.#view.object(selection)
        : marker?.visible ? marker : null;
    if (object !== (this.#handles.object ?? null)) {
      this.#outline?.removeFromParent();
      this.#outline?.dispose();
      this.#outline = null;
      if (object) {
        this.#handles.attach(object);
        if (selection && !shaping && hasMesh(object)) {
          this.#outline = new BoxHelper(object, ACCENT);
          this.#view.three.add(this.#outline);
        }
      } else this.#handles.detach();
    }
    this.#outline?.update();
  }

  #syncMarkers(): void {
    const { cameras } = this.#shown.scene;
    for (const [id, marker] of this.#markers) {
      if (cameras.some((c) => c.id === id)) continue;
      if (this.#handles.object === marker) this.#handles.detach();
      marker.removeFromParent();
      freeMarker(marker);
      this.#markers.delete(id);
    }
    for (const { id } of cameras) {
      if (this.#markers.has(id)) continue;
      const marker = createMarker(id);
      this.#markers.set(id, marker);
      this.#helpers.add(marker);
    }
  }

  #syncLamps(): void {
    const lamps = this.#shown.scene.nodes.filter((n) => n.light?.type === 'lamp');
    for (const [id, bulb] of this.#lamps) {
      if (lamps.some((n) => n.id === id)) continue;
      bulb.removeFromParent();
      freeMarker(bulb);
      this.#lamps.delete(id);
    }
    for (const { id, light } of lamps) {
      let bulb = this.#lamps.get(id);
      if (!bulb) {
        bulb = createBulb(id);
        this.#lamps.set(id, bulb);
        this.#helpers.add(bulb);
      }
      (bulb.material as MeshBasicMaterial).color.set(light!.color);
    }
  }

  /** Stands every marker where its camera is. What a camera looks at may have moved, so this follows each drawing. */
  #placeMarkers(): void {
    for (const [id, bulb] of this.#lamps) this.#view.object(id).getWorldPosition(bulb.position);
    let changed = false;
    for (const [id, marker] of this.#markers) {
      const { position, target } = this.#view.poseOf(id);
      const held = this.#handles.dragging && this.#handles.object === marker;
      if (!held) marker.position.set(...position);
      marker.lookAt(...target);
      const visible = held || marker.position.distanceTo(this.#camera.position) > TOO_CLOSE;
      changed ||= visible !== marker.visible;
      marker.visible = visible;
    }
    if (changed) this.#showSelection();
  }

  #commitDrag(): void {
    const { selection: id, part, panel, tool } = this.#shown;
    const object = this.#handles.object;
    if (this.#shown.shaping) {
      if (this.#shape.changed) {
        const { scale } = this.store.shaped!, within = this.#shape.scale.map((v, i) => (scale[i] ? Number((v / scale[i]!).toPrecision(6)) : 1)) as [number, number, number];
        this.store.moveParts(`${LABELS[tool]} part of`, { ...this.#shape.movement, ...(within.some((v) => v !== 1) ? { within } : {}) });
      }
      return;
    }
    if (!id && object && panel && panel !== 'journey') {
      const position = rounded(object.position);
      const { position: before } = this.#view.poseOf(panel.camera);
      if (position.some((v, i) => Math.abs(v - before[i]!) >= 5e-4)) this.store.changeCamera(panel.camera, 'Move', { position });
      return;
    }
    if (!id || !object) return;
    const target = part ? { node: id, part } : { node: id };
    const before = this.store.valuesOf(target);
    const now = placement(object.position, object.rotation, object.scale);
    now.rotation = nearestRotation(['x', 'y', 'z'].map((a) => before[`rotation.${a}` as Property] as number), now.rotation)
      .map(round) as Placement['rotation'];
    // Only what this handle controls, and only the axes that moved, so nothing else gets recorded.
    const changed = Object.fromEntries(Object.entries(flatten(now)).filter(([property, value]) =>
      property.startsWith(GROUPS[tool]) && Math.abs((value as number) - (before[property as Property] as number)) >= 5e-4)) as Values;
    if (Object.keys(changed).length) this.store.setValues(target, changed, `${LABELS[tool]} ${part ?? this.store.nameOf(id)}`);
  }

  /** The line that a door or a fan turns around can be dragged. A handle that is in front of it comes first. */
  #listenForTurning(canvas: HTMLCanvasElement): void {
    const { signal } = this.#abort, at = (e: PointerEvent) => [e.clientX, e.clientY, this.#camera, canvas.getBoundingClientRect()] as const;
    let over = false;
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button || this.#handles.axis || !this.#turning.take(...at(e))) return;
      e.stopImmediatePropagation(); // Or the view would turn as well.
      canvas.setPointerCapture(e.pointerId);
      this.#redraw();
    }, { signal, capture: true });
    canvas.addEventListener('pointermove', (e) => {
      if (this.#turning.held) { this.#turning.aim(...at(e)); return this.#redraw(); }
      const now = !e.buttons && this.#turning.under(...at(e));
      if (now !== over) canvas.style.cursor = (over = now) ? 'grab' : '';
    }, { signal });
    const end = (keep: boolean) => {
      if (!this.#turning.held) return;
      const changed = this.#turning.drop();
      if (changed && keep) this.store.changeKind(changed.id, changed.change);
      this.#redraw();
    };
    canvas.addEventListener('pointerup', () => end(true), { signal });
    canvas.addEventListener('pointercancel', () => end(false), { signal });
  }

  #listenForTaps(canvas: HTMLCanvasElement): void {
    const { signal } = this.#abort;
    let down: { id: number; x: number; y: number; slop: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      // A press on a handle starts a drag, never a new selection. The parts of a shape are so close
      // to the handles that a press without any movement there does mean the part.
      const held = this.#handles.dragging;
      down = e.isPrimary && e.button === 0 && (!held || this.#shown.shaping)
        ? { id: e.pointerId, x: e.clientX, y: e.clientY, slop: held ? 1 : TAP_SLOP_PX } : null;
    }, { signal });
    canvas.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId || Math.hypot(e.clientX - down.x, e.clientY - down.y) > down.slop) return;
      down = null;
      if (this.#shown.through || this.#playing || this.#shown.filming) return;
      if (this.#compass.handleClick(e)) return this.#turn();
      const { shaping } = this.#shown;
      if (shaping) return this.store.choosePart(this.#partAt(e), shaping.several || e.shiftKey);
      const thing = this.#view.reach(e.clientX, e.clientY, this.#camera);
      if (this.#shown.pressing) return this.#pressPart(thing);
      const marker = this.#shown.timelineId ? null : this.#view.reach(e.clientX, e.clientY, this.#camera, [...this.#markers.values()]);
      const bulb = this.#view.reach(e.clientX, e.clientY, this.#camera, [...this.#lamps.values()]);
      if (bulb && bulb.distance < Math.min(thing?.distance ?? Infinity, marker?.distance ?? Infinity)) {
        this.#choose(bulb.chain.find((o) => o.userData.lamp)!.userData.lamp as string);
      } else if (marker && marker.distance < (thing?.distance ?? Infinity)) {
        this.store.openPanel({ camera: marker.chain.find((o) => o.userData.camera)!.userData.camera as string });
      } else this.#choose(this.#view.pick(e.clientX, e.clientY, this.#camera).find((id) => !isOfRoom(id)) ?? null);
    }, { signal });
  }

  /** Tells the store which place in a model was pressed, in the model's own terms. */
  #pressPart(hit: { chain: Object3D[]; point: Vector3 } | null): void {
    const { pressing, scene } = this.#shown, inside = withDescendants(scene, pressing!);
    const owner = hit?.chain.find((o) => inside.has(o.userData.veyraId as string));
    if (!hit || !owner) return this.store.notify(`Press a part of ${this.store.nameOf(pressing!)}.`);
    void this.store.pressPart(owner.worldToLocal(hit.point.clone()).toArray()).catch((e) => this.store.notify(messageOf(e), true));
  }

  /** On a detailed shape the parts are small, so the one that a press would choose lights up. */
  #listenForPointing(canvas: HTMLCanvasElement): void {
    const { signal } = this.#abort;
    let last: PointerEvent | null = null, waiting = false;
    const show = () => {
      waiting = false;
      if (this.#detail.active && !this.#handles.dragging && this.#detail.point(last && !last.buttons && !this.#shown.through ? this.#partAt(last) : null)) this.#redraw();
    };
    const soon = (e: PointerEvent | null) => { last = e; if (this.#detail.active && !waiting) { waiting = true; requestAnimationFrame(show); } };
    canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') soon(e); }, { signal });
    canvas.addEventListener('pointerleave', () => soon(null), { signal });
  }

  /** The first press on a thing means all of it. Another press means the part that was pressed. */
  #choose(id: string | null): void {
    const { scene, selection } = this.#shown;
    const thing = thingOf(scene, id);
    this.store.select(thing && thingOf(scene, selection)?.id !== thing.id ? thing.id : id);
  }

  /** The part of the shape being edited that a press means. */
  #partAt(e: Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerType'>): string | null {
    if (!this.#shape.active) return null; // Its parts are still on their way.
    return this.#shape.partAt(e.clientX, e.clientY, this.#camera, this.#view.canvas.getBoundingClientRect(), e.pointerType === 'touch');
  }

  /** Where a part of the shape being edited appears on the page. Used by the browser tests. */
  partPosition(part: string): { x: number; y: number } { return this.#onPage(this.#shape.placeOf(part)); }

  /** What a press at a place on the page would choose, what is lit up, and what an object looks like. Used by the browser tests. */
  partUnder(clientX: number, clientY: number): string | null { return this.#partAt({ clientX, clientY, pointerType: 'mouse' }); }
  get pointedAt(): string | null { return this.#detail.pointed; }
  objectOf(id: string): Object3D { return this.#view.object(id); }
  onPage(place: Vector3): { x: number; y: number } { return this.#onPage(place); }

  #onPage(place: Vector3): { x: number; y: number } {
    const p = place.project(this.#shown.through ? this.#view.camera : this.#camera);
    const box = this.#view.canvas.getBoundingClientRect();
    return { x: box.left + ((p.x + 1) / 2) * box.width, y: box.top + ((1 - p.y) / 2) * box.height };
  }

  /** Swings the view round to the axis that was pressed. */
  #turn(): void {
    this.#compass.center.copy(this.#orbit.target);
    let before = performance.now();
    const step = (now: number) => {
      if (this.#abort.signal.aborted) return;
      this.#compass.update(Math.max(now - before, 0) / 1000);
      before = now;
      this.#render();
      if (this.#compass.animating) requestAnimationFrame(step); else this.#orbit.update();
    };
    requestAnimationFrame(step);
  }

  #redraw = (): void => {
    if (!this.#frame && !this.#abort.signal.aborted) {
      this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.#render(); });
    }
  };

  #render(): void {
    const { through } = this.#shown;
    this.#helpers.visible = !through && !this.#playing && !this.#filmed;
    if (this.#playing) return this.#view.draw();
    if (this.#filmed) { this.#view.aim(this.#filmed); return this.#view.draw(); }
    if (this.#live) this.#outline?.update();
    if (through) {
      this.#view.aim(this.#view.poseOf(through === CAMERA ? null : through));
      this.#other?.view.aim(this.#view.poseOf(through === CAMERA ? null : through));
      this.#other?.view.draw();
      return this.#view.draw();
    }
    this.#placeMarkers();
    this.#turning.place(this.#camera);
    this.#view.frame(this.#camera, this.#fov);
    this.#grid.show(this.#orbit.target, this.#camera.position, new Color(this.#shown.scene.background));
    this.#view.draw(this.#camera, this.#orbit.target);
    if (this.#other) {
      const { view, camera } = this.#other;
      camera.position.copy(this.#camera.position);
      camera.quaternion.copy(this.#camera.quaternion);
      view.frame(camera, this.#fov);
      view.draw(camera, this.#orbit.target);
    }
    const { renderer } = this.#view;
    renderer.autoClear = false;
    this.#compass.render(renderer);
    renderer.autoClear = true;
  }
}

function placement(position: Vector3, rotation: Euler, scale: Vector3): Placement {
  return {
    position: rounded(position),
    rotation: [round(rotation.x * DEG), round(rotation.y * DEG), round(rotation.z * DEG)],
    scale: rounded(scale),
  };
}
/** A small camera with the edges of its picture in front of it. Looks along +Z, as lookAt() turns things. */
function createMarker(id: string): Object3D {
  const marker = new Group();
  marker.userData.camera = id;
  const [w, h, d] = [0.3, 0.2, 0.5];
  const corners = [[-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d]];
  const lines = corners.flatMap((corner, i) => [0, 0, 0, ...corner, ...corner, ...corners[(i + 1) % 4]!]);
  const edges = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(lines, 3));
  marker.add(
    new LineSegments(edges, new LineBasicMaterial({ color: ACCENT })),
    new Mesh(new BoxGeometry(0.16, 0.16, 0.26).translate(0, 0, -0.13), new MeshBasicMaterial({ color: ACCENT })),
    new Mesh(new SphereGeometry(0.4), new MeshBasicMaterial({ visible: false })), // Never drawn: something big enough to tap.
  );
  return marker;
}

/** A lit bulb, with something bigger around it to tap that is never drawn. */
function createBulb(id: string): Mesh {
  const bulb = new Mesh(new SphereGeometry(0.09, 16, 12), new MeshBasicMaterial({ toneMapped: false }));
  bulb.userData.lamp = id;
  bulb.add(new Mesh(new SphereGeometry(0.28), new MeshBasicMaterial({ visible: false })));
  return bulb;
}

function freeMarker(marker: Object3D): void {
  marker.traverse((o) => {
    if (!(o instanceof Mesh || o instanceof LineSegments)) return;
    o.geometry.dispose();
    (o.material as LineBasicMaterial).dispose();
  });
}

const rounded = (v: Vector3): [number, number, number] => [round(v.x), round(v.y), round(v.z)];

function hasMesh(root: Object3D): boolean {
  let found = false;
  root.traverse((o) => { found ||= o instanceof Mesh; });
  return found;
}
