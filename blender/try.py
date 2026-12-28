# SPDX-License-Identifier: GPL-3.0-or-later
"""Uses the add-on's own code in real Blender, without its window, the way an artist would over a day.
Run by scripts/review-blender.mjs, which has a review running and checks what arrived."""
import json
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import veyra_review  # noqa: E402
from veyra_review import marks, sending  # noqa: E402

# Blender takes the panel and its buttons, though there is no window here to see them in.
veyra_review.register()
assert bpy.context.window_manager.veyra.kind == "model"
veyra_review.unregister()

LINE, FOLDER = sys.argv[-2:]
context, connection, sent = bpy.context, sending.Connection(LINE), {}
PROJECT = connection.project()["project"]["id"]


def send(kind, name, sequence="", note=""):
    path = os.path.join(FOLDER, "out.glb")
    wanted = {**sending.wanted_for(context, PROJECT, kind, name, sequence, note), "file": "glb", "manifest": sending.export(context, kind, path)}
    if kind == "shot":
        wanted["uses"] = marks.models_in(context.scene)
    shares = []
    done = connection.deliver(path, wanted, shares.append)
    assert shares[-1] == 1
    sending.finish(context, PROJECT, kind, done, save=True)
    return done


def ids():
    return {o.name: o["veyra_id"] for o in context.scene.objects}


def file(name):
    return os.path.join(FOLDER, name)


def new():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    context.scene.render.fps, context.scene.render.fps_base = 24, 1.001


def camera(first, last, z=2.0):
    scene = context.scene
    scene.frame_start, scene.frame_end = first, last
    made = bpy.data.objects.new("Shot cam.001", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(made)
    scene.camera = made
    made.rotation_euler = (1.4, 0, 0)
    for frame, x in ((first, -1), (last, 1)):
        made.location = (x, -8, z)
        made.keyframe_insert("location", frame=frame)


# A chair, in a collection, so that shots can link it.
new()
chair = bpy.data.collections.new("Chair")
context.scene.collection.children.link(chair)
for name, place, size in (("Seat", (0, 0, 1), (1, 1, 0.1)), ("Leg", (0.8, 0.8, 0.5), (0.1, 0.1, 1)), ("Leg.001", (-0.8, 0.8, 0.5), (0.1, 0.1, 1))):
    bpy.ops.mesh.primitive_cube_add(location=place, size=1)
    obj = context.object
    obj.name, obj.scale = name, size
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    chair.objects.link(obj)
wood, cloth = bpy.data.materials.new("Wood"), bpy.data.materials.new("Cloth")
seat = bpy.data.objects["Seat"]
seat.data.materials.append(wood)
seat.data.materials.append(cloth)
seat.data.polygons[5].material_index = 1
bpy.ops.wm.save_as_mainfile(filepath=file("chair.blend"))
one = send("model", "Chair")
first_ids = ids()
sent["chair"] = one

# A shot that links it twice, and one that has a copy of its own.
new()
with bpy.data.libraries.load(file("chair.blend"), link=True) as (_, wanted):
    wanted.collections = ["Chair"]
for i in range(2):
    empty = bpy.data.objects.new(f"Chair here {i}", None)
    empty.instance_type, empty.instance_collection = "COLLECTION", bpy.data.collections["Chair"]
    empty.location.x = i * 3
    context.scene.collection.objects.link(empty)
camera(1001, 1048)
context.scene.render.resolution_x, context.scene.render.resolution_y = 2048, 858
bpy.ops.wm.save_as_mainfile(filepath=file("linked.blend"))
sent["linked"] = send("shot", "010", "Room", "First pass")

new()
with bpy.data.libraries.load(file("chair.blend"), link=False) as (_, wanted):
    wanted.collections = ["Chair"]
context.scene.collection.children.link(bpy.data.collections["Chair"])
camera(1, 24)
bpy.data.objects["Seat"].location.z = 1.5  # Placing it somewhere else is not altering it.
bpy.ops.wm.save_as_mainfile(filepath=file("copied.blend"))
sent["copied"] = send("shot", "020", "Room")
assert marks.models_in(context.scene) == [{"item": one["item"], "version": 1, "changed": False}], marks.models_in(context.scene)
bpy.data.objects["Seat"].data.vertices[0].co.z += 0.5
sent["altered"] = send("shot", "020", "Room")

# The next day: the chair has another name for its seat, a third leg made from the first, and a rebuilt seat.
bpy.ops.wm.open_mainfile(filepath=file("chair.blend"))
seat = bpy.data.objects["Seat"]
seat.name = "Cushion"
bpy.ops.object.select_all(action="DESELECT")
bpy.data.objects["Leg"].select_set(True)
context.view_layer.objects.active = bpy.data.objects["Leg"]
bpy.ops.object.duplicate()
context.object.location = (0.8, -0.8, 0.5)
rebuild = seat.modifiers.new("Remesh", "SUBSURF")
rebuild.subdivision_type, rebuild.levels, rebuild.render_levels = "SIMPLE", 3, 3
two = send("model", "This name is not used, because the file knows what it is", note="Third leg, finer cushion")
assert two["item"] == one["item"] and two["number"] == 2, two
now = ids()
assert now["Cushion"] == first_ids["Seat"] and now["Leg"] == first_ids["Leg"] and now["Leg.001"] == first_ids["Leg.001"], (first_ids, now)
assert len(set(now.values())) == 4, now
sent["chair 2"] = two

# The linked shot is opened again, and has the new chair without anybody doing anything.
bpy.ops.wm.open_mainfile(filepath=file("linked.blend"))
sent["linked 2"] = send("shot", "010", "Room")

# And what goes wrong is said in words.
bpy.data.objects.remove(context.scene.camera)
for work, words in (
    (lambda: sending.export(context, "shot", file("x.glb")), "has no camera"),
    (lambda: sending.Connection("https://veyra.test#nothing"), "not a connection line"),
    (lambda: sending.Connection("http://veyra.test#vr_" + "a" * 32), "not a connection line"),
    (lambda: sending.Connection(LINE[:-3] + "xyz").project(), "withdrawn"),
    (lambda: sending.Connection("http://localhost:1#vr_" + "a" * 32).project(), "cannot be reached"),
    (lambda: sending.render_wanted(context, "a.mov"), "Only .mp4"),
):
    try:
        work()
    except sending.Problem as problem:
        assert words in str(problem), problem
    else:
        raise AssertionError(words)

with open(file("sent.json"), "w") as out:
    json.dump({"sent": sent, "ids": first_ids, "now": now}, out)
print("TRIED")
