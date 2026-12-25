#!/usr/bin/env bash
# Builds Veyra's version of Blender's engine for the browser.
#
#   bash engine/build.sh <work folder>
#
# This is the version with several threads and the Cycles renderer. The page that
# loads it must be cross-origin isolated.
#
# The work folder should be outside the repository and needs about 25 GB. Every
# finished step is remembered, so running it again continues where it stopped.
# Result: <work folder>/dist/blender-wasm-browser/
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mkdir -p "${1:?usage: build.sh <work folder>}" && cd "$1" && pwd)"

# The build scripts and the Blender port they compile, both pinned.
KIT_URL=https://github.com/knervous/blender-wasm
KIT_REF=c31b13056c786b5341397ba4aa34d4c30ee0536c
# The official Blender build on PyPI, only used as a source of data files.
BPY_VERSION=5.3.1

if [ ! -d "$work/.git" ]; then
  git -C "$work" init -q
  git -C "$work" fetch -q --depth 1 "$KIT_URL" "$KIT_REF"
  git -C "$work" checkout -q --detach FETCH_HEAD
  git -C "$work" apply --whitespace=nowarn "$here"/patches/kit/*.patch
  # The kit applies everything in this folder to Blender's source by itself.
  cp "$here"/patches/blender/*.patch "$work/patches/blender/"
fi

cd "$work"
export GUI_DEPS=0

./build.sh toolchain
[ -d blender/.git ] || make blender
if [ ! -f .stamps/source ]; then
  python3 -m pip download -q --no-deps --only-binary :all: --python-version 3.13 \
    --platform manylinux_2_28_x86_64 -d bpy "bpy==$BPY_VERSION"
  [ -d bpy/files ] || unzip -q bpy/*.whl -d bpy/files
  python3 -I "$here/tools/fill_datafiles.py" blender bpy/files
  mkdir -p .stamps; date -u +%FT%TZ > .stamps/source
fi
bash scripts/fetch_sources_from_git.sh
./build.sh browser
