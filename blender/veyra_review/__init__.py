# SPDX-License-Identifier: GPL-3.0-or-later
"""Sends models, shots and renders to a Veyra project for review. Only what is exported leaves the computer, never the working file."""
import os
import shutil
import tempfile
import threading
import webbrowser

import bpy
from bpy.props import BoolProperty, CollectionProperty, EnumProperty, IntProperty, StringProperty

from . import marks, sending

_choices = []  # Blender needs these strings to live on while its menu is open.


def _projects(self, context):
    _choices[:] = [(c.project, c.name, "") for c in _preferences(context).connections] or [("NONE", "No project yet", "")]
    return _choices


def _preferences(context):
    return context.preferences.addons[__package__].preferences


def _chosen(context):
    return next((c for c in _preferences(context).connections if c.project == context.window_manager.veyra.project), None)


class VeyraConnection(bpy.types.PropertyGroup):
    project: StringProperty()
    line: StringProperty(subtype="PASSWORD")


class VeyraPreferences(bpy.types.AddonPreferences):
    bl_idname = __package__
    connections: CollectionProperty(type=VeyraConnection)
    save: BoolProperty(name="Save the file after sending", default=True, description="The file then remembers which version it is, so that shots that use it can say so")

    def draw(self, context):
        self.layout.prop(self, "save")
        self.layout.label(text="Projects are connected in the 3D view's sidebar, in the Veyra tab.")


class VeyraState(bpy.types.PropertyGroup):
    project: EnumProperty(name="Project", items=_projects)
    kind: EnumProperty(name="Kind", items=[("model", "Model", "Something that shots are made of"), ("shot", "Shot", "Seen through the scene's camera")])
    name: StringProperty(name="Name", maxlen=80)
    sequence: StringProperty(name="Sequence", maxlen=40, default="Shots")
    note: StringProperty(name="What is new", maxlen=500)
    line: StringProperty(name="Connection line", subtype="PASSWORD")
    link: StringProperty()
    said: StringProperty()
    share: IntProperty(name="Sending", subtype="PERCENTAGE", min=0, max=100)
    busy: BoolProperty()


class VEYRA_OT_connect(bpy.types.Operator):
    bl_idname, bl_label = "veyra.connect", "Connect"
    bl_description = "Connect to the project that the line is from"

    def execute(self, context):
        state = context.window_manager.veyra
        try:
            _online()
            project = sending.Connection(state.line).project()["project"]
        except sending.Problem as problem:
            self.report({"ERROR"}, str(problem))
            return {"CANCELLED"}
        connections = _preferences(context).connections
        found = next((c for c in connections if c.project == project["id"]), None) or connections.add()
        found.name, found.project, found.line = project["name"], project["id"], state.line.strip()
        state.line, state.project = "", project["id"]
        bpy.ops.wm.save_userpref()
        return {"FINISHED"}


class VEYRA_OT_disconnect(bpy.types.Operator):
    bl_idname, bl_label = "veyra.disconnect", "Forget this project"
    bl_description = "Remove the connection from this computer. Withdraw it on the project's page as well, if someone else could have it"

    def execute(self, context):
        connections = _preferences(context).connections
        at = next((i for i, c in enumerate(connections) if c.project == context.window_manager.veyra.project), None)
        if at is not None:
            connections.remove(at)
            bpy.ops.wm.save_userpref()
        return {"FINISHED"}


def _online():
    if not getattr(bpy.app, "online_access", True):
        raise sending.Problem("Blender is set to work offline. Allow online access in its preferences, under System.")


class _Sending:
    """What both ways of sending share: the file goes out beside Blender's own work, and the panel shows how far it is."""

    def begin(self, context, path, wanted, remove=None):
        state = context.window_manager.veyra
        connection = sending.Connection(_chosen(context).line)
        project = state.project
        self.sent = self.problem = None
        self.share, self.remove, self.project, self.connection = 0.0, remove, project, connection

        def work():
            try:
                try:
                    self.sent = connection.deliver(path, wanted, self.told)
                except sending.Problem as problem:
                    # Deleted on the page meanwhile. Under its name it begins again.
                    if problem.code != "missing" or "item" not in wanted:
                        raise
                    again = {k: v for k, v in wanted.items() if k != "item"}
                    self.sent = connection.deliver(path, {**again, **self.anew}, self.told)
            except Exception as problem:  # Whatever it was, the panel must not wait for ever.
                self.problem = str(problem)
        state.busy, state.said, state.link, state.share = True, "", "", 0
        self.thread = threading.Thread(target=work, daemon=True)
        self.thread.start()
        self.timer = context.window_manager.event_timer_add(0.1, window=context.window)
        context.window_manager.modal_handler_add(self)
        return {"RUNNING_MODAL"}

    def told(self, share):
        self.share = share

    def modal(self, context, event):
        if event.type != "TIMER":
            return {"PASS_THROUGH"}
        state = context.window_manager.veyra
        state.share = round(self.share * 100)
        for area in context.screen.areas if context.screen else ():
            if area.type == "VIEW_3D":
                area.tag_redraw()
        if self.thread.is_alive():
            return {"PASS_THROUGH"}
        context.window_manager.event_timer_remove(self.timer)
        state.busy = False
        if self.remove:
            shutil.rmtree(self.remove, ignore_errors=True)
        if self.problem:
            state.said = self.problem
            self.report({"ERROR"}, self.problem)
            return {"CANCELLED"}
        saved = sending.finish(context, self.project, self.kind, self.sent, _preferences(context).save, self.scene_sent)
        state.link = self.connection.link(self.project, self.sent)
        state.said = f"Version {self.sent['number']} is there."
        state.note = ""
        if self.kind == "model" and self.scene_sent and not saved:
            state.said += " Save this file, so that shots know which version they use."
        self.report({"INFO"}, state.said)
        return {"FINISHED"}


class VEYRA_OT_send(_Sending, bpy.types.Operator):
    bl_idname, bl_label = "veyra.send", "Send for review"
    bl_description = "Export this scene and send it as a new version. Your working file stays on this computer"

    @classmethod
    def poll(cls, context):
        return _chosen(context) is not None and not context.window_manager.veyra.busy and context.mode == "OBJECT"

    def execute(self, context):
        state = context.window_manager.veyra
        folder = tempfile.mkdtemp(prefix="veyra-")
        path = os.path.join(folder, "scene.glb")
        name = state.name or os.path.splitext(os.path.basename(bpy.data.filepath))[0] or "Untitled"
        try:
            _online()
            wanted = sending.wanted_for(context, state.project, state.kind, name, state.sequence, state.note)
            wanted.update(file="glb", manifest=sending.export(context, state.kind, path))
            if state.kind == "shot":
                wanted["uses"] = marks.models_in(context.scene)
        except sending.Problem as problem:
            shutil.rmtree(folder, ignore_errors=True)
            self.report({"ERROR"}, str(problem))
            return {"CANCELLED"}
        self.kind, self.scene_sent = state.kind, True
        self.anew = {"kind": state.kind, "name": name, **({"sequence": state.sequence} if state.kind == "shot" and state.sequence else {})}
        return self.begin(context, path, wanted, folder)


class VEYRA_OT_send_render(_Sending, bpy.types.Operator):
    bl_idname, bl_label = "veyra.send_render", "Send a render"
    bl_description = "Send a finished video or picture of this shot"
    filepath: StringProperty(subtype="FILE_PATH")
    filter_glob: StringProperty(default="*.mp4;*.png;*.jpg;*.jpeg", options={"HIDDEN"})

    @classmethod
    def poll(cls, context):
        return VEYRA_OT_send.poll(context)

    def invoke(self, context, event):
        self.filepath = bpy.path.abspath(context.scene.render.filepath)
        context.window_manager.fileselect_add(self)
        return {"RUNNING_MODAL"}

    def execute(self, context):
        state = context.window_manager.veyra
        name = state.name or os.path.splitext(os.path.basename(bpy.data.filepath))[0] or "Untitled"
        try:
            _online()
            if not os.path.isfile(self.filepath):
                raise sending.Problem("There is no such file.")
            wanted = {**sending.wanted_for(context, state.project, state.kind, name, state.sequence, state.note), **sending.render_wanted(context, self.filepath)}
        except sending.Problem as problem:
            self.report({"ERROR"}, str(problem))
            return {"CANCELLED"}
        self.kind, self.scene_sent = state.kind, False
        self.anew = {"kind": state.kind, "name": name, **({"sequence": state.sequence} if state.kind == "shot" and state.sequence else {})}
        return self.begin(context, self.filepath, wanted)


class VEYRA_OT_apart(bpy.types.Operator):
    bl_idname, bl_label = "veyra.apart", "Send as something new"
    bl_description = "This file began as a copy of another. From now on it is an item of its own"

    def execute(self, context):
        marks.remember_item(context.scene, context.window_manager.veyra.project, context.window_manager.veyra.kind, None)
        return {"FINISHED"}


class VEYRA_OT_open(bpy.types.Operator):
    bl_idname, bl_label = "veyra.open", "Open the review"

    def execute(self, context):
        webbrowser.open(context.window_manager.veyra.link)
        return {"FINISHED"}


class VEYRA_OT_copy(bpy.types.Operator):
    bl_idname, bl_label = "veyra.copy", "Copy the link"

    def execute(self, context):
        context.window_manager.clipboard = context.window_manager.veyra.link
        return {"FINISHED"}


class VEYRA_PT_panel(bpy.types.Panel):
    bl_idname, bl_label = "VEYRA_PT_panel", "Veyra review"
    bl_space_type, bl_region_type, bl_category = "VIEW_3D", "UI", "Veyra"

    def draw(self, context):
        layout, state = self.layout, context.window_manager.veyra
        if _chosen(context):
            row = layout.row(align=True)
            row.prop(state, "project", text="")
            row.operator("veyra.disconnect", text="", icon="X")
            known = marks.item_of(context.scene, state.project, state.kind)
            if known:
                row = layout.row()
                row.label(text="Goes to the same item as before")
                row.operator("veyra.apart", text="", icon="DUPLICATE")
            layout.row().prop(state, "kind", expand=True)
            if not known:
                layout.prop(state, "name")
                if state.kind == "shot":
                    layout.prop(state, "sequence")
            layout.prop(state, "note")
            if state.busy:
                layout.progress(factor=state.share / 100, text=f"Sending, {state.share}%")
            else:
                column = layout.column(align=True)
                column.scale_y = 1.3
                column.operator("veyra.send", icon="EXPORT")
                layout.operator("veyra.send_render", icon="RENDER_ANIMATION")
        if state.said:
            box = layout.box()
            box.label(text=state.said)
            if state.link:
                box.operator("veyra.open", icon="URL")
                box.operator("veyra.copy", icon="COPYDOWN")
        box = layout.column()
        box.label(text="Connect a project:" if not _chosen(context) else "Connect another project:")
        box.prop(state, "line", text="")
        box.operator("veyra.connect")


CLASSES = (VeyraConnection, VeyraPreferences, VeyraState, VEYRA_OT_connect, VEYRA_OT_disconnect, VEYRA_OT_send, VEYRA_OT_send_render, VEYRA_OT_apart, VEYRA_OT_open, VEYRA_OT_copy, VEYRA_PT_panel)


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.WindowManager.veyra = bpy.props.PointerProperty(type=VeyraState)


def unregister():
    del bpy.types.WindowManager.veyra
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)
