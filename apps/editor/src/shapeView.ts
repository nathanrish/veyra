import {
  BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh as Drawn, MeshBasicMaterial, Object3D, Points,
  PointsMaterial, Quaternion, Raycaster, Vector2, Vector3, type PerspectiveCamera,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { edgeOf, edgesOf, endsOf, normalOf, type Mesh } from '@veyra/core';
import { geometryOf } from '@veyra/player/geometry';
import { middleIn, moveParts, partsIn, type Movement3, type Shaping, type Vec3 } from './shaping.ts';

export const CHOSEN = 0xff7a00, EDGES = 0x15172b;
/** How far from an edge or a corner a press still means it, in pixels. A finger needs more. */
const REACH = { mouse: 14, touch: 28 };

/** Draws the parts of a shape that is being edited, finds the one under the pointer, and holds the point its handles move. */
export abstract class PartsView {
  /** What the handles are attached to. Stands in the middle of the chosen parts, turned as the object is. */
  readonly grip = new Object3D();
  /** Follows the object's place and turn, but not its size: everything in it is measured as people see it. */
  protected readonly holder = new Group();
  protected readonly overlay = new Group();
  protected shaping: Shaping | null = null;
  protected object: Object3D | null = null;
  #scale: Vec3 = [1, 1, 1];
  #start = { at: new Vector3(), turn: new Quaternion() };

  constructor(readonly parent: Object3D) {
    this.holder.add(this.grip, this.overlay);
    parent.add(this.holder);
  }

  get active(): boolean { return this.object !== null; }

  protected follow(object: Object3D, shaping: Shaping): void {
    this.object = object;
    this.shaping = shaping;
    object.updateWorldMatrix(true, false);
    const scale = new Vector3();
    object.matrixWorld.decompose(this.holder.position, this.holder.quaternion, scale);
    this.#scale = scale.toArray();
    this.holder.updateMatrixWorld();
  }
  /** Puts the grip in the middle of the chosen parts. A single face says which way it looks. */
  protected hold(middle: Vec3, out: Vec3 | null): void {
    this.grip.position.set(...middle);
    this.grip.quaternion.identity();
    // A slanted face gets a handle that pulls it straight out. On the others an arrow does that already.
    if (out) {
      const way = new Vector3(...out).divide(new Vector3(...this.#scale)).normalize();
      if (Math.max(...way.toArray().map(Math.abs)) < 0.999) this.grip.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), way);
    }
    this.grip.scale.set(1, 1, 1);
    this.grip.updateMatrix();
    this.#start = { at: this.grip.position.clone(), turn: this.grip.quaternion.clone() };
  }

  hide(): void {
    if (!this.active) return;
    this.clear();
    this.object = this.shaping = null;
  }

  /** What the grip has done so far. */
  get movement(): Movement3 {
    const { at, turn } = this.#start, { position, quaternion, scale } = this.grip;
    const exact = (v: number) => Math.round(v * 1e5) / 1e5 || 0;
    const by = position.clone().sub(at).toArray().map(exact) as Vec3;
    const turned = quaternion.clone().multiply(turn.clone().invert()).normalize();
    if (turned.w < 0) turned.set(-turned.x, -turned.y, -turned.z, -turned.w);
    const degrees = exact((2 * Math.acos(Math.min(turned.w, 1)) * 180) / Math.PI);
    const size = scale.toArray().map(exact) as Vec3;
    const slanted = Math.abs(turn.w) < 1 - 1e-9;
    return {
      ...(by.some(Boolean) ? { by } : {}),
      ...(degrees ? { turn: { around: new Vector3(turned.x, turned.y, turned.z).normalize().toArray().map(exact) as Vec3, degrees } } : {}),
      ...(size.some((v) => v !== 1) ? { size: { by: size, ...(slanted ? { along: turn.toArray().map(exact) as [number, number, number, number] } : {}) } } : {}),
    };
  }
  /** The size people see, which also counts the size of the things around the object. */
  get scale(): Vec3 { return this.#scale; }
  /** Whether the grip has moved anything far enough to count. */
  abstract get changed(): boolean;
  /** Shows a drag while it lasts, without keeping it. */
  abstract preview(): void;
  /** The part that a press on the page means, or null. */
  abstract partAt(x: number, y: number, camera: PerspectiveCamera, box: DOMRect, touch: boolean): string | null;
  /** The middle of a part, in the size people see. */
  protected abstract middleOf(part: string): Vec3;
  /** The middle of a part in the world. Used by the browser tests. */
  placeOf(part: string): Vector3 { return this.holder.localToWorld(new Vector3(...this.middleOf(part))); }

  dispose(): void { this.clear(); this.holder.removeFromParent(); }

  protected clear(): void { emptied(this.overlay); }
}

export function emptied(group: Group): void {
  for (const child of [...group.children] as Drawn[]) {
    child.removeFromParent();
    child.geometry.dispose();
    (child.material as MeshBasicMaterial).dispose();
  }
}

export interface Flat { x: number; y: number; z: number }
/** Where a place in the world is on the page. */
export function onPage(p: Vector3, camera: PerspectiveCamera, box: DOMRect): Flat {
  const q = p.project(camera);
  return { x: box.left + ((q.x + 1) / 2) * box.width, y: box.top + ((1 - q.y) / 2) * box.height, z: q.z };
}
/** Finds the edge or corner that a press means among those offered, by how far they are from it on the page. */
export class Nearest {
  #best: { part: string; far: number; z: number } | null = null;
  #reach: number;
  constructor(private x: number, private y: number, touch: boolean) { this.#reach = touch ? REACH.touch : REACH.mouse; }
  get part(): string | null { return this.#best?.part ?? null; }
  corner(part: string, at: Flat): void { this.#offer(part, Math.hypot(at.x - this.x, at.y - this.y), at.z); }
  edge(part: string, a: Flat, b: Flat): void {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = Math.min(Math.max(((this.x - a.x) * dx + (this.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0), 1);
    this.#offer(part, Math.hypot(a.x + t * dx - this.x, a.y + t * dy - this.y), a.z + t * (b.z - a.z));
  }
  #offer(part: string, far: number, z: number): void {
    if (far > this.#reach || z > 1) return;
    // Among parts equally near the pointer, the one closer to the camera is meant.
    const best = this.#best;
    if (!best || far < best.far - 2 || (far < best.far + 2 && z < best.z)) this.#best = { part, far, z };
  }
}

/** The parts of one of Veyra's own shapes. */
export class ShapeView extends PartsView {
  #mesh: Mesh | null = null;

  show(object: Object3D, mesh: Mesh, shaping: Shaping): void {
    this.follow(object, shaping);
    this.#mesh = mesh;
    const drawn = object as Drawn;
    if (!drawn.geometry.userData.faceOf) { drawn.geometry.dispose(); drawn.geometry = geometryOf(mesh); } // A plain shape does not know its faces.
    this.#draw(mesh);
    this.hold(middleIn(mesh, this.scale, shaping), shaping.mode === 'face' && shaping.chosen.length === 1 ? normalOf(mesh, Number(shaping.chosen[0])) : null);
  }

  /** The shape as the grip has moved it so far. */
  get #dragged(): Mesh { return moveParts(this.#mesh!, this.scale, this.shaping!, this.movement); }
  get changed(): boolean { const { corners } = this.#mesh!; return this.#dragged.corners.some((c, i) => c.some((v, j) => Math.abs(v - corners[i]![j]!) >= 5e-5)); }

  preview(): void {
    const mesh = this.#dragged;
    const drawn = this.object as Drawn;
    drawn.geometry.dispose();
    drawn.geometry = geometryOf(mesh);
    this.#draw(mesh);
  }

  partAt(x: number, y: number, camera: PerspectiveCamera, box: DOMRect, touch: boolean): string | null {
    if (this.shaping!.mode === 'face') {
      const at = new Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2), drawn = this.object as Drawn;
      this.#ray.setFromCamera(at, camera);
      const hit = this.#ray.intersectObject(drawn, false)[0];
      return hit ? String((drawn.geometry.userData.faceOf as number[])[hit.faceIndex!]) : null;
    }
    // Only edges and corners on the side of the shape that faces the camera.
    const mesh = this.#mesh!, world = mesh.corners.map((c) => new Vector3(...c).applyMatrix4(this.object!.matrixWorld));
    const seen = new Set<number>();
    const seenEdges = new Set<string>();
    for (const ring of mesh.faces) {
      const [a, b, c] = [world[ring[0]!]!, world[ring[1]!]!, world[ring[2]!]!];
      const out = b.clone().sub(a).cross(c.clone().sub(a));
      if (out.dot(camera.position.clone().sub(a)) <= 0) continue;
      ring.forEach((corner, i) => { seen.add(corner); seenEdges.add(edgeOf(corner, ring[(i + 1) % ring.length]!)); });
    }
    const flat = world.map((p) => onPage(p.clone(), camera, box)), nearest = new Nearest(x, y, touch);
    if (this.shaping!.mode === 'corner') for (const c of seen) nearest.corner(String(c), flat[c]!);
    else for (const e of seenEdges) { const [a, b] = endsOf(e); nearest.edge(e, flat[a]!, flat[b]!); }
    return nearest.part;
  }
  #ray = new Raycaster();

  protected middleOf(part: string): Vec3 { return middleIn(this.#mesh!, this.scale, { ...this.shaping!, chosen: [part] }); }

  #draw(mesh: Mesh): void {
    this.clear();
    const { mode, chosen } = this.shaping!;
    const at = (c: number) => mesh.corners[c]!.map((v, i) => v * this.scale[i]!);
    const lines = (edges: string[]) => edges.flatMap((e) => endsOf(e).flatMap(at));
    const points = (list: number[], color: number, size: number) => new Points(
      new BufferGeometry().setAttribute('position', new Float32BufferAttribute(list.flatMap(at), 3)),
      new PointsMaterial({ color, size, sizeAttenuation: false }));
    this.overlay.add(new LineSegments(
      new BufferGeometry().setAttribute('position', new Float32BufferAttribute(lines(edgesOf(mesh)), 3)), new LineBasicMaterial({ color: EDGES })));
    if (mode === 'corner') this.overlay.add(points(partsIn(mesh, 'corner').map(Number), EDGES, 7 * devicePixelRatio));
    if (chosen.length && mode === 'corner') this.overlay.add(points(chosen.map(Number), CHOSEN, 12 * devicePixelRatio));
    if (chosen.length && mode !== 'corner') {
      const around = mode === 'edge' ? [...chosen] : [...new Set(chosen.flatMap((f) => {
        const ring = mesh.faces[Number(f)]!;
        return ring.map((c, i) => edgeOf(c, ring[(i + 1) % ring.length]!));
      }))];
      this.overlay.add(new LineSegments2(new LineSegmentsGeometry().setPositions(lines(around)), new LineMaterial({ color: CHOSEN, linewidth: mode === 'edge' ? 5 : 3 })));
    }
    // A face with a colour of its own only gets the outline, so the colour can be judged while it is being picked.
    const plain = mode === 'face' ? chosen.filter((f) => !mesh.paint?.[Number(f)]) : [];
    if (plain.length) {
      const faces = plain.map((f) => mesh.faces[Number(f)]!);
      const cover = new Drawn(geometryOf({ corners: mesh.corners.map((_, c) => at(c) as Vec3), faces }),
        new MeshBasicMaterial({ color: CHOSEN, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      this.overlay.add(cover);
    }
  }
}
