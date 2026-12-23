import { Box3, BoxHelper, GridHelper, Matrix4, Mesh, PerspectiveCamera, Quaternion, Euler, Vector3, type Object3D } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { SceneView } from '@veyra/player/view';
import type { SceneNode } from '@veyra/core';
import { round, type EditorState, type EditorStore, type Tool } from './store.ts';

const DEG = 180 / Math.PI;
const TAP_SLOP_PX = 6;
type Placement = Pick<SceneNode, 'position' | 'rotation' | 'scale'>;
const LABELS: Record<Tool, string> = { translate: 'Move', rotate: 'Turn', scale: 'Resize' };

/** The 3D editing view: the shared scene drawing, plus a free camera, handles and a selection box. */
export class Viewport {
  #view: SceneView;
  #camera = new PerspectiveCamera(40, 1, 0.05, 500);
  #orbit: OrbitControls;
  #handles: TransformControls;
  #outline: BoxHelper | null = null;
  #selected: string | null = null;
  #shown: EditorState;
  #frame = 0;
  #abort = new AbortController();
  #unsubscribe: () => void;

  constructor(container: HTMLElement, private store: EditorStore) {
    const state = store.state;
    this.#shown = state;
    this.#view = new SceneView(container, state.scene, store.models, () => this.#render());
    const { canvas, three } = this.#view;
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-label', '3D view');

    const grid = new GridHelper(20, 20, 0x15172b, 0x15172b);
    grid.material.transparent = true;
    grid.material.opacity = 0.13;
    grid.position.y = 0.002; // Just above a floor at zero, so the two do not flicker.
    three.add(grid);

    this.#camera.position.copy(this.#view.camera.position);
    this.#orbit = new OrbitControls(this.#camera, canvas);
    this.#orbit.target.copy(this.#view.target);
    this.#orbit.maxDistance = 200;
    this.#orbit.addEventListener('change', this.#redraw);

    this.#handles = new TransformControls(this.#camera, canvas);
    three.add(this.#handles.getHelper());
    this.#handles.addEventListener('change', this.#redraw);
    this.#handles.addEventListener('objectChange', () => this.#outline?.update());
    this.#handles.addEventListener('dragging-changed', (e) => {
      this.#orbit.enabled = !e.value;
      if (!e.value) this.#commitDrag();
    });

    this.#listenForTaps(canvas);
    this.#unsubscribe = store.subscribe(() => this.#sync(store.state));
    this.#sync(state);
    this.#orbit.update();
    this.#redraw();
  }

  /** The free camera as scene camera values. */
  currentCamera(): { position: [number, number, number]; target: [number, number, number] } {
    return { position: rounded(this.#camera.position), target: rounded(this.#orbit.target) };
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
    const shorterFov = this.#shown.scene.camera.fov / DEG;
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

  /** Where a node appears on the page. Used by the browser tests. */
  pagePosition(id: string): { x: number; y: number } {
    const p = this.#view.object(id).getWorldPosition(new Vector3()).project(this.#camera);
    const box = this.#view.canvas.getBoundingClientRect();
    return { x: box.left + ((p.x + 1) / 2) * box.width, y: box.top + ((1 - p.y) / 2) * box.height };
  }

  dispose(): void {
    this.#unsubscribe();
    this.#abort.abort();
    cancelAnimationFrame(this.#frame);
    this.#handles.dispose();
    this.#orbit.dispose();
    this.#outline?.dispose();
    this.#view.dispose();
  }

  #sync(state: EditorState): void {
    const before = this.#shown;
    this.#shown = state;
    if (state.scene !== before.scene) this.#view.update(state.scene, this.store.models);
    this.#handles.setMode(state.tool);
    this.#showSelection(state.selection);
    this.#redraw();
  }

  #showSelection(id: string | null): void {
    const object = id ? this.#view.object(id) : null;
    if (id !== this.#selected || object !== (this.#handles.object ?? null)) {
      this.#selected = id;
      this.#outline?.removeFromParent();
      this.#outline?.dispose();
      this.#outline = null;
      if (object) {
        this.#handles.attach(object);
        if (hasMesh(object)) {
          this.#outline = new BoxHelper(object, 0x2447e8);
          this.#view.three.add(this.#outline);
        }
      } else this.#handles.detach();
    }
    this.#outline?.update();
  }

  #commitDrag(): void {
    const id = this.#selected;
    const object = this.#handles.object;
    if (!id || !object) return;
    const node = this.#shown.scene.nodes.find((n) => n.id === id)!;
    const now = placement(object.position, object.rotation, object.scale);
    const same = (['position', 'rotation', 'scale'] as const).every((k) => now[k].every((v, i) => Math.abs(v - node[k][i]!) < 5e-4));
    if (!same) this.store.change(id, `${LABELS[this.#shown.tool]} ${this.store.nameOf(id)}`, now);
  }

  #listenForTaps(canvas: HTMLCanvasElement): void {
    const { signal } = this.#abort;
    let down: { id: number; x: number; y: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      // A press on a handle starts a drag, never a new selection.
      down = e.isPrimary && e.button === 0 && !this.#handles.dragging ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    }, { signal });
    canvas.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId || Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX) return;
      down = null;
      this.store.select(this.#view.pick(e.clientX, e.clientY, this.#camera)[0] ?? null);
    }, { signal });
  }

  #redraw = (): void => {
    if (!this.#frame && !this.#abort.signal.aborted) {
      this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.#render(); });
    }
  };

  #render(): void {
    this.#view.frame(this.#camera, this.#shown.scene.camera.fov);
    this.#view.draw(this.#camera);
  }
}

function placement(position: Vector3, rotation: Euler, scale: Vector3): Placement {
  return {
    position: rounded(position),
    rotation: [round(rotation.x * DEG), round(rotation.y * DEG), round(rotation.z * DEG)],
    scale: rounded(scale),
  };
}
const rounded = (v: Vector3): [number, number, number] => [round(v.x), round(v.y), round(v.z)];

function hasMesh(root: Object3D): boolean {
  let found = false;
  root.traverse((o) => { found ||= o instanceof Mesh; });
  return found;
}
