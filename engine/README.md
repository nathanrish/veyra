# The engine

Veyra's own build of Blender for the browser, without an interface. What it has to do, and why it is built like this, is in [specs/engine.md](../specs/engine.md). Nothing else in this repository uses it yet.

## Building

```
bash engine/build.sh ~/engine
```

It needs Linux, git with Git LFS, Python 3.13 with pip, Node 22.15 or later, CMake, Ninja, a C++ compiler, zstd, brotli and about 25 GB of disk. The first build takes about two hours on four cores. After that only what changed is compiled again. The result is in `~/engine/dist/blender-wasm-browser`.

## Testing

```
python3 -m venv ~/bpy && ~/bpy/bin/pip install bpy==5.3.1
CHROME=/path/to/chrome node engine/test/run.mjs ~/engine/dist/blender-wasm-browser ~/bpy/bin/python
```

`bpy` is desktop Blender as a Python package. The test builds one scene in both, passes files between them and compares every shape.

## What is here

- `build.sh`: fetches the pinned sources, applies the patches and builds.
- `patches/blender`: changes to Blender itself.
- `patches/kit`: changes to the scripts that compile it, from [knervous/blender-wasm](https://github.com/knervous/blender-wasm). The Blender source is the web port of [HeyPuter/blender](https://github.com/HeyPuter/blender).
- `tools/fill_datafiles.py`: takes Blender's fonts, icons and start scene from the official `bpy` package, checked by sha256, because Blender's file server is not reachable from everywhere.

## Limits

The page that loads the engine must be cross-origin isolated, because it uses several threads. The build kit can also make a version with one thread that runs on any page. That one has not been built with these changes, and voxel remesh needs extra work there, because OpenVDB depends on a threading library that it leaves out.

## Licence

Everything in this folder is a change to, or made for, Blender and is under the GNU General Public License, version 3 or later, unlike the rest of the repository. Whoever offers the built engine to others also has to offer its source: these patches and the pinned versions in `build.sh`.
