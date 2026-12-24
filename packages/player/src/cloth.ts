import { Box3, BufferGeometry, Float32BufferAttribute, Matrix4, Quaternion, Sphere, Vector3, type BufferAttribute, type Mesh, type Object3D } from 'three';
import type { SceneNode } from '@veyra/core';
import { boxOf, meshesOf } from './space.ts';
import type { Company, KindOf, Objects, Round, Upright, Working } from './working.ts';

/**
 * Cloth that hangs by its top edge: a net of points held together by threads, which carries the model along.
 * It is worked out here rather than by the physics, so that nothing it touches can ever be pushed by it.
 */

/** Room between two points, and the most points on one side of the net. */
const MESH = 0.11;
const MOST = 20;
const FEWEST = 5;
const GRAVITY = 12;
/** What is left of its speed after a step. Cloth drags a lot of air along. */
const DRAG = 0.98;
/** The same once nobody has touched it for a while, so that it does not swing for ever. */
const CALMING = 0.93;
/** Seconds. */
const A_WHILE = 1.2;
const ROUNDS = 7;
/** It stays this far from whoever walks into it. */
const SKIN = 0.018;
/** Moving less than this in a step for so many steps, it hangs still. */
const STILL = 0.00025;
const SETTLED = 40;
/** A model with fewer corners than this could not bend, and gets a finer surface. */
const COARSE = 150;

interface Sheet {
  mesh: Mesh;
  before: BufferGeometry;
  /** For every corner: where it is in the net, across, down and off it. */
  at: Float32Array;
  /** Its direction in the same terms. */
  normal: Float32Array;
}

export class Cloth implements Working {
  readonly verb = null;
  readonly on = false;
  #thing: Object3D;
  #sheets: Sheet[] = [];
  #across: number;
  #down: number;
  #size: Vector3;
  /** From the net's own directions to those of the thing, when it hangs still. */
  #hung = new Matrix4();
  #points: Float64Array;
  #last: Float64Array;
  #asleep: boolean;
  #quiet = 0;
  #near = '';
  /** Whether it has moved since it was drawn. */
  #bent = false;
  #time = 0;
  /** Seconds since something moved near it. */
  #alone = 0;
  #wind: number;

  constructor(node: SceneNode, kind: KindOf<'cloth'>, sheet: SceneNode, objects: Objects, still: boolean, before?: Cloth) {
    before?.leave();
    this.#thing = objects.object(node.id);
    this.#wind = still ? 0 : kind.wind;
    this.#thing.updateWorldMatrix(true, true);
    const own = this.#place().invert();
    const meshes = meshesOf(objects.object(sheet.id), new Set());
    const box = boxOf(meshes, own), size = box.getSize(new Vector3());
    // It is flat one way, and hangs down along the steeper of the other two.
    const turn = this.#thing.getWorldQuaternion(new Quaternion());
    const ways = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
    const [off] = ways.splice(size.toArray().indexOf(Math.min(size.x, size.y, size.z)), 1) as [Vector3];
    const steep = (v: Vector3) => v.clone().applyQuaternion(turn).y;
    const [across, down] = ways.sort((a, b) => Math.abs(steep(a)) - Math.abs(steep(b))) as [Vector3, Vector3];
    if (steep(down) > 0) down.negate();
    const along = (v: Vector3) => Math.abs(size.dot(v));
    this.#size = new Vector3(Math.max(along(across), 1e-3), Math.max(along(down), 1e-3), along(off));
    const corner = box.getCenter(new Vector3()).addScaledVector(across, -this.#size.x / 2).addScaledVector(down, -this.#size.y / 2);
    this.#hung.makeBasis(across, down, off).setPosition(corner);
    const count = (length: number) => Math.min(Math.max(Math.round(length / MESH), FEWEST), MOST) + 1;
    this.#across = count(this.#size.x);
    this.#down = count(this.#size.y);
    this.#points = this.#hanging();
    this.#asleep = !this.#wind && steep(down) < -0.95;
    if (before && before.#across === this.#across && before.#down === this.#down && before.#size.distanceTo(this.#size) < 1e-3) {
      this.#points = before.#points;
      this.#last = before.#last;
      this.#asleep = false;
      this.#time = before.#time;
    } else this.#last = this.#points.slice();
    this.#take(meshes, own);
    if (!this.#asleep) this.#show();
  }

  get active(): boolean { return !this.#asleep; }
  set(): boolean { return false; }
  /** Points of the net in the world, for tests. */
  get points(): readonly Vector3[] { return Array.from({ length: this.#points.length / 3 }, (_, i) => new Vector3().fromArray(this.#points, i * 3)); }

  /** Where the thing stands, leaving out its size. */
  #place(): Matrix4 {
    this.#thing.updateWorldMatrix(true, false);
    return new Matrix4().compose(this.#thing.getWorldPosition(new Vector3()), this.#thing.getWorldQuaternion(new Quaternion()), new Vector3(1, 1, 1));
  }

  /** Every point where it hangs with nothing in its way. */
  #hanging(rows = this.#down): Float64Array {
    const points = new Float64Array(this.#across * rows * 3), to = this.#place().multiply(this.#hung), p = new Vector3();
    for (let j = 0; j < rows; j++) for (let i = 0; i < this.#across; i++) {
      p.set((i / (this.#across - 1)) * this.#size.x, (j / (this.#down - 1)) * this.#size.y, 0).applyMatrix4(to).toArray(points, (j * this.#across + i) * 3);
    }
    return points;
  }

  /** Notes where each corner of the model is in the net, and gives it a surface of its own to bend. */
  #take(meshes: Mesh[], own: Matrix4): void {
    const toNet = this.#hung.clone().invert().multiply(own), p = new Vector3(), n = new Vector3();
    const coarse = meshes.length > 0 && meshes.reduce((sum, m) => sum + m.geometry.getAttribute('position').count, 0) < COARSE;
    this.#sheets = meshes.map((mesh, m) => {
      const before = mesh.geometry as BufferGeometry;
      mesh.updateWorldMatrix(true, false);
      const to = toNet.clone().multiply(mesh.matrixWorld);
      const geometry = coarse ? (m ? new BufferGeometry() : this.#plain(to.clone().invert())) : before.clone();
      if (coarse && m) geometry.setAttribute('position', new Float32BufferAttribute([], 3));
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
      const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
      const at = new Float32Array(position.count * 3), directions = new Float32Array(position.count * 3);
      const straight = to.clone().invert().transpose();
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(to);
        at[i * 3] = (p.x / this.#size.x) * (this.#across - 1);
        at[i * 3 + 1] = (p.y / this.#size.y) * (this.#down - 1);
        at[i * 3 + 2] = p.z;
        if (normal) turned(n.fromBufferAttribute(normal, i), straight).toArray(directions, i * 3);
      }
      // Written with every step, and in plain numbers whatever the file had.
      geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(position.count * 3).map((_, i) => position.getComponent(Math.floor(i / 3), i % 3)), 3));
      geometry.setAttribute('normal', new Float32BufferAttribute(new Float32Array(position.count * 3).map((_, i) => normal?.getComponent(Math.floor(i / 3), i % 3) ?? 0), 3));
      geometry.boundingBox = new Box3().makeEmpty();
      geometry.boundingSphere = new Sphere(new Vector3(), Infinity); // It could be anywhere, so it is always looked for.
      mesh.geometry = geometry;
      return { mesh, before, at, normal: directions };
    });
  }

  /** The net itself as a surface with two sides, in a mesh's own terms. */
  #plain(from: Matrix4): BufferGeometry {
    const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [], p = new Vector3();
    const wide = this.#across, off = this.#size.z / 2;
    for (const side of [1, -1]) {
      const first = position.length / 3;
      for (let j = 0; j < this.#down; j++) for (let i = 0; i < wide; i++) {
        const u = i / (wide - 1), v = j / (this.#down - 1);
        position.push(...p.set(u * this.#size.x, v * this.#size.y, side * off).applyMatrix4(from));
        normal.push(...turned(p.set(0, 0, side), from.clone().invert().transpose()));
        uv.push(u, 1 - v);
        if (!i || !j) continue;
        const [a, b, c, d] = [first + (j - 1) * wide + i - 1, first + (j - 1) * wide + i, first + j * wide + i, first + j * wide + i - 1];
        // Down times across points backwards, so the front goes round the other way.
        index.push(...(side * Math.sign(this.#hung.determinant()) > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    return geometry;
  }

  leave(): void {
    for (const { mesh, before } of this.#sheets) { mesh.geometry.dispose(); mesh.geometry = before; }
    this.#sheets = [];
  }

  follow(seconds: number, { inTheWay, balls }: Company): void {
    const top = this.#hanging(1), points = this.#points, last = this.#last, wide = this.#across, count = points.length / 3;
    // Asleep until something moves close by, or the rail that it hangs from does.
    let near = '';
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < points.length; i++) { const a = i % 3; if (points[i]! < min[a]!) min[a] = points[i]!; if (points[i]! > max[a]!) max[a] = points[i]!; }
    const close = (x: number, z: number, from: number, to: number, r: number) => x > min[0]! - r && x < max[0]! + r && z > min[2]! - r && z < max[2]! + r && to > min[1]! - 0.1 && from < max[1]! + 0.1;
    const upright = inTheWay.filter((p) => close(p.x, p.z, p.low, p.high, p.radius + 0.12));
    const round = balls.filter((b) => close(b.x, b.z, b.y - b.radius, b.y + b.radius, b.radius + 0.12));
    for (const p of upright) near += `${p.x.toFixed(3)},${p.low.toFixed(3)},${p.z.toFixed(3)};`;
    for (const b of round) near += `${b.x.toFixed(3)},${b.y.toFixed(3)},${b.z.toFixed(3)};`;
    const moved = near !== this.#near || top.some((v, i) => Math.abs(v - points[i]!) > 1e-6);
    this.#near = near;
    if (this.#asleep && !moved) return;
    this.#asleep = false;
    this.#time += seconds;
    this.#alone = moved || this.#wind ? 0 : this.#alone + seconds;
    const drag = this.#alone > A_WHILE ? CALMING : DRAG;

    points.set(top);
    last.set(top);
    const fall = -GRAVITY * seconds * seconds;
    const blow = this.#blowing(seconds);
    for (let i = wide; i < count; i++) for (let a = 0; a < 3; a++) {
      const k = i * 3 + a, was = points[k]!;
      points[k] = was + (was - last[k]!) * drag + (a === 1 ? fall : 0) + (blow ? blow(i, a) : 0);
      last[k] = was;
    }
    for (let n = 0; n < ROUNDS; n++) {
      this.#pull();
      for (let i = wide; i < count; i++) keepOut(points, last, i * 3, upright, round);
    }
    let most = 0;
    for (let k = wide * 3; k < points.length; k++) most = Math.max(most, Math.abs(points[k]! - last[k]!));
    this.#quiet = most < STILL && !moved && !this.#wind ? this.#quiet + 1 : 0;
    if (this.#quiet > SETTLED) { this.#asleep = true; last.set(points); this.#quiet = 0; }
    this.#bent = true;
  }

  draw(): void { if (this.#bent) this.#show(); }

  /** Gusts that wander along the cloth. */
  #blowing(seconds: number): ((point: number, axis: number) => number) | null {
    if (!this.#wind) return null;
    const off = new Vector3().setFromMatrixColumn(this.#place().multiply(this.#hung), 2).normalize();
    const direction = off.toArray(), t = this.#time, strength = this.#wind * GRAVITY * 1.3 * seconds * seconds;
    return (point, axis) => {
      const i = point % this.#across, j = Math.floor(point / this.#across);
      return direction[axis]! * strength * (0.45 + 0.6 * Math.sin(t * 1.7 + i * 0.22) * Math.sin(t * 0.63 + 1) + 0.35 * Math.sin(t * 4.1 + i * 0.5 - j * 0.3));
    };
  }

  /** Brings neighbours back to the length of the thread between them, from the top down. */
  #pull(): void {
    const { x: w, y: h } = this.#size, wide = this.#across, right = w / (wide - 1), below = h / (this.#down - 1), slant = Math.hypot(right, below);
    for (let j = 0; j < this.#down; j++) for (let i = 0; i < wide; i++) {
      const at = j * wide + i;
      if (i && j) this.#thread(at - 1, at, right, 0.5);
      if (!j) continue;
      this.#thread(at - wide, at, below, j === 1 ? 0 : 0.35);
      if (i) this.#thread(at - wide - 1, at, slant, j === 1 ? 0 : 0.5, 0.35);
      if (i < wide - 1) this.#thread(at - wide + 1, at, slant, j === 1 ? 0 : 0.5, 0.35);
      this.#thread(i, at, below * j, 0, 1, true); // Never further from the rail than it is long.
    }
  }

  /** "Share" is how much of the correction the first point takes. A slack thread does not push. */
  #thread(a: number, b: number, length: number, share: number, firm = 1, slack = false): void {
    const p = this.#points, i = a * 3, j = b * 3;
    const x = p[j]! - p[i]!, y = p[j + 1]! - p[i + 1]!, z = p[j + 2]! - p[i + 2]!;
    const now = Math.sqrt(x * x + y * y + z * z);
    if (now < 1e-9 || (slack && now <= length)) return;
    const by = ((now - length) / now) * firm, mine = by * share, other = by * (1 - share);
    p[i] = p[i]! + x * mine; p[i + 1] = p[i + 1]! + y * mine; p[i + 2] = p[i + 2]! + z * mine;
    p[j] = p[j]! - x * other; p[j + 1] = p[j + 1]! - y * other; p[j + 2] = p[j + 2]! - z * other;
  }

  /** Brings the model along with the net. */
  #show(): void {
    this.#bent = false;
    const wide = this.#across, down = this.#down, points = this.#points, flip = Math.sign(this.#hung.determinant()) || 1;
    // At every point of the net: along it, down it, and off it.
    const count = wide * down, across = new Float64Array(count * 3), below = new Float64Array(count * 3), off = new Float64Array(count * 3);
    const u = new Vector3(), v = new Vector3(), n = new Vector3(), a = new Vector3(), b = new Vector3();
    for (let j = 0; j < down; j++) for (let i = 0; i < wide; i++) {
      const at = (j * wide + i) * 3, [l, r] = [Math.max(i - 1, 0), Math.min(i + 1, wide - 1)], [t, d] = [Math.max(j - 1, 0), Math.min(j + 1, down - 1)];
      u.fromArray(points, (j * wide + r) * 3).sub(a.fromArray(points, (j * wide + l) * 3)).normalize();
      v.fromArray(points, (d * wide + i) * 3).sub(a.fromArray(points, (t * wide + i) * 3)).normalize();
      n.crossVectors(u, v).multiplyScalar(flip).normalize();
      u.toArray(across, at); v.toArray(below, at); n.toArray(off, at);
    }
    const blended = (from: ArrayLike<number>, i: number, j: number, x: number, y: number, into: Vector3) => {
      const k = (j * wide + i) * 3, m = k + wide * 3;
      for (let c = 0; c < 3; c++) into.setComponent(c, (from[k + c]! * (1 - x) + from[k + 3 + c]! * x) * (1 - y) + (from[m + c]! * (1 - x) + from[m + 3 + c]! * x) * y);
      return into;
    };
    for (const { mesh, at, normal } of this.#sheets) {
      mesh.updateWorldMatrix(true, false);
      const inside = mesh.matrixWorld.clone().invert(), straight = mesh.matrixWorld.clone().transpose();
      const position = mesh.geometry.getAttribute('position') as BufferAttribute, normals = mesh.geometry.getAttribute('normal') as BufferAttribute;
      for (let i = 0; i < position.count; i++) {
        const x = at[i * 3]!, y = at[i * 3 + 1]!, col = Math.min(Math.max(Math.floor(x), 0), wide - 2), row = Math.min(Math.max(Math.floor(y), 0), down - 2);
        const s = x - col, t = y - row;
        blended(off, col, row, s, t, n).normalize();
        blended(points, col, row, s, t, a).addScaledVector(n, at[i * 3 + 2]!).applyMatrix4(inside);
        position.setXYZ(i, a.x, a.y, a.z);
        b.copy(n).multiplyScalar(normal[i * 3 + 2]!).addScaledVector(blended(across, col, row, s, t, u), normal[i * 3]!).addScaledVector(blended(below, col, row, s, t, v), normal[i * 3 + 1]!);
        turned(b, straight);
        normals.setXYZ(i, b.x, b.y, b.z);
      }
      position.needsUpdate = normals.needsUpdate = true;
    }
  }
}

/** A direction through the part of a matrix that turns and stretches. */
const turned = (v: Vector3, m: Matrix4): Vector3 => {
  const { x, y, z } = v, e = m.elements;
  return v.set(e[0]! * x + e[4]! * y + e[8]! * z, e[1]! * x + e[5]! * y + e[9]! * z, e[2]! * x + e[6]! * y + e[10]! * z).normalize();
};

/** Moves one point out of whoever stands there. Touching them slows it down. */
function keepOut(points: Float64Array, last: Float64Array, k: number, upright: readonly Upright[], round: readonly Round[]): void {
  const push = (x: number, y: number, z: number, radius: number) => {
    const dx = points[k]! - x, dy = points[k + 1]! - y, dz = points[k + 2]! - z, r = radius + SKIN;
    const far = dx * dx + dy * dy + dz * dz;
    if (far >= r * r) return;
    const d = Math.sqrt(far), by = d > 1e-9 ? r / d : 0;
    points[k] = d > 1e-9 ? x + dx * by : x + r; points[k + 1] = y + dy * by; points[k + 2] = z + dz * by;
    for (let a = 0; a < 3; a++) last[k + a] = last[k + a]! + (points[k + a]! - last[k + a]!) * 0.4;
  };
  for (const { x, z, low, high, radius } of upright) {
    const half = Math.min(radius, (high - low) / 2);
    push(x, Math.min(Math.max(points[k + 1]!, low + half), high - half), z, radius);
  }
  for (const b of round) push(b.x, b.y, b.z, b.radius);
}
