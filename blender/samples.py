# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes the sample project: a knight by Kay Lousberg (CC0) and a lantern of our own, in three shots, sent with the add-on.
Run by scripts/review-samples.mjs."""
import json
import math
import os
import subprocess
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from veyra_review import marks, sending  # noqa: E402

LINE, FOLDER, KNIGHT = sys.argv[-3:]
context, connection, sent = bpy.context, sending.Connection(LINE), []
PROJECT = connection.project()["project"]["id"]


def file(name):
    return os.path.join(FOLDER, name)


def send(kind, name, sequence="", note=""):
    path = file("out.glb")
    wanted = {**sending.wanted_for(context, PROJECT, kind, name, sequence, note), "file": "glb", "manifest": sending.export(context, kind, path)}
    if kind == "shot":
        wanted["uses"] = marks.models_in(context.scene)
    done = connection.deliver(path, wanted)
    sending.finish(context, PROJECT, kind, done, save=True)
    sent.append({"version": done["version"], "file": "glb", "kind": kind, "name": name, "sequence": sequence, "note": note})


def new(first=1, last=48):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = context.scene
    scene.frame_start, scene.frame_end, scene.render.fps = first, last, 24
    scene.render.resolution_x, scene.render.resolution_y = 960, 540


def colour(name, rgb, rough=0.6, metal=0.0, glow=0.0):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    node = made.node_tree.nodes["Principled BSDF"]
    node.inputs["Base Color"].default_value = (*rgb, 1)
    node.inputs["Roughness"].default_value, node.inputs["Metallic"].default_value = rough, metal
    if glow:
        node.inputs["Emission Color"].default_value, node.inputs["Emission Strength"].default_value = (*rgb, 1), glow
    return made


def put(name, obj, collection, material):
    obj.name = name
    obj.data.name = name
    obj.data.materials.clear()
    obj.data.materials.append(material)
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    collection.objects.link(obj)
    return obj


# The knight, as it comes: one figure with its skeleton and a walk.
new(1, 48)
bpy.ops.import_scene.gltf(filepath=KNIGHT)
knight = bpy.data.collections.new("Knight")
context.scene.collection.children.link(knight)
for obj in list(context.scene.objects):
    if obj.type in ("MESH", "ARMATURE", "EMPTY") and not obj.name.startswith("Icosphere"):
        for old in list(obj.users_collection):
            old.objects.unlink(obj)
        knight.objects.link(obj)
    else:
        bpy.data.objects.remove(obj)
rig = next(o for o in knight.objects if o.type == "ARMATURE")
WANTED = ("Walk", "Idle", "Cheer")
for action in list(bpy.data.actions):
    name = next((w for w in WANTED if action.name.startswith(w)), None)
    if name:
        action.name, action.use_fake_user = name, True
    else:
        bpy.data.actions.remove(action)


def act(name):
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    data = rig.animation_data or rig.animation_data_create()
    for track in list(data.nla_tracks):
        data.nla_tracks.remove(track)
    action = bpy.data.actions[name]
    data.action = None
    track = data.nla_tracks.new()
    strip = track.strips.new(name, int(context.scene.frame_start), action)
    strip.repeat = math.ceil((context.scene.frame_end - context.scene.frame_start + 1) / max(1, action.frame_range[1] - action.frame_range[0]))
    return rig


act("Walk")
context.scene.frame_end = int(round(bpy.data.actions["Walk"].frame_range[1]))
bpy.ops.wm.save_as_mainfile(filepath=file("knight.blend"))
send("model", "Knight", note="Walk cycle, for a first look")

# The lantern, three times: as blocked out, with a taller handle, and with its body built anew.
new()
lantern = bpy.data.collections.new("Lantern")
context.scene.collection.children.link(lantern)
iron, glass, flame = colour("Iron", (0.09, 0.1, 0.12), 0.45, 0.8), colour("Glass", (1.0, 0.72, 0.32), 0.2, 0, 1.5), colour("Brass", (0.75, 0.5, 0.18), 0.35, 0.9)
bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.2, depth=0.42, location=(0, 0, 0.31))
body = put("Body", context.object, lantern, glass)
for name, z, r in (("Foot", 0.05, 0.26), ("Cap", 0.57, 0.25)):
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=r, radius2=r * (0.85 if name == "Foot" else 0.3), depth=0.1 if name == "Foot" else 0.16, location=(0, 0, z))
    put(name, context.object, lantern, iron)
bpy.ops.mesh.primitive_torus_add(major_radius=0.13, minor_radius=0.018, major_segments=28, minor_segments=8, location=(0, 0, 0.72), rotation=(math.pi / 2, 0, 0))
handle = put("Handle", context.object, lantern, flame)
for i in range(4):
    a = i * math.pi / 2 + math.pi / 8
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.2 * math.cos(a), 0.2 * math.sin(a), 0.31))
    context.object.scale = (0.035, 0.035, 0.44)
    put(f"Bar {i + 1}", context.object, lantern, iron)
bpy.ops.wm.save_as_mainfile(filepath=file("lantern.blend"))
send("model", "Lantern", note="Blocked out")
for v in handle.data.vertices:  # In the ring's own space, y is up in the scene.
    v.co.y = v.co.y * 1.55 + 0.05
send("model", "Lantern", note="Taller handle, so that a glove fits through")


def link(name):
    with bpy.data.libraries.load(file(f"{name.lower()}.blend"), link=True) as (_, wanted):
        wanted.collections = [name]
    empty = bpy.data.objects.new(name, None)
    empty.instance_type, empty.instance_collection = "COLLECTION", bpy.data.collections[name]
    context.scene.collection.objects.link(empty)
    return empty


def copy(name):
    with bpy.data.libraries.load(file(f"{name.lower()}.blend"), link=False) as (_, wanted):
        wanted.collections = [name]
        wanted.actions = list(WANTED)
    context.scene.collection.children.link(bpy.data.collections[name])


def look(path):
    """A camera that goes through places, each (frame, from, to)."""
    scene = context.scene
    camera = bpy.data.objects.new("Shot camera", bpy.data.cameras.new("Shot camera"))
    camera.data.lens = 42
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.rotation_mode = "QUATERNION"
    for frame, at, to in path:
        camera.location = at
        camera.rotation_quaternion = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y")
        camera.keyframe_insert("location", frame=frame)
        camera.keyframe_insert("rotation_quaternion", frame=frame)


def courtyard():
    stone, wall, wood = colour("Stone", (0.32, 0.33, 0.36), 0.9), colour("Wall", (0.42, 0.38, 0.34), 0.9), colour("Wood", (0.28, 0.16, 0.08), 0.8)
    room = context.scene.collection
    bpy.ops.mesh.primitive_plane_add(size=14)
    put("Ground", context.object, room, stone)
    for name, at, size in (("Wall back", (0, 4, 1.5), (14, 0.4, 3)), ("Wall left", (-6, 0, 1.5), (0.4, 8, 3)), ("Crate", (1.5, 1.2, 0.4), (0.8, 0.8, 0.8)), ("Crate small", (2.3, 1.5, 0.25), (0.5, 0.5, 0.5))):
        bpy.ops.mesh.primitive_cube_add(size=1, location=at)
        context.object.scale = size
        put(name, context.object, room, wood if "Crate" in name else wall)


def render(name):
    scene = context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_denoising, scene.cycles.device = 24, True, "CPU"
    world = bpy.data.worlds.new("Dusk")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.12, 0.16, 0.3, 1)
    for kind, at, power, rgb, size in (("AREA", (4, -5, 6), 500, (1, 0.85, 0.7), 3), ("POINT", (1.5, 1.2, 1.15), 45, (1, 0.6, 0.25), 0.15)):
        lamp = bpy.data.lights.new(kind, kind)
        lamp.energy, lamp.color = power, rgb
        if kind == "AREA":
            lamp.size = size
        else:
            lamp.shadow_soft_size = size
        obj = bpy.data.objects.new(kind, lamp)
        obj.location = at
        obj.rotation_euler = (Vector((0, 0, 1)) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(obj)
    scene.render.filepath = file(f"{name}-")
    scene.render.resolution_percentage = 67
    scene.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(animation=True)
    # A video, as an artist would make it.
    out = file(f"{name}.mp4")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-framerate", "24", "-start_number", str(scene.frame_start), "-i", file(f"{name}-%04d.png"), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                    "-c:v", "libx264", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], check=True)
    wanted = {**sending.wanted_for(context, PROJECT, "shot", name, "Courtyard", "First light"), **sending.render_wanted(context, out)}
    done = connection.deliver(out, wanted)
    sending.finish(context, PROJECT, "shot", done, save=False, scene_sent=False)
    sent.append({"version": done["version"], "file": "mp4", "kind": "shot", "name": name, "note": "First light"})


# 010: the knight comes in. The lantern is a linked one, at its second version.
new(1001, 1048)
courtyard()
link("Lantern").location = (1.5, 1.2, 0.8)
copy("Knight")
rig = act("Walk")
rig.rotation_mode = "XYZ"
for frame, x in ((1001, -3.2), (1048, 0.1)):
    rig.location.x, rig.location.y = x, 0.6
    rig.keyframe_insert("location", frame=frame)
rig.rotation_euler.z += math.pi / 2
look([(1001, (-1.5, -6.5, 1.9), (-1.2, 0.8, 1)), (1048, (0.2, -5.6, 1.7), (0.5, 0.8, 1))])
bpy.ops.wm.save_as_mainfile(filepath=file("010.blend"))
send("shot", "010", "Courtyard", "The knight comes in")
render("010")

# The lantern once more: a round body in place of the one with eight sides.
bpy.ops.wm.open_mainfile(filepath=file("lantern.blend"))
body = bpy.data.objects["Body"]
import bmesh  # noqa: E402

mesh = bmesh.new()
bmesh.ops.create_cone(mesh, cap_ends=True, cap_tris=True, segments=36, radius1=0.196, radius2=0.196, depth=0.42)
sides = [e for e in mesh.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.1]
bmesh.ops.subdivide_edges(mesh, edges=sides, cuts=9, use_grid_fill=True)
for v in mesh.verts:
    if abs(v.co.z) < 0.2:
        v.co.xy *= 1 + 0.05 * math.cos(v.co.z / 0.21 * math.pi / 2)
mesh.to_mesh(body.data)
mesh.free()
body.data.shade_smooth()
send("model", "Lantern", note="Round glass, all of it built anew")

# 020: he has seen it. 030: the lantern itself.
new(1001, 1036)
courtyard()
link("Lantern").location = (1.5, 1.2, 0.8)
copy("Knight")
rig = act("Idle")
rig.location = (0.1, 0.6, 0)
rig.rotation_euler.z += math.pi / 2 + 0.3
look([(1001, (2.9, -1.9, 1.9), (0.2, 0.7, 1.2)), (1036, (2.4, -1.3, 1.8), (0.2, 0.7, 1.25))])
bpy.ops.wm.save_as_mainfile(filepath=file("020.blend"))
send("shot", "020", "Courtyard", "He sees the light")

new(1001, 1036)
courtyard()
link("Lantern").location = (1.5, 1.2, 0.8)
copy("Knight")
rig = act("Cheer")
rig.location = (0.3, 1.5, 0)
rig.rotation_euler.z += 0.6
look([(1001, (2.6, -1.6, 1.5), (1.3, 1.2, 1.15)), (1036, (2.0, -1.0, 1.35), (1.4, 1.2, 1.15))])
bpy.ops.wm.save_as_mainfile(filepath=file("030.blend"))
send("shot", "030", "Courtyard", "The lantern, with him behind it")

with open(file("sent.json"), "w") as out:
    json.dump(sent, out)
print("MADE")
