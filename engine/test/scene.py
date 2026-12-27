"""One test scene, built the same way in the browser engine and in desktop Blender."""

import json

import bmesh
import bpy
from mathutils import Vector


def empty():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def add(name, operator, **settings):
    operator(**settings)
    made = bpy.context.object
    made.name = name
    return made


def nodes_group(name, kinds):
    """A chain of geometry nodes: every node's first output feeds the next one's first input."""
    group = bpy.data.node_groups.new(name, "GeometryNodeTree")
    for way in ("INPUT", "OUTPUT"):
        group.interface.new_socket("Geometry", in_out=way, socket_type="NodeSocketGeometry")
    last = group.nodes.new("NodeGroupInput")
    for kind, inputs in kinds:
        node = group.nodes.new(kind)
        for key, value in inputs.items():
            node.inputs[key].default_value = value
        group.links.new(last.outputs[0], node.inputs[0])
        last = node
    group.links.new(last.outputs[0], group.nodes.new("NodeGroupOutput").inputs[0])
    return group


def build():
    empty()
    mesh = bpy.ops.mesh
    for level in (1, 2, 3):
        made = add(f"Smooth {level}", mesh.primitive_cube_add, location=(level * 3, 0, 0))
        made.modifiers.new("Subdivision", "SUBSURF").levels = level
    made = add("Smooth monkey", mesh.primitive_monkey_add, location=(0, 4, 0))
    made.modifiers.new("Subdivision", "SUBSURF").levels = 2
    made = add("Simple", mesh.primitive_cube_add, location=(3, 4, 0))
    made.modifiers.new("Subdivision", "SUBSURF").subdivision_type = "SIMPLE"
    made = add("Open sheet", mesh.primitive_grid_add, x_subdivisions=4, y_subdivisions=4, location=(6, 4, 0))
    made.data.vertices[12].co.z = 1
    made.modifiers.new("Subdivision", "SUBSURF").levels = 2
    made = add("Creased", mesh.primitive_cube_add, location=(9, 4, 0))
    edit = bmesh.new()
    edit.from_mesh(made.data)
    crease = edit.edges.layers.float.new("crease_edge")
    for edge in edit.edges:
        edge[crease] = 1.0 if all(v.co.z > 0 for v in edge.verts) else 0.0
    edit.to_mesh(made.data)
    edit.free()
    made.modifiers.new("Subdivision", "SUBSURF").levels = 2
    made = add("Multires", mesh.primitive_cube_add, location=(12, 4, 0))
    made.modifiers.new("Multires", "MULTIRES")
    for _ in range(2):
        bpy.ops.object.multires_subdivide(modifier="Multires", mode="CATMULL_CLARK")
    made.modifiers["Multires"].levels = 2

    for row, size in enumerate((0.2, 0.1, 0.05)):
        made = add(f"Voxels {size}", mesh.primitive_torus_add, location=(row * 4, 8, 0))
        remesh = made.modifiers.new("Remesh", "REMESH")
        remesh.mode, remesh.voxel_size = "VOXEL", size
    made = add("Voxel command", mesh.primitive_monkey_add, location=(12, 8, 0))
    made.data.remesh_voxel_size = 0.1
    try:
        bpy.ops.object.voxel_remesh()
    except RuntimeError as problem:
        print(problem)  # The shape stays as it was, which the comparison reports.

    made = add("Node subdivision", mesh.primitive_cube_add, location=(0, 12, 0))
    made.modifiers.new("Nodes", "NODES").node_group = nodes_group(
        "Subdivide", [("GeometryNodeSubdivisionSurface", {"Level": 2})]
    )
    made = add("Node volume", mesh.primitive_uv_sphere_add, location=(4, 12, 0))
    made.modifiers.new("Nodes", "NODES").node_group = nodes_group(
        "There and back", [("GeometryNodeMeshToVolume", {}), ("GeometryNodeVolumeToMesh", {})]
    )

    for row, solver in enumerate(("EXACT", "MANIFOLD")):
        for column, operation in enumerate(("DIFFERENCE", "UNION", "INTERSECT")):
            place = (column * 4, 20 + row * 4, 0)
            made = add(f"Cut {solver} {operation}", mesh.primitive_uv_sphere_add, segments=24, ring_count=16, location=place)
            other = add(f"Cutter {solver} {operation}", mesh.primitive_cube_add, size=1, location=(place[0] + 0.6, place[1] + 0.3, 0.5))
            made.modifiers.new("Subdivision", "SUBSURF").levels = 1
            cut = made.modifiers.new("Cut", "BOOLEAN")
            cut.solver, cut.operation, cut.object = solver, operation, other

    made = add("Skin", mesh.primitive_plane_add, location=(14, 20, 0))
    made.modifiers.new("Skin", "SKIN")
    made = add("Hull", mesh.primitive_monkey_add, location=(18, 20, 0))
    made.modifiers.new("Nodes", "NODES").node_group = nodes_group("Hull", [("GeometryNodeConvexHull", {})])
    add("Quads", mesh.primitive_torus_add, location=(14, 24, 0))
    try:
        bpy.ops.object.quadriflow_remesh(target_faces=300, seed=1)
    except RuntimeError as problem:
        print(problem)  # As above.

    # Things that already worked and must stay that way.
    made = add("Pipe", mesh.primitive_cylinder_add, location=(0, 16, 0))
    made.modifiers.new("Array", "ARRAY").count = 5
    made.modifiers.new("Bevel", "BEVEL").width = 0.05
    made = add("Text", bpy.ops.object.text_add, location=(14, 16, 0))
    made.data.extrude = 0.1
    made = add("Shape keys", mesh.primitive_uv_sphere_add, location=(18, 16, 0))
    made.shape_key_add(name="Basis")
    key = made.shape_key_add(name="Smile")
    key.data[0].co.z += 1
    key.value = 0.5
    wood = bpy.data.materials.new("Wood")
    made.data.materials.append(wood)

    arm = add("Rig", bpy.ops.object.armature_add, location=(22, 16, 0))
    box = add("Rigged", mesh.primitive_cube_add, location=(22, 16, 0.5))
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    bone = arm.pose.bones[0]
    bone.rotation_mode = "XYZ"
    for frame, turn in ((1, 0.0), (11, 1.0)):
        bone.rotation_euler = (turn, 0, 0)
        bone.keyframe_insert("rotation_euler", frame=frame)
    box.modifiers.new("Subdivision", "SUBSURF").levels = 1


def describe():
    """What every object looks like after its modifiers, at frame 6 so animation counts too."""
    bpy.context.scene.frame_set(6)
    graph = bpy.context.evaluated_depsgraph_get()
    found = {}
    for thing in sorted(bpy.data.objects, key=lambda o: o.name):
        entry = {"type": thing.type, "modifiers": [m.type for m in thing.modifiers]}
        if thing.type in {"MESH", "FONT"}:
            done = thing.evaluated_get(graph)
            shape = done.to_mesh()
            points = [thing.matrix_world @ v.co for v in shape.vertices]
            entry["before"] = len(thing.data.vertices) if thing.type == "MESH" else None
            entry["vertices"], entry["faces"] = len(shape.vertices), len(shape.polygons)
            if points:
                entry["box"] = [f(p[axis] for p in points) for axis in range(3) for f in (min, max)]
                entry["middle"] = list(sum(points, Vector()) / len(points))
            entry["area"] = sum(face.area for face in shape.polygons)
            done.to_mesh_clear()
        found[thing.name] = entry
    return {
        "objects": found,
        "materials": sorted(m.name for m in bpy.data.materials),
        "actions": len(bpy.data.actions),
    }


def write(path, content):
    with open(path, "w") as file:
        json.dump(content, file)
