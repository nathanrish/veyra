"""The studio's tools on one shape, by name. A request is data and never code; see specs/phase-15.

A shape at one moment has a key that the studio gives it. Every request names the key it starts from, so
undoing needs nothing here: the studio goes on from an older key. The shapes of the last keys are kept.

Places, directions and sizes come and go in the studio's axes, where Y is up. Blender's Z is up.
"""

import json
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

OUT = "/veyra/out.bin"
SOURCE = "/veyra/source.blend"
KEPT = 16
SMOOTH = math.radians(35)  # Faces that meet more gently look like one curved surface, as on the studio's own shapes.
SURFACE = {"color": "#cccccc", "opacity": 1, "roughness": 0.55, "metalness": 0, "glow": 0}
TO_BLENDER = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
TO_STUDIO = TO_BLENDER.transposed()
# Blender only copies numbers in one go when their type has the same letter. In the browser, int32 has another one.
INT, FLOAT = np.intc, np.float32

shapes = {}


class Cannot(Exception):
    """Why something cannot be done, in words for the author."""


class Lost(Exception):
    """The described part is not there, or several fit equally well."""

    def __init__(self, why, maybe):
        super().__init__(why)
        self.answer = {"why": why, "maybe": [int(i) for i in maybe]}


# Keeping shapes


def keep(key, mesh):
    old = shapes.pop(key, None)
    if old and old != mesh:
        bpy.data.meshes.remove(old)
    shapes[key] = mesh
    while len(shapes) > KEPT:
        bpy.data.meshes.remove(shapes.pop(next(iter(shapes))))


def shape(key):
    if key not in shapes:
        raise Cannot(f"unknown {key}")
    shapes[key] = shapes.pop(key)  # The last one used goes last.
    return shapes[key]


def holder(mesh):
    """The object that modifiers work on."""
    thing = bpy.data.objects.get("Veyra")
    if not thing:
        thing = bpy.data.objects.new("Veyra", mesh)
        bpy.context.scene.collection.objects.link(thing)
    thing.modifiers.clear()
    thing.data = mesh
    return thing


# Surfaces


def linear(color):
    parts = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts]


def material(look):
    """Materials are never changed, because the shapes of several moments share them."""
    text = json.dumps(look, sort_keys=True)
    for known in bpy.data.materials:
        if known.get("veyra") == text:
            return known
    made = bpy.data.materials.new("Surface")
    made["veyra"] = text
    made.use_nodes = True
    color = [*linear(look["color"]), 1]
    made.diffuse_color = color
    inputs = next(n for n in made.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs
    inputs["Base Color"].default_value = color
    inputs["Roughness"].default_value = look["roughness"]
    inputs["Metallic"].default_value = look["metalness"]
    inputs["Alpha"].default_value = look["opacity"]
    inputs["Emission Color"].default_value = color
    inputs["Emission Strength"].default_value = look["glow"]
    return made


def looks_of(mesh):
    return [{**SURFACE, **json.loads(m.get("veyra", "{}"))} if m else dict(SURFACE) for m in mesh.materials] or [dict(SURFACE)]


def attribute(mesh, name, size, kind=INT):
    """All values of one kind that a mesh stores. Going through its faces or edges instead is a hundred times slower."""
    found = np.zeros(size, dtype=kind)
    if name in mesh.attributes:
        mesh.attributes[name].data.foreach_get("vector" if kind is FLOAT else "value", found)
    return found


def materials_of_faces(mesh):
    return attribute(mesh, "material_index", len(mesh.polygons))


def set_looks(mesh, looks, slots):
    """Gives each face the look at its slot. The first look is that of the whole shape and always stays."""
    texts = [json.dumps(look, sort_keys=True) for look in looks]
    used = [0, *sorted(set(np.unique(slots).tolist()) - {0})]
    order, place = [], {}
    for slot in used:
        same = next((i for i, other in enumerate(order) if i and slot and texts[other] == texts[slot]), None)
        place[slot] = len(order) if same is None else same
        if same is None:
            order.append(slot)
    now = np.zeros(max(used) + 1, dtype=INT)
    for slot, at in place.items():
        now[slot] = at
    mesh.materials.clear()
    for slot in order:
        mesh.materials.append(material(looks[slot]))
    if "material_index" not in mesh.attributes:
        mesh.attributes.new("material_index", "INT", "FACE")
    mesh.attributes["material_index"].data.foreach_set("value", now[slots])
    mesh.update()


def dress(mesh, picked, change):
    """Changes the surface of some faces, or of the whole shape when `picked` is None."""
    looks, slots = looks_of(mesh), materials_of_faces(mesh)
    if picked is None:
        # Faces with a colour of their own keep it, and share everything else with the whole.
        rest = {k: v for k, v in change.items() if k != "color"}
        looks = [{**look, **(rest if i else change)} for i, look in enumerate(looks)]
    elif change is None:
        slots[picked] = 0
    else:
        for slot in np.unique(slots[picked]).tolist():
            looks.append({**looks[slot], **change})
            slots[picked[slots[picked] == slot]] = len(looks) - 1
    set_looks(mesh, looks, slots)


# Finding described parts


def corners_of(mesh):
    return attribute(mesh, "position", len(mesh.vertices) * 3, FLOAT).reshape(-1, 3)


def starts_of(mesh):
    found = np.empty(len(mesh.polygons), dtype=INT)
    mesh.polygons.foreach_get("loop_start", found)
    return found


def places(mesh, mode):
    """Where each part is and which way it looks, in the studio's axes."""
    corners = corners_of(mesh)
    if mode == "corner":
        at, out = corners, None
    elif mode == "edge":
        ends = attribute(mesh, ".edge_verts", len(mesh.edges) * 2).reshape(-1, 2)
        a, b = corners[ends[:, 0]], corners[ends[:, 1]]
        at, out = (a + b) / 2, b - a
        out = out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)
    else:
        starts, loops = starts_of(mesh), attribute(mesh, ".corner_vert", len(mesh.loops))
        sides = np.diff(starts, append=len(loops))
        at = np.add.reduceat(corners[loops], starts) / sides[:, None]
        out = np.empty(len(starts) * 3, dtype=FLOAT)
        mesh.polygon_normals.foreach_get("vector", out)
        out = out.reshape(-1, 3)
    turn = np.array(TO_STUDIO, dtype=FLOAT).T
    return at @ turn, None if out is None else out @ turn


def find(mesh, target, hint):
    """The numbers of the described parts, or None for every part."""
    if target.get("all"):
        return None
    mode, parts = target["mode"], np.array(target["parts"], dtype=FLOAT).reshape(-1, 3 if target["mode"] == "corner" else 6)
    at, out = places(mesh, mode)

    def alike(numbers, wanted):
        if out is None:
            return np.ones(len(numbers), dtype=bool)
        toward = (out[numbers] * wanted[..., 3:]).sum(axis=1)
        return (np.abs(toward) if mode == "edge" else toward) > 0.9

    size = float(np.linalg.norm(at.max(axis=0) - at.min(axis=0))) or 1
    exact = 2e-5 + 1e-6 * size
    # Numbers only hold for one run of the engine, so they are believed when what they name fits the description.
    if hint and len(hint) == len(parts) and max(hint) < len(at):
        numbers = np.array(hint, dtype=np.int64)
        if (np.linalg.norm(at[numbers] - parts[:, :3], axis=1) < exact).all() and alike(numbers, parts).all():
            return np.unique(numbers)
    found, everything = [], np.arange(len(at))
    for part in parts:
        away = np.linalg.norm(at - part[:3], axis=1)
        away[~alike(everything, part)] = np.inf
        nearest = np.argsort(away)[:3] if len(at) < 4 else np.argpartition(away, 2)[:3]
        nearest = nearest[np.argsort(away[nearest])]
        near = away[nearest]
        near_enough = [int(i) for i, d in zip(nearest, near) if np.isfinite(d)]
        if not near_enough or near[0] > 0.05 * size:
            raise Lost("gone", near_enough)
        if len(near_enough) > 1 and near[0] > exact and near[0] > near[1] * 0.5:
            raise Lost("unclear", near_enough)
        found.append(near_enough[0])
    return np.unique(np.array(found, dtype=np.int64))


class Chosen:
    """The chosen parts of a shape that is open for work."""

    def __init__(self, bm, mode, numbers):
        self.mode, self.all = mode, numbers is None
        items = {"face": bm.faces, "edge": bm.edges, "corner": bm.verts}[mode]
        items.ensure_lookup_table()
        self.parts = items[:] if self.all else [items[i] for i in numbers]

    def corners(self):
        return self.parts if self.mode == "corner" else list({v: None for part in self.parts for v in part.verts})

    def faces(self):
        if self.mode == "face":
            return self.parts
        corners = set(self.corners())
        return [f for f in {f: None for v in corners for f in v.link_faces} if all(v in corners for v in f.verts)]

    def edges(self):
        if self.mode == "edge":
            return self.parts
        if self.mode == "face":
            return list({e: None for f in self.parts for e in f.edges})
        corners = set(self.parts)
        return [e for e in {e: None for v in self.parts for e in v.link_edges} if all(v in corners for v in e.verts)]


# Tools. Each answers with the faces to go on with.


def extrude(bm, chosen, work):
    faces = chosen.faces()
    if not faces:
        raise Cannot("Choose a face first.")
    made = bmesh.ops.extrude_face_region(bm, geom=faces)["geom"]
    top = [g for g in made if isinstance(g, bmesh.types.BMFace)]
    # Blender keeps the old faces of a sheet that is pulled out whole.
    left = [f for f in faces if f.is_valid and f not in set(top)]
    if left:
        bmesh.ops.delete(bm, geom=left, context="FACES_ONLY")
    bm.normal_update()
    inside, moves = set(top), []
    for v in (g for g in made if isinstance(g, bmesh.types.BMVert)):
        normals = [f.normal for f in v.link_faces if f in inside]
        way = sum(normals, Vector()).normalized()
        lean = sum(n.dot(way) for n in normals) / max(len(normals), 1)
        moves.append((v, way * (work["amount"] / max(lean, 0.4))))
    for v, by in moves:
        v.co += by
    return top


def room(face):
    """How far the sides of a face can move in before one of them is gone."""
    most = math.inf
    corners = [loop.calc_angle() if loop.is_convex else 2 * math.pi - loop.calc_angle() for loop in face.loops]
    for i, loop in enumerate(face.loops):
        shorter = sum(1 / math.tan(max(corners[j], 1e-3) / 2) for j in (i, (i + 1) % len(corners)))
        if shorter > 1e-9:
            most = min(most, loop.edge.calc_length() / shorter)
    return most


def inset(bm, chosen, work):
    faces = chosen.faces()
    if not faces:
        raise Cannot("Choose a face first.")
    most = min(room(f) for f in faces)
    amount = work["amount"] if work["amount"] < most else most * 0.95
    if amount < 1e-6:
        raise Cannot("There is no room for that here.")
    bmesh.ops.inset_individual(bm, faces=faces, thickness=amount, use_even_offset=True)
    return faces


def bevel(bm, chosen, work):
    edges = [e for e in chosen.edges() if e.is_manifold]
    if not edges:
        raise Cannot("An edge beside a hole cannot be bevelled." if chosen.parts else "Choose an edge first.")
    made = bmesh.ops.bevel(bm, geom=edges, offset=work["amount"], offset_type="OFFSET", affect="EDGES", profile=0.5,
                           segments=3 if work["do"] == "round" else 1, clamp_overlap=True, material=-1)
    return made["faces"]


def delete(bm, chosen, work):
    faces = chosen.faces()
    if not faces:
        raise Cannot("Choose a face first.")
    if len(faces) == len(bm.faces):
        raise Cannot("A shape needs at least one face. Delete the whole object instead.")
    bmesh.ops.delete(bm, geom=faces, context="FACES")
    return []


def fill(bm, chosen, work):
    rim = {e for e in bm.edges if e.is_boundary}
    if not chosen.all:
        reach, waiting = set(), [e for v in chosen.corners() for e in v.link_edges if e in rim]
        while waiting:
            edge = waiting.pop()
            if edge not in reach:
                reach.add(edge)
                waiting += [e for v in edge.verts for e in v.link_edges if e in rim]
        rim = reach
    made = bmesh.ops.holes_fill(bm, edges=list(rim), sides=0)["faces"] if rim else []
    if not made:
        raise Cannot("There is no hole here to fill.")
    return made


def move(bm, chosen, work):
    corners, within = chosen.corners(), Matrix.Diagonal(work.get("within", (1, 1, 1)))
    # As people see it: the shape has its size already, and this adds the size of what is around it.
    seen = within @ TO_STUDIO
    middle = seen @ (sum((v.co for v in corners), Vector()) / max(len(corners), 1))
    change = Matrix.Identity(3)
    if "turn" in work:
        change = Matrix.Rotation(math.radians(work["turn"]["degrees"]), 3, Vector(work["turn"]["around"]))
    if "size" in work:
        size = Matrix.Diagonal(work["size"]["by"])
        if "along" in work["size"]:
            x, y, z, w = work["size"]["along"]
            along = Quaternion((w, x, y, z)).to_matrix()
            size = along @ size @ along.transposed()
        change = size @ change
    to = Matrix.Translation(middle + Vector(work.get("by", (0, 0, 0)))) @ change.to_4x4() @ Matrix.Translation(-middle)
    back = seen.inverted()
    bmesh.ops.transform(bm, matrix=back.to_4x4() @ to @ seen.to_4x4(), space=Matrix.Identity(4), verts=corners)
    return chosen.parts if chosen.mode == "face" else []


ON_PARTS = {"extrude": extrude, "inset": inset, "bevel": bevel, "round": bevel, "delete": delete, "fill": fill, "move": move}


def whole(mesh, work):
    """Tools that rebuild the whole shape."""
    thing = holder(mesh)
    if work["do"] == "simplify":
        thing.modifiers.new("Simplify", "DECIMATE").ratio = work["share"]
    else:
        tool = thing.modifiers.new("Smooth", "SUBSURF")
        tool.levels = 1
        tool.subdivision_type = "SIMPLE" if work["do"] == "divide" else "CATMULL_CLARK"
    bpy.context.view_layer.update()
    return bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))


def cutter(kind, position, rotation, scale):
    """A box, cylinder or ball that is taken away, with a round one finer than the studio draws its own."""
    bm = bmesh.new()
    if kind == "box":
        bmesh.ops.create_cube(bm, size=1)
    elif kind == "cylinder":
        bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=0.5, radius2=0.5, depth=1)
    else:
        bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=0.5)
    turn = Matrix.Identity(3)
    for degrees, axis in zip(rotation, "XYZ"):
        turn = turn @ Matrix.Rotation(math.radians(degrees), 3, axis)
    into = TO_BLENDER @ turn @ Matrix.Diagonal(scale) @ TO_STUDIO
    bm.transform(Matrix.Translation(TO_BLENDER @ Vector(position)) @ into.to_4x4())
    mesh = bpy.data.meshes.new("Cutter")
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def content(mesh):
    """How much a shape holds, and how many of its edges are open."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    found = bm.calc_volume(signed=False), sum(1 for e in bm.edges if not e.is_manifold)
    bm.free()
    return found


def cut(mesh, work, scale):
    """Takes a simple shape out of this one. Places and sizes are as people see them, from the middle of the shape."""
    size = (TO_BLENDER @ Matrix.Diagonal([abs(v) or 1 for v in scale]) @ TO_STUDIO).to_4x4()
    seen, tool = mesh.copy(), cutter(work["with"]["type"], work["with"]["position"], work["with"]["rotation"], work["with"]["scale"])
    seen.transform(size)
    other = bpy.data.objects.new("Cutter", tool)
    bpy.context.scene.collection.objects.link(other)
    made = None
    try:
        before, open_edges = content(seen)
        if open_edges:
            raise Cannot("Only a closed shape can be cut. Fill the holes in its surface first.")
        thing = holder(seen)
        change = thing.modifiers.new("Cut", "BOOLEAN")
        change.object, change.operation, change.solver = other, "DIFFERENCE", "EXACT"
        bpy.context.view_layer.update()
        made = bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        if not made.polygons:
            raise Cannot("Nothing would be left of the shape.")
        after, open_edges = content(made)
        if before - after < before * 1e-5:
            raise Cannot("The cut does not touch the shape.")
        if open_edges:
            raise Cannot("This cut would leave the surface open. Move it a little, so that no sides lie exactly on each other.")
        made.transform(size.inverted())
        return made
    except BaseException:
        if made:
            bpy.data.meshes.remove(made)
        raise
    finally:
        holder(mesh)
        bpy.data.objects.remove(other)
        bpy.data.meshes.remove(tool)
        bpy.data.meshes.remove(seen)


# Requests


def triangles(mesh):
    return len(mesh.loops) - 2 * len(mesh.polygons)


def within_limit(count, most):
    if count > most:
        raise Cannot(json.dumps({"triangles": count, "most": most}))


def finish(key, mesh, most):
    if not mesh.polygons:
        raise Cannot("Nothing would be left of the shape.")
    within_limit(triangles(mesh), most)
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=SMOOTH)
    mesh.update()
    keep(key, mesh)


def begin(key, corners, faces, paint, look, most):
    """Begins with one of the studio's own shapes."""
    mesh = bpy.data.meshes.new("Shape")
    mesh.from_pydata([TO_BLENDER @ Vector(c) for c in corners], [], faces)
    looks, slots = [{**SURFACE, **look}], np.zeros(len(faces), dtype=INT)
    for color in dict.fromkeys(c for c in paint or [] if c):
        looks.append({**looks[0], "color": color})
        slots[[i for i, c in enumerate(paint) if c == color]] = len(looks) - 1
    set_looks(mesh, looks, slots)
    finish(key, mesh, most)
    return {}


# Opening a large shape for work takes as long as the work. So the last one stays open, because the next step mostly goes on from it.
ready = {}


def opened(key, mesh):
    bm = ready.pop(key, None)
    if not bm:
        bm = bmesh.new()
        bm.from_mesh(mesh)
    return bm


def leave_open(key, bm):
    for old in ready.values():
        old.free()
    ready.clear()
    ready[key] = bm


def do(before, key, target, work, scale, most, hint=None):
    """Does one step and keeps the shape under a new key."""
    old = shape(before)
    if work["do"] in ("smooth", "divide", "simplify"):
        if work["do"] != "simplify":
            within_limit(len(old.loops) * 2, most)
        finish(key, whole(old, work), most)
        return {"faces": []}
    if work["do"] == "cut":
        finish(key, cut(old, work, scale), most)
        return {"faces": []}
    numbers = find(old, target, hint)
    mesh = old.copy()
    try:
        if work["do"] in ("paint", "look"):
            change = work.get("look") if work["do"] == "look" else work["color"] and {"color": work["color"]}
            if numbers is not None and target["mode"] != "face":
                raise Cannot("Only faces have a surface.")
            picked = np.arange(len(mesh.polygons)) if numbers is None and work["do"] == "paint" else numbers
            dress(mesh, picked, change)
            made = [] if numbers is None else numbers.tolist()
        else:
            # Worked on in the size people see, so that a width is the same in every direction.
            size = Matrix.Diagonal([abs(v) or 1 for v in scale])
            size = TO_BLENDER @ size @ TO_STUDIO
            bm = opened(before, mesh)
            resized = any(abs(v) != 1 for v in scale if v)
            if resized:
                bm.transform(size.to_4x4())
                bm.normal_update()
            try:
                faces = ON_PARTS[work["do"]](bm, Chosen(bm, target["mode"], numbers), work)
                bm.faces.index_update()
                made = [f.index for f in faces if f.is_valid]
                if resized:
                    bm.transform(size.inverted().to_4x4())
                bm.normal_update()
                bm.to_mesh(mesh)
            except BaseException:
                bm.free()
                raise
            leave_open(key, bm)
        finish(key, mesh, most)
    except BaseException:
        if mesh not in shapes.values():
            bpy.data.meshes.remove(mesh)
        raise
    return {"faces": made}


def look(key):
    """Writes a shape as arrays, for the page to draw and to choose parts of."""
    mesh = shape(key)
    count = triangles(mesh)

    def read(items, name, size, kind):
        found = np.empty(size, dtype=kind)
        items.foreach_get(name, found)
        return found

    def turned(found):
        found = found.reshape(-1, 3)
        return np.stack((found[:, 0], found[:, 2], -found[:, 1]), axis=1)

    mesh.calc_loop_triangles()
    arrays = {
        "corners": turned(corners_of(mesh)),
        "loops": attribute(mesh, ".corner_vert", len(mesh.loops)),
        "normals": turned(read(mesh.corner_normals, "vector", len(mesh.loops) * 3, FLOAT)),
        "starts": starts_of(mesh),
        "slots": materials_of_faces(mesh),
        "triangles": read(mesh.loop_triangles, "loops", count * 3, INT),
        "faces": read(mesh.loop_triangle_polygons, "value", count, INT),
        "edges": attribute(mesh, ".edge_verts", len(mesh.edges) * 2),
    }
    if mesh.uv_layers.active:
        arrays["uvs"] = read(mesh.uv_layers.active.uv, "vector", len(mesh.loops) * 2, FLOAT)
    with open(OUT, "wb") as file:
        for found in arrays.values():
            file.write(found.tobytes())
    return {"arrays": [[name, "f" if found.dtype == FLOAT else "i", found.size] for name, found in arrays.items()], "looks": looks_of(mesh)}


def save(key):
    """Writes the shape as a small .blend file, to go on from later."""
    mesh = shape(key)
    mesh.name = "Shape"
    if os.path.exists(SOURCE):
        os.unlink(SOURCE)
    bpy.data.libraries.write(SOURCE, {mesh}, fake_user=True, compress=True)
    return {}


def load(key):
    """Reads such a file. Only shapes and what they use are taken from it."""
    with bpy.data.libraries.load(SOURCE) as (there, here):
        here.meshes = there.meshes[:1]
    if not here.meshes or not here.meshes[0]:
        raise Cannot("The file holds no shape.")
    keep(key, here.meshes[0])
    return {}


CALLS = {"begin": begin, "do": do, "look": look, "save": save, "load": load}


def call(name, text):
    """Answers a request. What goes wrong for a reason that the author can understand is an answer too."""
    try:
        return CALLS[name](**json.loads(text))
    except Lost as problem:
        return {"lost": problem.answer}
    except Cannot as problem:
        text = str(problem)
        if text.startswith("unknown "):
            return {"unknown": text[8:]}
        return {"over": json.loads(text)} if text.startswith("{") else {"cannot": text}
