import {
  BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Points,
  PointsMaterial, Vector3, type Material, type Object3D, type PerspectiveCamera,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { Mode } from '@veyra/core';
import { CHOSEN, EDGES, Nearest, onPage, PartsView } from '../shapeView.ts';
import { moveParts, type Shaping, type Vec3 } from '../shaping.ts';
import type { DetailedShape } from './shape.ts';

const UNDER = 0xffc48a;
/** More wide lines than this take too long to draw. */
const MOST_WIDE = 3000;
/** From here on the lines between faces would hide the shape, so they are faint. */
const DENSE = 3000;

interface Drag { mesh: Mesh; places: { corner: number; at: number }[]; corners: number[]; hidden: Object3D[] }

/** The parts of a detailed shape. Works on plain lists of numbers, because it may have a hundred thousand faces. */
export class DetailView extends PartsView {
  #shape: DetailedShape | null = null;
  readonly #lines = new Group();
  readonly #under = new Group();
  readonly #materials = new Map<string, Material>();
  #lined = '';
  #pointed: string | null = null;
  #drag: Drag | null = null;

  constructor(parent: Object3D) {
    super(parent);
    this.holder.add(this.#lines, this.#under);
    for (const group of [this.#lines, this.#under, this.overlay]) group.addEventListener('childadded', ({ child }) => { child.frustumCulled = false; }); // Finding out how far it reaches takes longer than drawing it.
  }

  show(object: Object3D, shape: DetailedShape, shaping: Shaping): void {
    this.#endDrag();
    this.follow(object, shaping);
    this.#shape = shape;
    this.point(null);
    const { mode, chosen } = shaping, parts = chosen.map(Number), lined = `${shape.key} ${mode} ${this.scale.join()}`;
    if (lined !== this.#lined) { this.#lined = lined; this.#line(mode); }
    this.clear();
    this.#mark(this.overlay, mode, parts, CHOSEN);
    this.hold(shape.middleOf(mode, parts).map((v, i) => v * this.scale[i]!) as Vec3, mode === 'face' && parts.length === 1 ? shape.outOf(parts[0]!) : null);
  }
  override hide(): void {
    this.#endDrag();
    this.point(null);
    this.#empty(this.#lines);
    this.#lined = '';
    this.#shape = null;
    super.hide();
  }
  override dispose(): void { this.hide(); super.dispose(); for (const m of this.#materials.values()) m.dispose(); }

  get pointed(): string | null { return this.#pointed; }
  /** Lights up the part under the pointer. Answers whether that changed anything. */
  point(part: string | null): boolean {
    if (part === this.#pointed) return false;
    this.#pointed = part;
    this.#empty(this.#under);
    if (part !== null) this.#mark(this.#under, this.shaping!.mode, [Number(part)], UNDER);
    return true;
  }

  /** The chosen corners where the grip has taken them. */
  #moved(corners: readonly number[]): Vec3[] {
    const mesh = { corners: corners.map((c) => this.#shape!.corner(c)), faces: [] };
    return moveParts(mesh, this.scale, { mode: 'corner', chosen: corners.map((_, i) => String(i)) }, this.movement).corners;
  }
  get changed(): boolean {
    const { by, turn, size } = this.movement;
    return !!turn || !!size || !!by?.some((v) => Math.abs(v) >= 5e-5);
  }
  preview(): void {
    const { places, corners, mesh } = this.#drag ??= this.#beginDrag();
    const moved = new Map(this.#moved(corners).map((to, i) => [corners[i]!, to])), position = mesh.geometry.getAttribute('position') as BufferAttribute;
    for (const { corner, at } of places) position.setXYZ(at, ...moved.get(corner)!);
    position.needsUpdate = true;
    this.clear();
    this.#lines.visible = false; // They would show where the parts were.
  }
  /** Draws the shape from its own numbers while a drag lasts, because its model cannot be changed. */
  #beginDrag(): Drag {
    const { arrays, looks } = this.#shape!, { corners, loops, normals, triangles, faces, slots } = arrays, object = this.object!;
    const order = Array.from(faces.keys()).sort((a, b) => slots[faces[a]!]! - slots[faces[b]!]! || a - b);
    const chosen = this.#shape!.cornersOf(this.shaping!.mode, this.shaping!.chosen.map(Number));
    const position = new Float32Array(triangles.length * 3), normal = new Float32Array(triangles.length * 3), places: { corner: number; at: number }[] = [];
    const geometry = new BufferGeometry();
    order.forEach((t, i) => {
      const slot = slots[faces[t]!]!, group = geometry.groups.at(-1);
      if (group?.materialIndex === slot) group.count += 3; else geometry.addGroup(i * 3, 3, slot);
      for (let k = 0; k < 3; k++) {
        const loop = triangles[t * 3 + k]!, corner = loops[loop]!, at = i * 3 + k;
        for (let a = 0; a < 3; a++) { position[at * 3 + a] = corners[corner * 3 + a]!; normal[at * 3 + a] = normals[loop * 3 + a]!; }
        if (chosen.has(corner)) places.push({ corner, at });
      }
    });
    geometry.setAttribute('position', new BufferAttribute(position, 3)).setAttribute('normal', new BufferAttribute(normal, 3));
    const mesh = new Mesh(geometry, looks.map(({ color, opacity, roughness, metalness, glow }) => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness, metalness, opacity, transparent: opacity < 1 })));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    // What stands inside this object stays in the picture. Only its own model gives way.
    const hidden = object.children.filter((o) => !o.userData.veyraId && o.visible);
    for (const o of hidden) o.visible = false;
    object.add(mesh);
    return { mesh, places, corners: [...chosen], hidden };
  }
  #endDrag(): void {
    if (!this.#drag) return;
    const { mesh, hidden } = this.#drag;
    this.#drag = null;
    mesh.removeFromParent();
    mesh.geometry.dispose();
    for (const m of mesh.material as MeshStandardMaterial[]) m.dispose();
    for (const o of hidden) o.visible = true;
    this.#lines.visible = true;
  }

  partAt(x: number, y: number, camera: PerspectiveCamera, box: DOMRect, touch: boolean): string | null {
    const shape = this.#shape!, { mode } = this.shaping!, world = this.object!.matrixWorld;
    const near = new Vector3(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2, 0.5).unproject(camera);
    const back = new Matrix4().copy(world).invert(), from = camera.position.clone().applyMatrix4(back);
    const hit = shape.faceAlong({ from: from.toArray(), along: near.applyMatrix4(back).sub(from).normalize().toArray() });
    if (mode === 'face') return hit && String(hit.face);
    const flat = (c: number) => onPage(new Vector3(...shape.corner(c)).applyMatrix4(world), camera, box), nearest = new Nearest(x, y, touch), { edges } = shape.arrays;
    const offerAround = (face: number) => {
      if (mode === 'corner') for (const c of shape.ringOf(face)) nearest.corner(String(c), flat(c));
      else for (const e of shape.edgesAround(face)) nearest.edge(String(e), flat(edges[e * 2]!), flat(edges[e * 2 + 1]!));
    };
    if (hit) { offerAround(hit.face); return nearest.part; }
    // Just beside the shape: the outline is what is meant.
    const { corners } = shape.arrays, all = new Array<ReturnType<typeof flat>>(shape.count.corner), place = new Vector3();
    for (let c = 0; c < all.length; c++) all[c] = onPage(place.set(corners[c * 3]!, corners[c * 3 + 1]!, corners[c * 3 + 2]!).applyMatrix4(world), camera, box);
    if (mode === 'corner') all.forEach((at, c) => nearest.corner(String(c), at));
    else for (let e = 0; e < shape.count.edge; e++) nearest.edge(String(e), all[edges[e * 2]!]!, all[edges[e * 2 + 1]!]!);
    return nearest.part;
  }

  protected middleOf(part: string): Vec3 { return this.#shape!.middleOf(this.shaping!.mode, [Number(part)]).map((v, i) => v * this.scale[i]!) as Vec3; }

  protected override clear(): void { this.#empty(this.overlay); }
  #empty(group: Group): void { for (const child of [...group.children] as Mesh[]) { child.removeFromParent(); child.geometry.dispose(); } }
  /** Materials stay, because the graphics chip prepares each new one while the page waits. */
  #material<M extends Material>(name: string, make: () => M): M {
    let made = this.#materials.get(name);
    if (!made) this.#materials.set(name, made = make());
    return made as M;
  }

  /** The corners of a list, in the size people see. */
  #places(list: ArrayLike<number>): Float32Array {
    const { corners } = this.#shape!.arrays, [x, y, z] = this.scale, out = new Float32Array(list.length * 3);
    for (let i = 0; i < list.length; i++) { const c = list[i]! * 3; out[i * 3] = corners[c]! * x; out[i * 3 + 1] = corners[c + 1]! * y; out[i * 3 + 2] = corners[c + 2]! * z; }
    return out;
  }
  #geometry(list: ArrayLike<number>): BufferGeometry { return new BufferGeometry().setAttribute('position', new BufferAttribute(this.#places(list), 3)); }

  /** All edges, and in corner mode all corners. */
  #line(mode: Mode): void {
    this.#empty(this.#lines);
    const shape = this.#shape!, dense = shape.count.edge > DENSE;
    const opacity = Math.round(Math.max(0.3 * Math.sqrt(DENSE / shape.count.edge), 0.04) * 100) / 100;
    this.#lines.add(new LineSegments(this.#geometry(shape.arrays.edges), this.#material(`lines ${dense && opacity}`, () => new LineBasicMaterial({ color: EDGES, transparent: dense, opacity: dense ? opacity : 1 }))));
    if (mode === 'corner') this.#lines.add(new Points(this.#geometry(Array.from({ length: shape.count.corner }, (_, i) => i)), this.#material(`corners ${dense}`, () => new PointsMaterial({ color: EDGES, size: (dense ? 3 : 7) * devicePixelRatio, sizeAttenuation: false }))));
  }
  /** Marks some parts in a colour. */
  #mark(group: Group, mode: Mode, parts: readonly number[], color: number): void {
    const shape = this.#shape!, { edges, triangles, faces, loops, slots } = shape.arrays;
    if (!parts.length) return;
    if (mode === 'corner') return void group.add(new Points(this.#geometry(parts), this.#material(`corner ${color}`, () => new PointsMaterial({ color, size: 12 * devicePixelRatio, sizeAttenuation: false }))));
    if (parts.length <= MOST_WIDE) {
      const around = mode === 'edge' ? parts : [...new Set(parts.flatMap((f) => shape.edgesAround(f)))];
      group.add(new LineSegments2(new LineSegmentsGeometry().setPositions(this.#places(around.flatMap((e) => [edges[e * 2]!, edges[e * 2 + 1]!]))), this.#material(`wide ${color} ${mode}`, () => new LineMaterial({ color, linewidth: mode === 'edge' ? 5 : 3 }))));
    } else if (mode === 'edge') {
      const ends = new Int32Array(parts.length * 2);
      parts.forEach((e, i) => { ends[i * 2] = edges[e * 2]!; ends[i * 2 + 1] = edges[e * 2 + 1]!; });
      group.add(new LineSegments(this.#geometry(ends), this.#material(`thin ${color}`, () => new LineBasicMaterial({ color }))));
    }
    if (mode === 'edge') return;
    // A face with a look of its own only gets the outline, so its colour can be judged while it is being picked.
    const plain = new Set(parts.filter((f) => !slots[f])), list: number[] = [];
    if (!plain.size) return;
    for (let t = 0; t < faces.length; t++) if (plain.has(faces[t]!)) for (let k = 0; k < 3; k++) list.push(loops[triangles[t * 3 + k]!]!);
    group.add(new Mesh(this.#geometry(list), this.#material(`face ${color}`, () => new MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))));
  }
}
