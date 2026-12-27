"""Runs inside the browser engine: builds the scene, opens the desktop's file, saves both."""

import sys
import time

import bpy

sys.path.insert(0, "/in")
import scene

report = {"version": bpy.app.version_string}
options = bpy.app.build_options
report["options"] = {name: getattr(options, name) for name in ("opensubdiv", "openvdb", "cycles")}

began = time.perf_counter()
scene.build()
report["built"] = scene.describe()
report["seconds"] = round(time.perf_counter() - began, 2)
bpy.ops.wm.save_as_mainfile(filepath="/out/tab.blend", copy=True, compress=False)
bpy.ops.wm.save_as_mainfile(filepath="/out/tab-compressed.blend", copy=True, compress=True)

bpy.ops.wm.open_mainfile(filepath="/in/desktop.blend")
report["opened"] = scene.describe()
bpy.ops.wm.save_as_mainfile(filepath="/out/returned.blend", copy=True)
bpy.ops.wm.open_mainfile(filepath="/out/tab.blend")
report["reopened"] = scene.describe()
scene.write("/out/report.json", report)
