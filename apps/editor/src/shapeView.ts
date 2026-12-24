import {
  BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh as Drawn, MeshBasicMaterial, Object3D, Points,
  PointsMaterial, Quaternion, Vector3, type PerspectiveCamera,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { edgeOf, edgesOf, endsOf, normalOf, type Mesh } from '@veyra/core';
import { geometryOf } from '@veyra/player/geometry';
import { middleIn, moveParts, partsIn, type Movement3, type Shaping, type Vec3 } from './shaping.ts';

const CHOSEN = 0xff7a00, EDGES = 0x15172b;
/** How far from an edge or a corner a press still means it, in pixels. A finger needs more. */
const REACH = { mouse: 14, touch: 28 };

/** Draws the parts of a shape that is being edited, finds the one under the pointer, and holds the point its handles move. */
export class ShapeView {
  /** What the handles are attached to. Stands in the middle of the chosen parts, turned as the object is. */
  readonly grip = new Object3D();
  /** Follows the object's place and turn, but not its size: everything in it is measured as people see it. */
  readonly #holder = new Group();
  readonly #overlay = new Group();
  #mesh: Mesh | null = null;
  #shaping: Shaping | null = null;
  #object: Object3D | null = null;
  #scale: Vec3 = [1, 1, 1];
  #start = { at: new Vector3(), turn: new Quaternion() };

  constructor(readonly parent: Object3D) {
    this.#holder.add(this.grip);
    parent.add(this.#holder);
  }

  get active(): boolean { return this.#mesh !== null; }

  show(object: Object3D, mesh: Mesh, shaping: Shaping): void {
    this.#object = object;
    this.#mesh = mesh;
    this.#shaping = shaping;
    object.updateWorldMatrix(true, false);
    const scale = new Vector3();
    object.matrixWorld.decompose(this.#holder.position, this.#holder.quaternion, scale);
    this.#scale = scale.toArray();
    const drawn = object as Drawn;
    if (!drawn.geometry.userData.faceOf) { drawn.geometry.dispose(); drawn.geometry = geometryOf(mesh); } // A plain shape does not know its faces.
    this.#holder.updateMatrixWorld();
    this.#draw(mesh);
    this.grip.position.set(...middleIn(mesh, this.#scale, shaping));
    this.grip.quaternion.identity();
    // A slanted face gets a handle that pulls it straight out. On the others an arrow does that already.
    if (shaping.mode === 'face' && shaping.chosen.length === 1) {
      const out = new Vector3(...normalOf(mesh, Number(shaping.chosen[0]))).divide(scale).normalize();
      if (Math.max(...out.toArray().map(Math.abs)) < 0.999) this.grip.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), out);
    }
    this.grip.scale.set(1, 1, 1);
    this.grip.updateMatrix();
    this.#start = { at: this.grip.position.clone(), turn: this.grip.quaternion.clone() };
  }

  hide(): void {
    if (!this.active) return;
    this.#clear();
    this.#mesh = this.#object = this.#shaping = null;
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
  /** The shape as the grip has moved it so far. */
  get dragged(): Mesh { return moveParts(this.#mesh!, this.#scale, this.#shaping!, this.movement); }

  /** Shows a drag while it lasts, without keeping it. */
  preview(): void {
    const mesh = this.dragged;
    const drawn = this.#object as Drawn;
    drawn.geometry.dispose();
    drawn.geometry = geometryOf(mesh);
    this.#draw(mesh);
  }

  /** The edge or corner nearest to a point on the page, on the side of the shape that faces the camera. */
  near(x: number, y: number, camera: PerspectiveCamera, box: DOMRect, touch: boolean): string | null {
    const mesh = this.#mesh!, { mode } = this.#shaping!;
    const world = mesh.corners.map((c) => new Vector3(...c).applyMatrix4(this.#object!.matrixWorld));
    const seen = new Set<number>();
    const seenEdges = new Set<string>();
    for (const ring of mesh.faces) {
      const [a, b, c] = [world[ring[0]!]!, world[ring[1]!]!, world[ring[2]!]!];
      const out = b.clone().sub(a).cross(c.clone().sub(a));
      if (out.dot(camera.position.clone().sub(a)) <= 0) continue;
      ring.forEach((corner, i) => {
        const next = ring[(i + 1) % ring.length]!;
        seen.add(corner);
        seenEdges.add(corner < next ? `${corner}-${next}` : `${next}-${corner}`);
      });
    }
    const flat = world.map((p) => {
      const q = p.clone().project(camera);
      return { x: box.left + ((q.x + 1) / 2) * box.width, y: box.top + ((1 - q.y) / 2) * box.height, z: q.z };
    });
    let best: { part: string; far: number; z: number } | null = null;
    const offer = (part: string, far: number, z: number) => {
      if (far > (touch ? REACH.touch : REACH.mouse) || z > 1) return;
      // Among parts equally near the pointer, the one closer to the camera is meant.
      if (!best || far < best.far - 2 || (far < best.far + 2 && z < best.z)) best = { part, far, z };
    };
    if (mode === 'corner') for (const c of seen) offer(String(c), Math.hypot(flat[c]!.x - x, flat[c]!.y - y), flat[c]!.z);
    else for (const e of seenEdges) {
      const [a, b] = endsOf(e).map((c) => flat[c]!) as [typeof flat[number], typeof flat[number]];
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const t = Math.min(Math.max(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0), 1);
      offer(e, Math.hypot(a.x + t * dx - x, a.y + t * dy - y), a.z + t * (b.z - a.z));
    }
    return (best as { part: string } | null)?.part ?? null;
  }

  /** The middle of a part in the world. Used by the browser tests. */
  placeOf(part: string): Vector3 {
    return this.#holder.localToWorld(new Vector3(...middleIn(this.#mesh!, this.#scale, { ...this.#shaping!, chosen: [part] })));
  }

  dispose(): void { this.#clear(); this.#holder.removeFromParent(); }

  #draw(mesh: Mesh): void {
    this.#clear();
    const { mode, chosen } = this.#shaping!;
    const at = (c: number) => mesh.corners[c]!.map((v, i) => v * this.#scale[i]!);
    const lines = (edges: string[]) => edges.flatMap((e) => endsOf(e).flatMap(at));
    const points = (list: number[], color: number, size: number) => new Points(
      new BufferGeometry().setAttribute('position', new Float32BufferAttribute(list.flatMap(at), 3)),
      new PointsMaterial({ color, size, sizeAttenuation: false }));
    this.#overlay.add(new LineSegments(
      new BufferGeometry().setAttribute('position', new Float32BufferAttribute(lines(edgesOf(mesh)), 3)), new LineBasicMaterial({ color: EDGES })));
    if (mode === 'corner') this.#overlay.add(points(partsIn(mesh, 'corner').map(Number), EDGES, 7 * devicePixelRatio));
    if (chosen.length && mode === 'corner') this.#overlay.add(points(chosen.map(Number), CHOSEN, 12 * devicePixelRatio));
    if (chosen.length && mode !== 'corner') {
      const around = mode === 'edge' ? [...chosen] : [...new Set(chosen.flatMap((f) => {
        const ring = mesh.faces[Number(f)]!;
        return ring.map((c, i) => edgeOf(c, ring[(i + 1) % ring.length]!));
      }))];
      this.#overlay.add(new LineSegments2(new LineSegmentsGeometry().setPositions(lines(around)), new LineMaterial({ color: CHOSEN, linewidth: mode === 'edge' ? 5 : 3 })));
    }
    // A face with a colour of its own only gets the outline, so the colour can be judged while it is being picked.
    const plain = mode === 'face' ? chosen.filter((f) => !mesh.paint?.[Number(f)]) : [];
    if (plain.length) {
      const faces = plain.map((f) => mesh.faces[Number(f)]!);
      const cover = new Drawn(geometryOf({ corners: mesh.corners.map((_, c) => at(c) as Vec3), faces }),
        new MeshBasicMaterial({ color: CHOSEN, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      this.#overlay.add(cover);
    }
    this.#holder.add(this.#overlay);
  }

  #clear(): void {
    for (const child of [...this.#overlay.children] as Drawn[]) {
      child.removeFromParent();
      child.geometry.dispose();
      (child.material as MeshBasicMaterial).dispose();
    }
  }
}
