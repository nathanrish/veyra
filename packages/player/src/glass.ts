import type RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, RigidBody, World } from '@dimforge/rapier3d-compat';
import { BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, Quaternion, Vector3, type Material, type Object3D } from 'three';
import type { SceneNode } from '@veyra/core';
import { AS_SHARDS, cornersOf, meshesOf, skinAround } from './space.ts';
import type { KindOf, Objects } from './working.ts';

type Point = [number, number];

const PIECES = 26;
const THINNEST = 0.004;

interface Shard { object: Mesh; body: RigidBody; corners: Float32Array; before: Standing; now: Standing }
interface Standing { position: Vector3; rotation: Quaternion }

/** A pane that stays whole until something hits it hard enough. */
export class Glass {
  readonly id: string;
  broken = false;
  #object: Object3D;
  #shards: Shard[] = [];
  /** Across, up and through the pane, from its middle, in the world. */
  #flat: Matrix4;
  #outline: Point[];
  #thick: number;
  #material: Material;

  constructor(private rapier: typeof RAPIER, private world: World, node: SceneNode, readonly kind: KindOf<'glass'>, pane: SceneNode, readonly collider: Collider, stage: Objects, before?: Glass) {
    this.id = node.id;
    const object = this.#object = stage.object(pane.id);
    const meshes = meshesOf(object, new Set());
    this.#material = [meshes[0]!.material].flat()[0]!;
    const turned = object.getWorldQuaternion(new Quaternion()), at = object.getWorldPosition(new Vector3());
    const own = new Matrix4().compose(at, turned, new Vector3(1, 1, 1));
    const inside = own.clone().invert();
    const points = meshes.flatMap((m) => { const all = cornersOf(m, inside); return Array.from({ length: all.length / 3 }, (_, i) => new Vector3().fromArray(all, i * 3)); });
    const min = new Vector3(Infinity, Infinity, Infinity), max = min.clone().negate();
    for (const p of points) { min.min(p); max.max(p); }
    const size = max.clone().sub(min).toArray(), middle = max.add(min).divideScalar(2);
    const through = size.indexOf(Math.min(...size)), [u, v] = [(through + 1) % 3, (through + 2) % 3] as [number, number];
    this.#thick = Math.max(size[through]!, THINNEST);
    const axis = (i: number) => new Vector3().setComponent(i, 1);
    this.#flat = own.multiply(new Matrix4().makeBasis(axis(u), axis(v), axis(through)).setPosition(middle));
    this.#outline = hullOf(points.map((p): Point => [p.getComponent(u) - middle.getComponent(u), p.getComponent(v) - middle.getComponent(v)]));
    if (!before?.broken) return;
    this.broken = true;
    object.visible = false;
    this.#shards = before.#shards.map((old) => this.#shard(old.object, old.corners, old.now, old.body));
    before.#shards = [];
  }

  /** Straight through the pane, in the world. */
  get through(): Vector3 { return new Vector3().setFromMatrixColumn(this.#flat, 2); }
  get active(): boolean { return this.#shards.some(({ body }) => body.isEnabled() && !body.isSleeping()); }
  /** The outline of each piece, for tests. */
  piecesAt(hit: Vector3): Point[][] { return shatter(this.#outline, this.#onPane(hit), PIECES); }
  get outline(): readonly Point[] { return this.#outline; }
  get shards(): number { return this.#shards.length; }

  #onPane(at: Vector3): Point { const p = at.clone().applyMatrix4(this.#flat.clone().invert()); return [p.x, p.y]; }

  /** Falls to pieces around the place where something hit it at some speed. */
  shatter(hit: Vector3, speed: Vector3): void {
    this.broken = true;
    this.#object.visible = false;
    this.collider.setEnabled(false);
    let top = this.#object;
    while (top.parent) top = top.parent;
    const rotation = new Quaternion().setFromRotationMatrix(this.#flat);
    const at = this.#onPane(hit), wide = Math.sqrt(areaOf(this.#outline));
    for (const outline of this.piecesAt(hit)) {
      const [x, y] = centreOf(outline);
      const corners = new Float32Array(outline.flatMap(([a, b]) => [a - x, b - y, this.#thick / 2, a - x, b - y, -this.#thick / 2]));
      const object = new Mesh(prism(outline.map(([a, b]) => [a - x, b - y]), this.#thick), this.#material);
      object.castShadow = object.receiveShadow = true;
      top.add(object);
      const shard = this.#shard(object, corners, { position: new Vector3(x, y, 0).applyMatrix4(this.#flat), rotation });
      // The nearer it was, the more it is carried along.
      const near = 1 / (1 + (Math.hypot(x - at[0], y - at[1]) / (wide * 0.25)) ** 2);
      const out = new Vector3(x - at[0], y - at[1], 0).multiplyScalar(speed.length() * 0.25 * near / wide).transformDirection(this.#flat).multiplyScalar(speed.length() * 0.12 * near);
      shard.body.setLinvel(speed.clone().multiplyScalar(0.55 * near).add(out), true);
      shard.body.setAngvel(new Vector3(y - at[1], at[0] - x, 0).multiplyScalar((near * speed.length()) / wide).transformDirection(this.#flat).multiplyScalar(3 * near), true);
      this.#shards.push(shard);
    }
  }

  #shard(object: Mesh, corners: Float32Array, at: Standing, old?: RigidBody): Shard {
    const { rapier, world } = this;
    const body = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setTranslation(...at.position.toArray()).setRotation(at.rotation).setAngularDamping(1.2).setLinearDamping(0.1));
    if (old) { body.setLinvel(old.linvel(), true); body.setAngvel(old.angvel(), true); if (!old.isEnabled()) body.setEnabled(false); }
    const hull = skinAround(rapier, corners) ?? rapier.ColliderDesc.ball(this.#thick / 2);
    world.createCollider(hull.setFriction(0.6).setCollisionGroups(AS_SHARDS), body);
    const copy = () => ({ position: at.position.clone(), rotation: at.rotation.clone() });
    object.position.copy(at.position);
    object.quaternion.copy(at.rotation);
    return { object, body, corners, before: copy(), now: copy() };
  }

  arrive(bottom: number): void {
    for (const { body, before, now } of this.#shards) {
      before.position.copy(now.position); before.rotation.copy(now.rotation);
      now.position.copy(body.translation()); now.rotation.copy(body.rotation());
      if (now.position.y < bottom) body.setEnabled(false);
    }
  }
  show(share: number): void {
    for (const { object, before, now } of this.#shards) {
      object.position.lerpVectors(before.position, now.position, share);
      object.quaternion.slerpQuaternions(before.rotation, now.rotation, share);
    }
  }
  /** Takes its pieces out of the picture. */
  leave(): void {
    for (const { object } of this.#shards) { object.removeFromParent(); object.geometry.dispose(); }
    this.#shards = [];
  }
}

const areaOf = (ring: readonly Point[]): number => Math.abs(ring.reduce((sum, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]!; return sum + x * b - a * y; }, 0)) / 2;
const centreOf = (ring: readonly Point[]): Point => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];

/** The tightest band around some points, going round to the left. */
function hullOf(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (all: readonly Point[]) => {
    const ring: Point[] = [];
    for (const p of all) {
      while (ring.length > 1) {
        const [a, b] = [ring.at(-2)!, ring.at(-1)!];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-10) break;
        ring.pop();
      }
      ring.push(p);
    }
    return ring.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Cuts an outline into pieces that together fill it: small ones where it was hit, larger ones further away. Always the same for the same hit. */
export function shatter(outline: readonly Point[], [x, y]: Point, count: number): Point[][] {
  let seed = 1 + Math.abs(Math.round(x * 1000) * 31 + Math.round(y * 1000)) % 2147483646;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const reach = Math.max(...outline.map(([a, b]) => Math.hypot(a - x, b - y)));
  const middles = Array.from({ length: count }, (_, i): Point => {
    const far = reach * ((i + 0.5 + random() * 0.5) / count) ** 1.4, turn = i * 2.399963 + random() * 0.7;
    return [x + Math.cos(turn) * far, y + Math.sin(turn) * far];
  });
  // Each piece is what is nearer to its own middle than to any other.
  return middles.flatMap((a, i) => {
    let ring: Point[] = [...outline];
    middles.forEach((b, j) => {
      if (i === j) return;
      const nx = b[0] - a[0], ny = b[1] - a[1], limit = (b[0] ** 2 + b[1] ** 2 - a[0] ** 2 - a[1] ** 2) / 2;
      const side = ([p, q]: Point) => p * nx + q * ny - limit;
      ring = ring.flatMap((p, k) => {
        const q = ring[(k + 1) % ring.length]!, [s, t] = [side(p), side(q)];
        const cut: Point[] = s * t < 0 ? [[p[0] + ((q[0] - p[0]) * s) / (s - t), p[1] + ((q[1] - p[1]) * s) / (s - t)]] : [];
        return s <= 0 ? [p, ...cut] : cut;
      });
    });
    return ring.length > 2 && areaOf(ring) > 1e-9 ? [ring] : [];
  });
}

/** An outline with some thickness. */
function prism(ring: readonly Point[], thick: number): BufferGeometry {
  const position: number[] = [], normal: number[] = [], z = thick / 2;
  const triangle = (n: [number, number, number], ...points: [number, number, number][]) => { for (const p of points) { position.push(...p); normal.push(...n); } };
  ring.forEach(([x, y], i) => {
    const [a, b] = ring[(i + 1) % ring.length]!;
    if (i > 0 && i < ring.length - 1) {
      const [p, q] = ring[0]!;
      triangle([0, 0, 1], [p, q, z], [x, y, z], [a, b, z]);
      triangle([0, 0, -1], [p, q, -z], [a, b, -z], [x, y, -z]);
    }
    const long = Math.hypot(a - x, b - y) || 1, n: [number, number, number] = [(b - y) / long, (x - a) / long, 0];
    triangle(n, [x, y, -z], [a, b, -z], [a, b, z]);
    triangle(n, [x, y, -z], [a, b, z], [x, y, z]);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  return geometry;
}
