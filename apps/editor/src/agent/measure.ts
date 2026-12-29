import { withDescendants, type Scene, type SceneNode } from '@veyra/core';
import { Box3, Euler, Matrix4, Mesh, Quaternion, Ray, Triangle, Vector3, type Object3D } from 'three';
import { meshOf } from '../shaping.ts';

/** Finds out about things in numbers: how large they are, where they stand, and what is wrong with them. */

/** The surface of one part, in the scene's own units. Corners at the same place are one. */
export interface Surface { corners: Vector3[]; triangles: [number, number, number][]; box: Box3 }
export interface Measured { surface: Surface; /** Edges with a face on one side only. */ open: number; volume: number }

const RAD = Math.PI / 180;
/** More pairs of triangles than this are not compared one by one. */
const MOST_PAIRS = 300_000;

const own = ({ position, rotation: [x, y, z], scale }: SceneNode): Matrix4 =>
  new Matrix4().compose(new Vector3(...position), new Quaternion().setFromEuler(new Euler(x * RAD, y * RAD, z * RAD)), new Vector3(...scale));
/** Where a part is in the scene, with everything that it is inside of. */
export function placeOf(scene: Scene, id: string | null | undefined): Matrix4 {
  const node = id ? scene.nodes.find((n) => n.id === id) : undefined;
  return node ? placeOf(scene, node.parent).multiply(own(node)) : new Matrix4();
}

/** `modelOf` gives the model that an asset is, if it is at hand. */
export function surfaceOf(scene: Scene, node: SceneNode, modelOf: (asset: string) => Object3D | undefined): Surface | null {
  const place = placeOf(scene, node.id), corners: Vector3[] = [], triangles: Surface['triangles'] = [], known = new Map<string, number>();
  const add = (v: Vector3): number => {
    const key = `${Math.round(v.x * 1e5)} ${Math.round(v.y * 1e5)} ${Math.round(v.z * 1e5)}`;
    if (!known.has(key)) { known.set(key, corners.length); corners.push(v); }
    return known.get(key)!;
  };
  const face = (a: number, b: number, c: number): void => { if (a !== b && b !== c && c !== a) triangles.push([a, b, c]); };
  if (node.shape) {
    const mesh = meshOf(node), at = mesh.corners.map((c) => add(new Vector3(...c).applyMatrix4(place)));
    for (const ring of mesh.faces) for (let i = 2; i < ring.length; i++) face(at[ring[0]!]!, at[ring[i - 1]!]!, at[ring[i]!]!);
  } else {
    const root = node.asset ? modelOf(node.asset) : undefined;
    if (!root) return null;
    root.updateMatrixWorld(true);
    const back = root.matrixWorld.clone().invert();
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const { position } = o.geometry.attributes, into = place.clone().multiply(back).multiply(o.matrixWorld), index = o.geometry.index;
      if (!position) return;
      const at = Array.from({ length: position.count }, (_, i) => add(new Vector3().fromBufferAttribute(position, i).applyMatrix4(into)));
      for (let i = 0; i < (index?.count ?? position.count); i += 3) { const [a, b, c] = [0, 1, 2].map((j) => at[index ? index.getX(i + j) : i + j]!); face(a!, b!, c!); }
    });
  }
  return corners.length ? { corners, triangles, box: new Box3().setFromPoints(corners) } : null;
}

export function measure(surface: Surface): Measured {
  const sides = new Map<string, number>(), { corners, triangles } = surface;
  let volume = 0;
  for (const t of triangles) {
    const [a, b, c] = t.map((i) => corners[i]!) as [Vector3, Vector3, Vector3];
    volume += a.dot(b.clone().cross(c)) / 6;
    t.forEach((from, i) => { const to = t[(i + 1) % 3]!, key = from < to ? `${from}-${to}` : `${to}-${from}`; sides.set(key, (sides.get(key) ?? 0) + 1); });
  }
  return { surface, open: [...sides.values()].filter((n) => n % 2).length, volume: Math.abs(volume) };
}

const trianglesNear = ({ corners, triangles }: Surface, box: Box3): Triangle[] =>
  triangles.map((t) => new Triangle(...(t.map((i) => corners[i]!) as [Vector3, Vector3, Vector3]))).filter((t) => box.intersectsTriangle(t));

const spot = new Vector3(), way = new Vector3();
function crosses(a: Triangle, b: Triangle): boolean {
  const ring = [a.a, a.b, a.c];
  return ring.some((from, i) => {
    way.copy(ring[(i + 1) % 3]!).sub(from);
    const long = way.length();
    const hit = new Ray(from, way.clone().divideScalar(long || 1)).intersectTriangle(b.a, b.b, b.c, false, spot);
    return !!hit && hit.distanceTo(from) <= long;
  });
}
/** Whether two parts meet, or come as near to each other as `gap`. */
export function touch(a: Surface, b: Surface, gap: number): boolean {
  const near = a.box.clone().expandByScalar(gap).intersect(b.box.clone().expandByScalar(gap));
  if (near.isEmpty()) return false;
  const [p, q] = [trianglesNear(a, near), trianglesNear(b, near)];
  if (p.length * q.length > MOST_PAIRS) return true;
  const beside = (t: Triangle, u: Triangle) => [t.a, t.b, t.c].some((v) => u.closestPointToPoint(v, spot).distanceTo(v) <= gap);
  return p.some((t) => q.some((u) => crosses(t, u) || crosses(u, t) || beside(t, u) || beside(u, t)));
}
/** Whether a place is inside a closed surface: a line from there leaves it once more than it comes in. */
export function holds({ corners, triangles, box }: Surface, at: Vector3): boolean {
  if (!box.containsPoint(at)) return false;
  // Slanted, so that it does not run along the edges of upright shapes.
  const ray = new Ray(at, new Vector3(0.5377, 0.7113, 0.4521).normalize());
  return triangles.filter(([a, b, c]) => ray.intersectTriangle(corners[a]!, corners[b]!, corners[c]!, false, spot)).length % 2 === 1;
}

export interface Found {
  /** The room that the whole thing takes up. */
  box: Box3;
  parts: { node: SceneNode; measured: Measured }[];
  /** What looks wrong, in words. */
  faults: string[];
  /** Parts that nothing connects to the largest group of parts that touch. */
  loose: string[];
  /** Parts that lie wholly inside another one. */
  hidden: string[];
}

const nameOf = (n: SceneNode): string => `"${n.name || n.id}"`;
const short = (n: number): string => String(Math.round(n * 1000) / 1000);

/** Looks at a thing and everything inside it. */
export function inspect(scene: Scene, id: string, modelOf: (asset: string) => Object3D | undefined): Found {
  const inside = withDescendants(scene, id);
  const parts = scene.nodes.filter((n) => inside.has(n.id) && n.visible !== false).flatMap((node) => {
    const surface = surfaceOf(scene, node, modelOf);
    return surface ? [{ node, measured: measure(surface) }] : [];
  });
  const box = parts.reduce((all, p) => all.union(p.measured.surface.box), new Box3());
  const found: Found = { box, parts, faults: [], loose: [], hidden: [] };
  if (!parts.length) { found.faults.push('It has no parts that can be seen.'); return found; }
  const gap = box.getSize(new Vector3()).length() * 0.002;

  // Parts that touch, as groups.
  const group = parts.map((_, i) => i);
  const top = (i: number): number => (group[i] === i ? i : (group[i] = top(group[i]!)));
  parts.forEach((a, i) => parts.slice(0, i).forEach((b, j) => {
    const [p, q] = [a.measured, b.measured];
    if (top(i) === top(j) && !p.surface.box.intersectsBox(q.surface.box)) return;
    if (touch(p.surface, q.surface, gap)) { group[top(i)] = top(j); return; }
    for (const [small, large, part, around] of [[p, q, a, b], [q, p, b, a]] as const) {
      if (large.open || !holds(large.surface, small.surface.corners[0]!)) continue;
      group[top(i)] = top(j);
      if ((around.node.shape?.opacity ?? 1) < 0.95) return; // It can be seen through the glass.
      found.hidden.push(part.node.id);
      found.faults.push(`${nameOf(part.node)} lies wholly inside ${nameOf(around.node)}, so nobody can see it.`);
      return;
    }
  }));
  const sizes = new Map<number, number>();
  parts.forEach((_, i) => sizes.set(top(i), (sizes.get(top(i)) ?? 0) + 1));
  const main = [...sizes].sort((a, b) => b[1] - a[1])[0]![0];
  parts.forEach(({ node, measured }, i) => {
    if (top(i) === main) return;
    found.loose.push(node.id);
    const away = Math.min(...parts.filter((_, j) => top(j) === main).map((p) => apart(p.measured.surface.box, measured.surface.box)));
    found.faults.push(`${nameOf(node)} does not touch the rest${away > gap ? `. It is at least ${short(away)} away` : ''}.`);
  });
  for (const { node, measured } of parts) if (measured.open && node.shape?.type !== 'plane') found.faults.push(`${nameOf(node)} has ${measured.open} open edges: a face is missing in its surface.`);
  const low = box.min.y;
  if (Math.abs(low) > Math.max(gap, 0.002)) found.faults.push(low > 0 ? `Its lowest point is ${short(low)} above the ground.` : `It reaches ${short(-low)} below the ground.`);
  return found;
}
function apart(a: Box3, b: Box3): number {
  const gaps = (['x', 'y', 'z'] as const).map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k]));
  return Math.hypot(...gaps);
}
