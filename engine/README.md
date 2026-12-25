# The engine

Veyra's own build of Blender for the browser, without an interface. What it has to do, and why it is built like this, is in [specs/engine.md](../specs/engine.md). The studio uses it for detailed shapes, as described in [phase 15](../specs/phase-15-the-engine-in-the-studio.md).

## Building

```
bash engine/build.sh ~/engine
```

It needs Linux, git with Git LFS, Python 3.13 with pip, Node 22.15 or later, CMake, Ninja, a C++ compiler, zstd, brotli and about 25 GB of disk. The first build takes about two hours on four cores. After that only what changed is compiled again. The result is in `~/engine/dist/blender-wasm-browser`.

## Offering it to the studio

```
node engine/pack.mjs ~/engine/dist/blender-wasm-browser <folder> <number>
```

This packs the build and writes `engine.json` with the checksums and the address of the exact source. Each version gets a new number, because the browsers keep what they have fetched. Put the `.packed` files and `engine.json` into a folder `<number>` on the branch `engine-files`, copy `engine.json` to `engine/release.json`, and set `ENGINE_VERSION` in `apps/editor/src/engine/download.ts`. `npm run build` fetches the files from there and refuses any others.

## Testing

```
python3 -m venv ~/bpy && ~/bpy/bin/pip install bpy==5.3.1
CHROME=/path/to/chrome node engine/test/run.mjs ~/engine/dist/blender-wasm-browser ~/bpy/bin/python
CHROME=/path/to/chrome node engine/test/edits.mjs ~/engine/dist/blender-wasm-browser
```

`bpy` is desktop Blender as a Python package. `run.mjs` builds one scene in both, passes files between them and compares every shape. `edits.mjs` checks editing: what is sent to the page, its speed, undo and failures. Its speed check needs a machine that does nothing else.

The tests use Chromium. Other browsers are picked with `BROWSER`:

```
BROWSER=firefox GECKODRIVER=/path/to/geckodriver FIREFOX=/path/to/firefox node engine/test/edits.mjs <build>
BROWSER=webkit MINIBROWSER=/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser xvfb-run -a node engine/test/edits.mjs <build>
```

The second is Safari's engine on Linux, from Ubuntu's packages `webkit2gtk-driver` and `xvfb`.

## What is here

- `host/`: the page's side. `start.js` starts the engine in a worker, `shape_work.py` does what the studio asks for by name, and `engine.js` with `drawn-shape.js` is for whole scenes: it keeps a shape for drawing up to date with the parts the engine sends.
- `build.sh`: fetches the pinned sources, applies the patches and builds.
- `patches/blender`: changes to Blender itself.
- `patches/kit`: changes to the scripts that compile it, from [knervous/blender-wasm](https://github.com/knervous/blender-wasm). The Blender source is the web port of [HeyPuter/blender](https://github.com/HeyPuter/blender).
- `tools/fill_datafiles.py`: takes Blender's fonts, icons and start scene from the official `bpy` package, checked by sha256, because Blender's file server is not reachable from everywhere.

## Limits

The page that loads the engine must be cross-origin isolated, because it uses several threads. The build kit can also make a version with one thread that runs on any page. That one has not been built with these changes, and voxel remesh needs extra work there, because OpenVDB depends on a threading library that it leaves out.

A strict content security policy is fine, as long as it has `'wasm-unsafe-eval'` for scripts and allows workers from `blob:`.

## Licence

Everything in this folder is a change to, or made for, Blender and is under the GNU General Public License, version 3 or later, like the studio in `apps/editor` and unlike the rest of the repository. Whoever offers the built engine to others also has to offer its source: these patches and the pinned versions in `build.sh`.
