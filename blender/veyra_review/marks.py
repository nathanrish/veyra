# SPDX-License-Identifier: GPL-3.0-or-later
"""Marks on objects, kept as custom properties in the artist's own file and exported with it.

veyra_id        who an object is, whatever it is called
veyra_named     what it was called when it got its id, which tells an original from its duplicate
veyra_model     the model that it was sent as, with veyra_version and a print of its shape at that moment
"""
import hashlib
import json
import uuid

import bpy
import numpy as np


def _editable(obj):
    return obj.library is None


def give_ids(objects):
    """Everything has an id of its own. A duplicate in Blender takes its original's along, so it gets a new one."""
    owners = {}
    # An object that still has the name it got its id under is the original.
    for obj in sorted((o for o in objects if _editable(o)), key=lambda o: (o.get("veyra_named") != o.name, o.name)):
        mark = obj.get("veyra_id")
        if not isinstance(mark, str) or mark in owners:
            mark = uuid.uuid4().hex[:12]
            obj["veyra_id"] = mark
        owners[mark] = obj
        obj["veyra_named"] = obj.name


def print_of(obj):
    """Stands for an object's shape and colours. Not for where it is or how it is posed, since that is what shots are for."""
    seen = hashlib.sha256()
    if obj.type == "MESH":
        mesh = obj.data
        places = np.empty(len(mesh.vertices) * 3, np.float32)
        mesh.vertices.foreach_get("co", places)
        corners = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get("vertex_index", corners)
        sides = np.empty(len(mesh.polygons), np.int32)
        mesh.polygons.foreach_get("loop_total", sides)
        for part in (np.round(places, 4) + 0.0, corners, sides):
            seen.update(part.tobytes())
    seen.update(json.dumps([[m.type, m.show_render] for m in obj.modifiers]).encode())
    for slot in obj.material_slots:
        material = slot.material
        seen.update((material.name_full.split(" [")[0] if material else "-").encode())
        for node in (material.node_tree.nodes if material and material.node_tree else ()):
            for value in node.inputs:
                if hasattr(value, "default_value") and not value.is_linked:
                    got = value.default_value
                    seen.update(repr([round(v, 4) for v in got] if hasattr(got, "__len__") and not isinstance(got, str) else got if not isinstance(got, float) else round(got, 4)).encode())
    return seen.hexdigest()[:16]


def sent_as(objects, item, number):
    """After a model was sent, its objects say so to every shot that they are linked or copied into."""
    for obj in objects:
        if _editable(obj):
            obj["veyra_model"], obj["veyra_version"], obj["veyra_print"] = item, number, print_of(obj)


def everything_in(scene):
    """The scene's objects, and those inside linked or instanced collections."""
    found, waiting = {}, list(scene.objects)
    while waiting:
        obj = waiting.pop()
        if obj in found:
            continue
        found[obj] = True
        if obj.instance_type == "COLLECTION" and obj.instance_collection:
            waiting.extend(obj.instance_collection.all_objects)
    return list(found)


def models_in(scene):
    """Which versions of which models the scene is made of, and whether one was altered since it was sent."""
    found = {}
    for obj in everything_in(scene):
        item, number = obj.get("veyra_model"), obj.get("veyra_version")
        if isinstance(item, str) and isinstance(number, int):
            found[item, number] = found.get((item, number), False) or obj.get("veyra_print") != print_of(obj)
    return [{"item": item, "version": number, "changed": changed} for (item, number), changed in sorted(found.items())]


def item_of(scene, project, kind):
    """What this scene was sent as before, to that project. The same file can be a model and also a shot."""
    try:
        return json.loads(scene.get("veyra_items", "{}")).get(f"{project} {kind}")
    except ValueError:
        return None


def remember_item(scene, project, kind, item):
    try:
        known = json.loads(scene.get("veyra_items", "{}"))
    except ValueError:
        known = {}
    if item:
        known[f"{project} {kind}"] = item
    else:
        known.pop(f"{project} {kind}", None)
    scene["veyra_items"] = json.dumps(known)
