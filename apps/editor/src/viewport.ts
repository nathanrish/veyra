import {
  Box3, BoxGeometry, BoxHelper, BufferGeometry, Euler, Float32BufferAttribute, Color, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh,
  MeshBasicMaterial, PerspectiveCamera, Quaternion, SphereGeometry, Vector3, type Object3D,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ViewHelper } from 'three/addons/helpers/ViewHelper.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { SceneView, type Setter } from '@veyra/player/view';
import { CAMERA, flatten, nearestRotation, sampleTrack, type Property, type SceneNode, type Shot, type Track, type Values } from '@veyra/core';
import { createGrid } from './grid.ts';
import { ShapeView } from './shapeView.ts';
import { meshOf } from './shaping.ts';
import { round, type EditorState, type EditorStore, type Tool } from './store.ts';

const DEG = 180 / Math.PI;
const TAP_SLOP_PX = 6;
type Placement = Pick<SceneNode, 'position' | 'rotation' | 'scale'>;
const LABELS: Record<Tool, string> = { translate: 'Move', rotate: 'Turn', scale: 'Resize' };
const GROUPS: Record<Tool, string> = { translate: 'position', rotate: 'rotation', scale: 'scale' };

/** The same as what is chosen in the panels. */
const ACCENT = 0x7aa2ff;

/** Closer than this to the free camera, a camera in the scene would only fill the picture with its own lines. */
const TOO_CLOSE = 0.8;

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
  #shape: ShapeView;
  /** Shows where the scene's cameras stand. */
  #markers = new Map<string, Object3D>();
  /** Shows where the scene's lamps hang, because light itself cannot be seen or pressed. */
  #lamps = new Map<string, Mesh>();
  #tracks: { track: Track; set: Setter }[] = [];
  /** The version of the animation that #tracks belongs to. */
  #bound: readonly Track[] | null = null;
  #shown: EditorState;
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
    this.#shape = new ShapeView(three);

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
      if (e.value) store.clock.pause(); else this.#commitDrag();
    });

    this.#listenForTaps(canvas);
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

  /** Where a new object should land: the middle of the view, or beside whatever already stands there. */
  dropPoint(): [number, number, number] {
    const [tx, , tz] = rounded(this.#orbit.target);
    let x = Math.round(tx * 2) / 2;
    const z = Math.round(tz * 2) / 2;
    const taken = this.#shown.scene.nodes
      .filter((n) => !n.light && n.shape?.type !== 'plane')
      .map((n) => this.#view.object(n.id).getWorldPosition(new Vector3()));
    while (taken.some((p) => Math.abs(p.x - x) < 1 && Math.abs(p.z - z) < 1)) x += 1.5;
    return [x, 0, z];
  }

  focus(id: string): void {
    const box = new Box3().setFromObject(this.#view.object(id));
    const center = box.isEmpty() ? this.#view.object(id).getWorldPosition(new Vector3()) : box.getCenter(new Vector3());
    const radius = box.isEmpty() ? 1 : Math.min(box.getSize(new Vector3()).length() / 2, 15);
    const away = this.#camera.position.clone().sub(this.#orbit.target).normalize();
    const shorterFov = this.#fov / DEG;
    this.#orbit.target.copy(center);
    this.#camera.position.copy(center).addScaledVector(away, Math.max(radius, 0.2) * 1.2 / Math.sin(shorterFov / 2));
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

  dispose(): void {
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
    this.#shape.dispose();
    this.#view.dispose();
  }

  #sync(state: EditorState): void {
    const before = this.#shown;
    this.#shown = state;
    if (state.scene !== before.scene) this.#view.update(state.scene, this.store.models);
    if (state.scene !== before.scene) this.#bound = null; // Objects may have been rebuilt.
    if (state.scene !== before.scene || state.timelineId !== before.timelineId) this.#pose();
    if (state.scene.cameras !== before.scene.cameras) this.#syncMarkers();
    if (state.scene.nodes !== before.scene.nodes) this.#syncLamps();
    // Stepping out of a camera leaves the free view where it stood, ready to be adjusted from there.
    if (before.through && before.through !== CAMERA && !state.through) {
      this.#camera.position.copy(this.#view.camera.position);
      this.#orbit.target.copy(this.#view.target);
      this.#orbit.update();
    }
    const shaped = this.store.shaped;
    if (state.scene !== before.scene || state.shaping !== before.shaping || state.selection !== before.selection) {
      if (shaped) this.#shape.show(this.#view.object(shaped.id), meshOf(shaped), state.shaping!); else this.#shape.hide();
    }
    this.#handles.setSpace(shaped ? 'local' : 'world');
    this.#handles.setMode(state.selection ? state.tool : 'translate');
    if (!this.#handles.dragging) this.#orbit.enabled = !state.through;
    this.#placeMarkers();
    this.#showSelection();
    this.#redraw();
  }

  /** Shows the open animation at the playhead, or everything at rest. */
  #pose(): void {
    const tracks = this.store.timeline?.tracks ?? null;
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
    for (const { track, set } of this.#tracks) set(sampleTrack(track, this.store.clock.time));
    this.#outline?.update();
  }

  #showSelection(): void {
    const { selection, part, panel, through } = this.#shown;
    const marker = panel && panel !== 'journey' ? this.#markers.get(panel.camera) : undefined;
    // Seen through one of the scene's cameras, the picture should be what a visitor sees.
    const { shaping } = this.#shown;
    const object = through ? null
      : shaping ? (shaping.chosen.length ? this.#shape.grip : null)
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
      const mesh = this.#shape.dragged, before = meshOf(this.store.shaped!);
      if (mesh.corners.some((c, i) => c.some((v, j) => Math.abs(v - before.corners[i]![j]!) >= 5e-5))) this.store.setMesh(`${LABELS[tool]} part of`, mesh);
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
      if (this.#shown.through) return;
      if (this.#compass.handleClick(e)) return this.#turn();
      const { shaping } = this.#shown;
      if (shaping) return this.store.choosePart(this.#partAt(e), shaping.several || e.shiftKey);
      const thing = this.#view.reach(e.clientX, e.clientY, this.#camera);
      const marker = this.#shown.timelineId ? null : this.#view.reach(e.clientX, e.clientY, this.#camera, [...this.#markers.values()]);
      const bulb = this.#view.reach(e.clientX, e.clientY, this.#camera, [...this.#lamps.values()]);
      if (bulb && bulb.distance < Math.min(thing?.distance ?? Infinity, marker?.distance ?? Infinity)) {
        this.store.select(bulb.chain.find((o) => o.userData.lamp)!.userData.lamp as string);
      } else if (marker && marker.distance < (thing?.distance ?? Infinity)) {
        this.store.openPanel({ camera: marker.chain.find((o) => o.userData.camera)!.userData.camera as string });
      } else this.store.select(this.#view.pick(e.clientX, e.clientY, this.#camera)[0] ?? null);
    }, { signal });
  }

  /** The part of the shape being edited that a press means. */
  #partAt(e: PointerEvent): string | null {
    const shaped = this.store.shaped!;
    if (this.#shown.shaping!.mode !== 'face') {
      return this.#shape.near(e.clientX, e.clientY, this.#camera, this.#view.canvas.getBoundingClientRect(), e.pointerType === 'touch');
    }
    const object = this.#view.object(shaped.id) as Mesh;
    const hit = this.#view.reach(e.clientX, e.clientY, this.#camera, [object]);
    return hit?.chain[0] === object ? String((object.geometry.userData.faceOf as number[])[hit.triangle]) : null;
  }

  /** Where a part of the shape being edited appears on the page. Used by the browser tests. */
  partPosition(part: string): { x: number; y: number } { return this.#onPage(this.#shape.placeOf(part)); }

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
    this.#helpers.visible = !through;
    if (through) {
      this.#view.aim(this.#view.poseOf(through === CAMERA ? null : through));
      return this.#view.draw();
    }
    this.#placeMarkers();
    this.#view.frame(this.#camera, this.#fov);
    this.#grid.show(this.#orbit.target, this.#camera.position, new Color(this.#shown.scene.background));
    this.#view.draw(this.#camera, this.#orbit.target);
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
