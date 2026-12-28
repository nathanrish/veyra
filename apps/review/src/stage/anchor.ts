import { Matrix3, Triangle, Vector3, type BufferGeometry, type Mesh, type Object3D } from 'three';

type Spot = [number, number, number];

/** Where on a model a comment is, said in ways that outlive the file. */
export interface ModelAnchor {
  on: '3d'; frame: number;
  /** The identity that Blender's add-on gives an object, or its name. */
  object: string;
  /** The same of everything that holds it, which tells apart two copies of one thing. */
  path: string;
  name: string;
  /** Which mesh of the object, since each material is one, and which triangle and place in it. */
  part: number; triangle: number; inside: Spot;
  /** Stands for how the mesh is joined up. */
  mesh: string;
  /** Place and direction in the object's own space, before any pose. */
  rest: Spot; facing: Spot; size: number;
  /** fov is the height of the view in degrees, aspect its shape. */
  view: { position: Spot; target: Spot; camera: boolean; fov: number; aspect: number };
}
export interface RenderAnchor { on: 'render'; frame: number; x: number; y: number }
export type Anchor = ModelAnchor | RenderAnchor;

/** A place on a mesh as it is loaded now. */
export interface Hit { mesh: Mesh; triangle: number; inside: Spot }
/** same: that very place. near: the mesh was rebuilt, and this is the nearest to it. */
export interface Carried { hit: Hit; how: 'same' | 'near' }

/** Further than this share of the object's size, the nearest place is a guess. */
const NEAR = 0.05;

const isMesh = (o: Object3D): o is Mesh => (o as Mesh).isMesh;
/** One object of the file. A mesh with several materials arrives as one object holding several meshes. */
const isOwner = (o: Object3D) => o.userData.place !== undefined;
const nameOf = (o: Object3D) => (typeof o.userData.veyra_id === 'string' && o.userData.veyra_id) || o.name;

export function ownerOf(mesh: Object3D): Object3D {
  let o = mesh;
  while (!isOwner(o) && o.parent) o = o.parent;
  return o;
}
export function partsOf(owner: Object3D): Mesh[] {
  return isMesh(owner) ? [owner] : owner.children.filter((c): c is Mesh => isMesh(c) && !isOwner(c));
}
export function pathOf(owner: Object3D): string {
  const names = [];
  for (let o = owner.parent; o; o = o.parent) if (isOwner(o)) names.unshift(nameOf(o));
  return names.join('/').slice(-1000);
}

const triangles = (g: BufferGeometry) => Math.floor((g.index?.count ?? g.attributes.position!.count) / 3);
function corners(g: BufferGeometry, triangle: number): Spot {
  const at = triangle * 3;
  return g.index ? [g.index.getX(at), g.index.getX(at + 1), g.index.getX(at + 2)] : [at, at + 1, at + 2];
}
function atRest(g: BufferGeometry, triangle: number, into: Triangle): Triangle {
  const [a, b, c] = corners(g, triangle);
  into.a.fromBufferAttribute(g.attributes.position!, a);
  into.b.fromBufferAttribute(g.attributes.position!, b);
  into.c.fromBufferAttribute(g.attributes.position!, c);
  return into;
}
const mix = ({ a, b, c }: Triangle, [i, j, k]: Spot) => new Vector3().addScaledVector(a, i).addScaledVector(b, j).addScaledVector(c, k);

/**
 * How an object's triangles hang together, wherever its corners are. Corners at one spot count as one, because
 * an exporter splits them differently as soon as the shading changes.
 */
export function joined(owner: Object3D): string {
  let hash = 0x811c9dc5, count = 0;
  for (const { geometry } of partsOf(owner)) {
    const position = geometry.attributes.position!;
    const seen = new Map<string, number>();
    const numbers = new Uint32Array(position.count);
    for (let i = 0; i < position.count; i++) {
      const key = `${position.getX(i)},${position.getY(i)},${position.getZ(i)}`;
      let n = seen.get(key);
      if (n === undefined) seen.set(key, n = seen.size);
      numbers[i] = n;
    }
    // Numbered by first use in a triangle, so the order in which corners are listed does not matter either.
    const order = new Map<number, number>();
    for (let t = 0; t < triangles(geometry); t++) {
      for (const corner of corners(geometry, t)) {
        const n = numbers[corner]!;
        if (!order.has(n)) order.set(n, order.size);
        hash = Math.imul(hash ^ order.get(n)!, 0x01000193) >>> 0;
      }
    }
    count += triangles(geometry);
    hash = Math.imul(hash ^ count, 0x01000193) >>> 0;
  }
  return `${count}-${hash.toString(36)}`;
}

function sizeOf(owner: Object3D): number {
  return Math.max(...partsOf(owner).map(({ geometry }) => {
    geometry.computeBoundingBox();
    return geometry.boundingBox!.getSize(new Vector3()).length();
  }), 0);
}

const round = (v: Vector3): Spot => [v.x, v.y, v.z].map((n) => Number(n.toFixed(6)) || 0) as Spot;

/** Describes a place on a mesh. Everything but the frame and the view, which the stage knows. */
export function describe(hit: Hit): Omit<ModelAnchor, 'frame' | 'view'> {
  const owner = ownerOf(hit.mesh);
  const triangle = atRest(hit.mesh.geometry, hit.triangle, new Triangle());
  return {
    on: '3d', object: nameOf(owner).slice(0, 200) || 'object', path: pathOf(owner), name: owner.name.slice(0, 200),
    part: partsOf(owner).indexOf(hit.mesh), triangle: hit.triangle, inside: hit.inside, mesh: joined(owner),
    rest: round(mix(triangle, hit.inside)), facing: round(triangle.getNormal(new Vector3())), size: sizeOf(owner),
  };
}

/** Finds the place in another version of the file, or null when nobody could tell. */
export function carry(anchor: ModelAnchor, root: Object3D): Carried | null {
  const found: Object3D[] = [];
  root.traverse((o) => { if (isOwner(o) && nameOf(o) === anchor.object && partsOf(o).length) found.push(o); });
  // Two copies of one thing: only the one that is held by the same things will do.
  const owner = found.length > 1 ? found.filter((o) => pathOf(o) === anchor.path) : found;
  if (owner.length !== 1) return null;
  const parts = partsOf(owner[0]!);
  const same = parts[anchor.part];
  if (same && anchor.triangle < triangles(same.geometry) && joined(owner[0]!) === anchor.mesh) return { hit: { mesh: same, triangle: anchor.triangle, inside: anchor.inside }, how: 'same' };

  const rest = new Vector3(...anchor.rest), facing = new Vector3(...anchor.facing);
  const triangle = new Triangle(), spot = new Vector3(), normal = new Vector3();
  let best: { mesh: Mesh; triangle: number; spot: Vector3 } | null = null, nearest = (anchor.size * NEAR) ** 2;
  for (const mesh of parts) {
    for (let t = 0; t < triangles(mesh.geometry); t++) {
      atRest(mesh.geometry, t, triangle).closestPointToPoint(rest, spot);
      const distance = spot.distanceToSquared(rest);
      if (distance > nearest || triangle.getNormal(normal).dot(facing) <= 0) continue;
      nearest = distance;
      best = { mesh, triangle: t, spot: spot.clone() };
    }
  }
  if (!best) return null;
  const inside = atRest(best.mesh.geometry, best.triangle, triangle).getBarycoord(best.spot, new Vector3());
  return inside && { hit: { mesh: best.mesh, triangle: best.triangle, inside: round(inside) }, how: 'near' };
}

/** Where a place is now, in the pose that the model has at this moment, and which way it faces. */
export function whereIs({ mesh, triangle, inside }: Hit): { spot: Vector3; facing: Vector3 } {
  const [a, b, c] = corners(mesh.geometry, triangle);
  const now = new Triangle(mesh.getVertexPosition(a, new Vector3()), mesh.getVertexPosition(b, new Vector3()), mesh.getVertexPosition(c, new Vector3()));
  return {
    spot: mix(now, inside).applyMatrix4(mesh.matrixWorld),
    facing: now.getNormal(new Vector3()).applyMatrix3(new Matrix3().getNormalMatrix(mesh.matrixWorld)).normalize(),
  };
}

/** The place in a triangle of the posed mesh that a ray met. */
export function hitAt(mesh: Mesh, triangle: number, world: Vector3): Hit | null {
  const [a, b, c] = corners(mesh.geometry, triangle);
  const now = new Triangle(mesh.getVertexPosition(a, new Vector3()), mesh.getVertexPosition(b, new Vector3()), mesh.getVertexPosition(c, new Vector3()));
  const inside = now.getBarycoord(mesh.worldToLocal(world.clone()), new Vector3());
  return inside && { mesh, triangle, inside: round(inside) };
}
