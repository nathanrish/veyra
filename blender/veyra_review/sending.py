# SPDX-License-Identifier: GPL-3.0-or-later
"""Exporting, and talking to Veyra. Nothing here draws anything, so it also runs without a window."""
import json
import os
import ssl
import struct
import urllib.error
import urllib.request
from urllib.parse import urlsplit

import bpy

from . import marks

LARGEST = 100 * 1024 * 1024
KINDS = {".mp4": "mp4", ".png": "png", ".jpg": "jpg", ".jpeg": "jpg"}
WORDS = {
    "key": "This connection was withdrawn, or you are not in the project any more. Make a new one on the project's page.",
    "missing": "It is not in the project any more.",
    "large": "The file is larger than 100 MB.",
    "full": "The storage of the site is full.",
    "upload": "The file did not arrive whole. Send it again.",
    "range": "The last frame comes before the first one.",
}


class Problem(Exception):
    def __init__(self, text, code=""):
        super().__init__(text)
        self.code = code


def _secure():
    try:
        import certifi  # Blender brings it, and not every computer's own list is found from inside Blender.
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def _open(request, timeout):
    return urllib.request.urlopen(request, timeout=timeout, context=_secure() if request.full_url.startswith("https:") else None)


class _Reading:
    """A file that says how much of it was read."""

    def __init__(self, path, progress):
        self.file, self.size, self.done, self.progress = open(path, "rb"), os.path.getsize(path), 0, progress

    def read(self, amount=-1):
        part = self.file.read(amount)
        self.done += len(part)
        self.progress(self.done / max(self.size, 1))
        return part


class Connection:
    """One project, opened by the line that its page gives: the site's address, a #, and a key."""

    def __init__(self, line):
        address, _, self.key = line.strip().partition("#")
        parts = urlsplit(address)
        # A key must never travel where others can read it. This computer itself is fine, for trying things out.
        if not self.key.startswith("vr_") or not (parts.scheme == "https" or (parts.scheme == "http" and parts.hostname in ("localhost", "127.0.0.1"))):
            raise Problem("That is not a connection line. Copy it from the project's page, under \"Send from Blender\".")
        self.site = f"{parts.scheme}://{parts.netloc}"

    def ask(self, path, body=None):
        request = urllib.request.Request(
            f"{self.site}/api/review/{path}", method="GET" if body is None else "POST", data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self.key}", "Content-Type": "application/json", "User-Agent": "veyra-review-blender"})
        try:
            with _open(request, 30) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            try:
                code = json.load(error).get("problem", "")
            except ValueError:
                code = ""
            raise Problem(WORDS.get(code, f"Veyra answered with an error ({error.code} {code}). Nothing was sent."), code) from None
        except (urllib.error.URLError, OSError) as error:
            raise Problem(f"Veyra cannot be reached: {getattr(error, 'reason', error)}") from None

    def project(self):
        return self.ask("sender")

    def deliver(self, path, wanted, progress=lambda share: None):
        """Sends a file as a new version. Touches no Blender data, so it can run beside Blender's own work."""
        size = os.path.getsize(path)
        if size > LARGEST:
            raise Problem(f"It is {size / 1024 / 1024:.0f} MB, and 100 MB is the most that can be sent. Smaller textures help most.")
        made = self.ask("sender/versions", {**wanted, "size": size})
        reading = _Reading(path, progress)
        try:
            request = urllib.request.Request(made["upload"]["url"], method="PUT", data=reading, headers={**made["upload"]["headers"], "Content-Length": str(size)})
            with _open(request, 600) as response:
                response.read()
        except (urllib.error.URLError, OSError) as error:
            raise Problem(f"The file could not be sent: {getattr(error, 'reason', error)}") from None
        finally:
            reading.file.close()
        return self.ask(f"sender/versions/{made['version']}/finish", {})

    def link(self, project, sent):
        return f"{self.site}/review/?project={project}&item={sent['item']}&version={sent['version']}"


def _moves(path):
    """Whether anything in an exported file moves."""
    with open(path, "rb") as file:
        length = struct.unpack("<I", file.read(20)[12:16])[0]
        return bool(json.loads(file.read(length)).get("animations"))


def export(context, kind, path):
    """Writes the scene as it will be reviewed, and gives what the file cannot say itself. Goes through all frames, so it takes Blender's whole attention."""
    scene = context.scene
    if kind == "shot" and not scene.camera:
        raise Problem("The shot has no camera. Choose one in the scene's properties.")
    objects = list(scene.objects)
    marks.give_ids(objects)
    # Applying modifiers would lose shape keys, so a scene with some keeps its modifiers out of the file.
    keys = any(o.type == "MESH" and o.data.shape_keys for o in marks.everything_in(scene))
    frame, render = scene.frame_current, scene.render
    # The exporter gets speeds like 23.976 wrong, so it is shown a whole number, and the page is told both.
    base, render.fps_base = render.fps_base, 1
    try:
        bpy.ops.export_scene.gltf(
            filepath=path, export_format="GLB", use_active_scene=True, use_renderable=True, export_extras=True, export_apply=not keys, export_yup=True,
            export_cameras=kind == "shot", export_lights=False, export_animations=True, export_animation_mode="SCENE", export_force_sampling=True)
    except RuntimeError as error:
        raise Problem(f"Blender could not export the scene: {error}") from None
    finally:
        render.fps_base = base
        scene.frame_set(frame)
    first, last = scene.frame_start, scene.frame_end
    if kind == "model" and not _moves(path):
        first = last = frame
    manifest = {
        "fps": render.fps / render.fps_base, "clock": render.fps, "first": first, "last": last, "zero": 0, "together": True, "sentWith": f"Blender {bpy.app.version_string}"[:60],
    }
    if kind == "shot":
        manifest["camera"] = scene.camera.name
        manifest["aspect"] = (render.resolution_x * render.pixel_aspect_x) / (render.resolution_y * render.pixel_aspect_y)
    return manifest


def wanted_for(context, project, kind, name, sequence="", note=""):
    """What to say to Veyra beside the file: which item this is a version of, or what to call a new one."""
    known = marks.item_of(context.scene, project, kind)
    wanted = {"item": known} if known else {"kind": kind, "name": name.strip()}
    if not known and kind == "shot" and sequence.strip():
        wanted["sequence"] = sequence.strip()
    if note.strip():
        wanted["note"] = note.strip()
    return wanted


def render_wanted(context, path):
    kind = KINDS.get(os.path.splitext(path)[1].lower())
    if not kind:
        raise Problem("Only .mp4, .png and .jpg can be sent as a render.")
    scene = context.scene
    first, last = (scene.frame_start, scene.frame_end) if kind == "mp4" else (scene.frame_current, scene.frame_current)
    return {"file": kind, "manifest": {"fps": scene.render.fps / scene.render.fps_base, "first": first, "last": last, "zero": first, "sentWith": f"Blender {bpy.app.version_string}"[:60]}}


def finish(context, project, kind, sent, save, scene_sent=True):
    """The version is there. The file remembers what it is, so that the next one follows, and shots know what they hold."""
    scene = context.scene
    marks.remember_item(scene, project, kind, sent["item"])
    if kind == "model" and scene_sent:  # A picture says nothing about which version of the model it shows.
        marks.sent_as(scene.objects, sent["item"], sent["number"])
    if save and bpy.data.filepath:
        bpy.ops.wm.save_mainfile()
        return True
    return False
