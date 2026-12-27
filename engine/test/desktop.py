"""Runs in desktop Blender (the bpy package from PyPI): python desktop.py make|open <folder>"""

import sys
from pathlib import Path

import bpy
import scene

step, folder = sys.argv[1], Path(sys.argv[2]).resolve()
if step == "make":
    scene.build()
    bpy.ops.wm.save_as_mainfile(filepath=str(folder / "desktop.blend"), copy=True)
    scene.write(folder / "desktop.json", scene.describe())
else:
    results = {}
    for path in sorted(folder.glob("*.blend")):
        try:
            bpy.ops.wm.open_mainfile(filepath=str(path))
            results[path.stem] = scene.describe()
        except RuntimeError as problem:
            results[path.stem] = {"error": str(problem).strip()}
    scene.write(folder / "opened.json", results)
