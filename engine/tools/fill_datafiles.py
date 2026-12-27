"""Fill Blender's Git LFS pointers from an official Blender binary, matched by sha256.

    python3 -I fill_datafiles.py <blender source> <folder with an unpacked bpy wheel>

Blender keeps fonts, icons, colour tables and the startup scene in Git LFS on
projects.blender.org. Where that host is blocked, the same files are inside the
bpy wheel that Blender publishes on PyPI, as files or embedded in the binary.
Only content whose sha256 equals the pointer's is used.
"""

import hashlib
import re
import subprocess
import sys
from pathlib import Path

# How each kind of embedded file starts, to find candidates in the binary.
MAGIC = {
    "blend": [b"\x28\xb5\x2f\xfd", b"BLENDER", b"\x1f\x8b"],
    "png": [b"\x89PNG"],
    "jpg": [b"\xff\xd8\xff"],
    "exr": [b"\x76\x2f\x31\x01"],
    "dat": [b"VCO"],
}
# Read only by the interface, which this engine is built without.
OPTIONAL = {
    "DejaVuSans-Lite.sfd.bz2",
    "splash.png",
    "toolbar.blend",
}


def pointers(source):
    listing = subprocess.check_output(
        ["git", "lfs", "ls-files", "-n", "-I", "release/datafiles/**"], cwd=source, text=True
    )
    wanted = {}
    for name in listing.splitlines():
        path = source / name
        with path.open("rb") as file:
            head = file.read(300)
        match = re.match(rb"version https://git-lfs.*\noid sha256:(\w+)\nsize (\d+)", head)
        if match:
            wanted.setdefault((match[1].decode(), int(match[2])), []).append(path)
    return wanted


def sha(data):
    return hashlib.sha256(data).hexdigest()


def embedded(binary, key, suffix):
    digest, size = key
    for magic in MAGIC.get(suffix, []):
        at = binary.find(magic)
        while at >= 0:
            if sha(memoryview(binary)[at : at + size]) == digest:
                return binary[at : at + size]
            at = binary.find(magic, at + 1)
    return None


def main():
    source, wheel = Path(sys.argv[1]).resolve(), Path(sys.argv[2])
    wanted = pointers(source)
    sizes = {size for _, size in wanted}
    found, binaries = {}, []
    for path in (p for p in wheel.rglob("*") if p.is_file()):
        size = path.stat().st_size
        if size > 20_000_000:
            binaries.append(path)
        if size in sizes:
            data = path.read_bytes()
            if (sha(data), size) in wanted:
                found[sha(data), size] = data
    for path in binaries:
        binary = path.read_bytes()
        for key, paths in wanted.items():
            if key not in found:
                data = embedded(binary, key, paths[0].suffix[1:])
                if data:
                    found[key] = data

    missing = []
    for key, paths in wanted.items():
        for path in paths:
            if key in found:
                path.write_bytes(found[key])
            else:
                missing.append(path)
    needed = [p for p in missing if p.name not in OPTIONAL and p.parent.name != "icons"]
    print(f"filled {sum(len(wanted[k]) for k in found)} files, left out {len(missing)} that only the interface reads")
    if needed:
        sys.exit("not found: " + ", ".join(str(p.relative_to(source)) for p in needed))


main()
