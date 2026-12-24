// Runs in the page: edits shapes through the host in engine/host and checks what it draws.
import { startEngine } from '/host/engine.js';

let started;
window.ready = new Promise((done) => (started = done));
const engine = await startEngine({ url: '/', worker: '/host/worker.js', session: '/host/engine_session.py' });
await engine.edit('bpy.ops.wm.read_factory_settings(use_empty=True)');

/** Every triangle as text, sorted, so that order and places don't matter. */
const triangles = ({ positions, normals, uvs }, material) => {
  const lines = [];
  for (let t = 0; t < positions.length / 9; t++) {
    const p = positions.subarray(t * 9, t * 9 + 9);
    if (p.every((v) => v === 0)) continue;
    lines.push([material(t), ...p, ...normals.subarray(t * 9, t * 9 + 9), ...(uvs ? uvs.subarray(t * 6, t * 6 + 6) : [])].map((v) => v + 0).join());
  }
  return lines.sort();
};

/** Compares the shape made of all changes so far with a fresh copy, read in another way. */
async function sameAsFresh(name) {
  const drawn = engine.shapes.get(name);
  const fresh = await engine.whole(name);
  const inRange = (ranges) => (t) => ranges.find((r) => t >= r.start && t < r.start + r.count)?.material;
  const cut = (array, floats) => array?.subarray(0, drawn.size * floats);
  const have = triangles(
    { positions: cut(drawn.positions, 9), normals: cut(drawn.normals, 9), uvs: cut(drawn.uvs, 6) },
    inRange(drawn.ranges),
  );
  const want = triangles(fresh, inRange(fresh.groups.map(([material, start, count]) => ({ material, start: start / 3, count: count / 3 }))));
  if (have.length !== want.length) return `${have.length} triangles instead of ${want.length}`;
  const wrong = have.findIndex((line, i) => line !== want[i]);
  return wrong === -1 ? null : `triangle ${wrong} is ${have[wrong]} instead of ${want[wrong]}`;
}

const sent = (written) => written.written.reduce((sum, range) => sum + range.count, 0);
const HEAD = 'import bmesh, random\n';
const inMesh = (name, body) => `${HEAD}o = bpy.data.objects[${JSON.stringify(name)}]
if o.mode != "OBJECT": bpy.ops.object.mode_set(mode="OBJECT")
bm = bmesh.new(); bm.from_mesh(o.data)
for part in (bm.verts, bm.edges, bm.faces): part.ensure_lookup_table()
${body}
bm.to_mesh(o.data); bm.free(); o.data.update()`;

/** Edits of every kind, in a random but repeatable order, each checked against a fresh copy. */
window.wander = async (steps, seed) => {
  await engine.edit(`${HEAD}random.seed(${seed})
bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16); o = bpy.context.object; o.name = "Wander"
for i in range(3): o.data.materials.append(bpy.data.materials.new(f"M{i}"))`);
  const kinds = {
    move: inMesh('Wander', 'for v in random.sample(bm.verts[:], min(3, len(bm.verts))): v.co *= random.uniform(.8, 1.2)'),
    extrude: inMesh('Wander', `f = random.choice(bm.faces); r = bmesh.ops.extrude_face_region(bm, geom=[f])
bmesh.ops.translate(bm, verts=[v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)], vec=f.normal * .2)`),
    bevel: inMesh('Wander', 'bmesh.ops.bevel(bm, geom=[random.choice(bm.edges)], offset=.01, segments=2, affect="EDGES")'),
    remove: inMesh('Wander', 'if len(bm.faces) > 60: bmesh.ops.delete(bm, geom=random.sample(bm.faces[:], 8), context="FACES")'),
    paint: inMesh('Wander', 'for f in random.sample(bm.faces[:], 6): f.material_index = random.randrange(3)'),
    smooth: inMesh('Wander', 'for f in random.sample(bm.faces[:], 6): f.smooth = not f.smooth'),
    texture: inMesh('Wander', `layer = bm.loops.layers.uv.verify()
for f in random.sample(bm.faces[:], 6):
  for l in f.loops: l[layer].uv = (random.random(), random.random())`),
    shuffle: inMesh('Wander', `order = list(range(len(bm.faces))); random.shuffle(order)
for f, i in zip(bm.faces, order): f.index = i
bm.faces.sort()`),
    modifier: `import random
o = bpy.data.objects["Wander"]
if o.modifiers: o.modifiers.clear()
else: o.modifiers.new("M", random.choice(["SUBSURF", "SOLIDIFY", "MIRROR"]))`,
    everything: inMesh('Wander', 'for v in bm.verts: v.co.z += .1'),
    nothing: 'result = 1',
    // Two shapes change names, without a change to either shape.
    swap: `a = bpy.data.objects["Wander"]
if a.mode != "OBJECT": bpy.ops.object.mode_set(mode="OBJECT")
b = bpy.data.objects.get("Other")
if not b:
  b = bpy.data.objects.new("Other", bpy.data.meshes.new("Other")); bpy.context.collection.objects.link(b)
  bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1); bm.to_mesh(b.data)
  for i in range(3): b.data.materials.append(bpy.data.materials[f"M{i}"])
a.name = "Third"; b.name = "Wander"; a.name = "Other"`.replace(/^/, HEAD),
    undo: `${HEAD}if bpy.context.mode != "OBJECT": bpy.ops.object.mode_set(mode="OBJECT")
bpy.context.view_layer.objects.active = bpy.data.objects["Wander"]
bpy.ops.ed.undo_push(message="before")
o = bpy.data.objects["Wander"]
for v in o.data.vertices: v.co.x *= 1.1
o.data.update(); bpy.context.view_layer.update()
bpy.ops.ed.undo_push(message="after")
bpy.ops.ed.undo()`,
    editMode: `${HEAD}o = bpy.data.objects["Wander"]; bpy.context.view_layer.objects.active = o
bpy.ops.object.mode_set(mode="EDIT" if o.mode == "OBJECT" else "OBJECT")
if o.mode == "EDIT":
  bm = bmesh.from_edit_mesh(o.data); bm.verts.ensure_lookup_table(); bm.verts[0].co *= 1.05; bmesh.update_edit_mesh(o.data)`,
  };
  const names = Object.keys(kinds);
  const problems = [];
  let random = seed;
  for (let step = 0; step < steps; step++) {
    random = (random * 48271) % 2147483647;
    const kind = names[step < names.length ? step : random % names.length];
    const { written } = await engine.edit(kinds[kind]);
    if (kind === 'nothing' && Object.keys(written).length) problems.push(`step ${step}: an edit of nothing sent ${Object.keys(written)}`);
    const wrong = await sameAsFresh('Wander');
    if (wrong) {
      problems.push(`step ${step}, ${kind}: ${wrong}`);
      break;
    }
  }
  return problems;
};

/** Bevels one edge of a sheet of 50,176 faces again and again, like the trial did. */
window.bevels = async (editMode) => {
  await engine.edit(`${HEAD}if bpy.context.mode != "OBJECT": bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.select_all(action="DESELECT")
if "Big" in bpy.data.objects: bpy.data.objects.remove(bpy.data.objects["Big"])
bpy.ops.mesh.primitive_grid_add(x_subdivisions=224, y_subdivisions=224, size=4); bpy.context.object.name = "Big"
if ${editMode ? 'True' : 'False'}: bpy.ops.object.mode_set(mode="EDIT")`);
  const open = editMode ? 'bm = bmesh.from_edit_mesh(o.data)' : 'bm = bmesh.new(); bm.from_mesh(o.data)';
  const close = editMode ? 'bmesh.update_edit_mesh(o.data)' : 'bm.to_mesh(o.data); bm.free(); o.data.update()';
  const rounds = [];
  for (let i = 0; i < 9; i++) {
    const began = performance.now();
    // The number is known, as it is when a person clicks an edge.
    const { result, written } = await engine.edit(`import bmesh, time
t = time.perf_counter(); o = bpy.data.objects["Big"]; ${open}
bm.edges.ensure_lookup_table()
r = bmesh.ops.bevel(bm, geom=[bm.edges[${20000 + i * 97}]], offset=.002, segments=1, affect="EDGES")
${close}
result = [round((time.perf_counter() - t) * 1000), len(o.data.polygons) if not ${editMode ? 'True' : 'False'} else len(bm.faces)]`);
    rounds.push({ ms: Math.round(performance.now() - began), inBlender: result[0], faces: result[1], sent: sent(written.Big), whole: written.Big.whole });
  }
  return { rounds, wrong: await sameAsFresh('Big') };
};

/** The face that is drawn at a place is the face that Blender has there. */
window.pick = async () => {
  const problems = [];
  const shape = engine.shapes.get('Big');
  for (const place of [0, 5000, shape.triangles - 10]) {
    const face = await engine.faceAt('Big', place);
    const p = shape.positions.subarray(place * 9, place * 9 + 9);
    const middle = [0, 1, 2].map((axis) => (p[axis] + p[axis + 3] + p[axis + 6]) / 3);
    if (!middle.every(Number.isFinite)) throw new Error(`place ${place} of ${shape.size}, ${shape.triangles}: ${[...p]}`);
    const { result } = await engine.edit(`from mathutils.geometry import intersect_point_tri
o = bpy.data.objects["Big"].evaluated_get(bpy.context.evaluated_depsgraph_get()); m = o.to_mesh()
f = m.polygons[${face}]; p = (${middle[0]}, ${-middle[2]}, ${middle[1]})
xs = [m.vertices[v].co for v in f.vertices]
result = all(min(c[i] for c in xs) - 1e-5 <= p[i] <= max(c[i] for c in xs) + 1e-5 for i in range(3)); o.to_mesh_clear()`);
    if (!result) problems.push(`place ${place} is not on face ${face}`);
  }
  if ((await engine.faceAt('Big', shape.size + 1000)) !== -1) problems.push('a place outside the shape has a face');
  return problems;
};

/** Undo, redo and a saved file keep what is stored on every one of many shapes. */
window.undo = async () => {
  const { result } = await engine.edit(`import bmesh
bpy.ops.wm.read_factory_settings(use_empty=True)
for i in range(300):
  bpy.ops.mesh.primitive_uv_sphere_add(segments=6, ring_count=4); o = bpy.context.object; o.name = f"S{i:03}"
  c = o.data.attributes.new("tint", "FLOAT_COLOR", "POINT"); c.data[3].color = (.5, .25, .125, 1)
  if i % 2:
    bm = bmesh.new(); bm.from_mesh(o.data); bm.to_mesh(o.data); bm.free()  # Other layers come first now.
def state(): return {o.name: [round(sum(sum(d.uv) for d in o.data.uv_layers[0].data), 3), round(sum(sum(d.color) for d in o.data.attributes["tint"].data), 3), round(sum(v.co.x for v in o.data.vertices), 3)] for o in bpy.data.objects}
def move():
  for o in bpy.data.objects: o.data.vertices[0].co.x += 1; o.data.update()
  bpy.context.view_layer.update()
bpy.ops.ed.undo_push(message="before"); before = state()
move(); bpy.ops.ed.undo_push(message="after"); after = state()
def wrong(when, want):
  have = state(); return [f"{when}: {n} has {have.get(n)} instead of {want[n]}" for n in want if have.get(n) != want[n]]
result = [] if before != after else ["the edit changed nothing"]
bpy.ops.ed.undo(); result += wrong("undo", before)
bpy.ops.ed.redo(); result += wrong("redo", after)
bpy.ops.wm.save_as_mainfile(filepath="/tmp/many.blend"); bpy.ops.wm.open_mainfile(filepath="/tmp/many.blend"); result += wrong("saved file", after)`);
  return result;
};

/** More threads than the engine starts with. They can only begin while the worker is free to make them. */
window.threads = async () => {
  const answer = engine.edit(`import numpy, threading
done = []; barrier = threading.Barrier(12, timeout=20)
def work(): barrier.wait(); done.append(int(numpy.arange(10).sum()))
threads = [threading.Thread(target=work) for _ in range(12)]
for t in threads: t.start()
for t in threads: t.join()
result = done`);
  const { result } = await Promise.race([answer, new Promise((late) => setTimeout(() => late({ result: 'no answer in 30 seconds' }), 30_000))]);
  return String(result) === Array(12).fill(45).join() ? [] : [String(result)];
};

window.failures = async () => {
  const problems = [];
  const message = await engine.edit('raise ValueError("no such edge")').then(() => 'no error', (e) => e.message);
  if (message !== 'ValueError: no such edge') problems.push(`a failing edit says: ${message}`);
  if ((await engine.edit('result = 2 + 2')).result !== 4) problems.push('the engine does not go on after a failing edit');
  const file = await engine.save();
  const before = engine.shapes.get('Wander').triangles;
  await engine.open(file);
  if (engine.shapes.get('Wander')?.triangles !== before) problems.push('a saved file opens with another shape');
  const wrong = await sameAsFresh('Wander');
  if (wrong) problems.push(`after opening a file: ${wrong}`);
  return problems;
};
started();
