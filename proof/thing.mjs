// What the checks of the proof see: the scene in numbers. They never see what was said.

/** Runs in the page. Everything about one thing and what is inside it, with its triangles, in the scene's units. */
export function surveyed(id) {
  const { store, measuring: { inspect, measure, surfaceOf } } = window.veyraEditor, { scene } = store.state;
  const modelOf = (asset) => store.models.get(asset)?.root;
  const above = (n) => (n.id === id || !n.parent ? [] : [...above(scene.nodes.find((m) => m.id === n.parent)), n]);
  const inside = scene.nodes.filter((n) => { for (let m = n; m; m = scene.nodes.find((x) => x.id === m.parent)) if (m.id === id) return true; return false; });
  if (!inside.length) return null;
  const { loose, hidden, faults } = inspect(scene, id, modelOf);
  const parts = inside.filter((n) => n.visible !== false).flatMap((node) => {
    const surface = surfaceOf(scene, node, modelOf);
    if (!surface) return [];
    const { open, volume } = measure(surface), look = node.shape ?? store.lookOf(node), colors = new Set(look ? [look.color] : []);
    for (const c of node.shape?.mesh?.paint ?? []) if (c) colors.add(c);
    if (!node.shape) modelOf(node.asset)?.traverse((o) => { for (const m of [o.material ?? []].flat()) if (m.color) colors.add(`#${m.color.getHexString()}`); });
    return [{
      id: node.id, name: node.name ?? '', path: above(node).map((n) => ({ id: n.id, name: n.name ?? '' })), type: node.shape?.type ?? null, metalness: look?.metalness ?? 0, opacity: look?.opacity ?? 1,
      colors: [...colors], open, volume, corners: surface.corners.map((c) => c.toArray()), triangles: surface.triangles,
    }];
  });
  return { id, name: inside.find((n) => n.id === id)?.name ?? '', nodes: inside.map(({ id, name, parent, kind, light, position, rotation, scale }) => ({ id, name, parent, kind, light, position, rotation, scale })), parts, loose, hidden, faults };
}

const minus = (a, b) => a.map((v, i) => v - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A box around corners. */
export function boxOf(corners) {
  const min = [0, 1, 2].map((a) => Math.min(...corners.map((c) => c[a]))), max = [0, 1, 2].map((a) => Math.max(...corners.map((c) => c[a])));
  return { min, max, size: minus(max, min), middle: min.map((v, a) => (v + max[a]) / 2) };
}
/** How often a line from a place meets the surface of a part. */
export function crossings({ corners, triangles }, from, way) {
  let n = 0;
  for (const [a, b, c] of triangles) {
    const p = corners[a], e = minus(corners[b], p), f = minus(corners[c], p), h = cross(way, f), det = dot(e, h);
    if (Math.abs(det) < 1e-14) continue;
    const s = minus(from, p), u = dot(s, h) / det, q = cross(s, e), v = dot(way, q) / det;
    if (u >= 0 && v >= 0 && u + v <= 1 && dot(f, q) / det > 1e-9) n++;
  }
  return n;
}

/** One thing as the checks ask about it. */
export class Thing {
  constructor(seen) {
    Object.assign(this, seen);
    for (const p of this.parts) Object.assign(p, boxOf(p.corners));
    if (this.parts.length) Object.assign(this, boxOf(this.parts.flatMap((p) => [p.min, p.max])));
  }
  /** Parts that are called something, or are in a group that is. */
  called(word) { return this.parts.filter((p) => p.path.some((n) => word.test(n.name))); }
  /** Several parts as one. */
  room(parts) { return parts.length ? { ...boxOf(parts.flatMap((p) => [p.min, p.max])), volume: parts.reduce((sum, p) => sum + p.volume, 0) } : null; }
  /** Whether there is material at a place. */
  solid(at, parts = this.parts) { return parts.some((p) => p.min.every((v, a) => v <= at[a] && at[a] <= p.max[a]) && crossings(p, at, [0.5377, 0.7113, 0.4521]) % 2 === 1); }
  /** What works in some way: the thing itself or something in it. */
  works(is) { return this.nodes.filter((n) => n.kind?.is === is); }
  get lights() { return this.nodes.filter((n) => n.light); }
  /** Parts that were not there before. */
  since(before) { const known = new Set(before.parts.map((p) => p.id)); return this.parts.filter((p) => !known.has(p.id)); }
}
