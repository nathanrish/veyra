"""The first half of making the studio's realistic people: opens Microsoft Rocketbox's FBX files in Blender, and
saves what scripts/people.mjs needs of them. It says how to run both."""
import json
import re
import sys
from pathlib import Path

import bpy

rocketbox, made = Path(sys.argv[1]) / 'Assets', Path(sys.argv[2])
made.mkdir(parents=True, exist_ok=True)
chosen = json.loads(Path(__file__).with_name('people.json').read_text())


def save_model(fbx, to, moving):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(fbx))
    if moving:
        action = next(a for a in bpy.data.actions if a.name.startswith('Bip01|'))
        bpy.context.scene.frame_start, bpy.context.scene.frame_end = map(int, action.frame_range)
        for thing in [o for o in bpy.data.objects if o.type == 'MESH']:
            bpy.data.objects.remove(thing)
    # The files name pictures on somebody else's disk. people.mjs puts the right ones back.
    for material in bpy.data.materials:
        for node in [n for n in material.node_tree.nodes if n.type == 'TEX_IMAGE'] if material.node_tree else []:
            material.node_tree.nodes.remove(node)
    bpy.ops.export_scene.gltf(filepath=str(to), export_animations=moving, export_animation_mode='SCENE', export_anim_scene_split_object=False,
                              export_force_sampling=True, export_optimize_animation_size=False)


for name, folder in chosen['people'].items():
    source = rocketbox / 'Avatars' / folder
    save_model(source / 'Export' / f'{source.name}.fbx', made / f'{name}.glb', False)
    for picture in source.glob('Textures/*.tga'):
        part = re.fullmatch(r'[a-z]+\d+_(\w+)_(color|normal)', picture.stem)
        if not part:
            continue
        image = bpy.data.images.load(str(picture))
        size = 1024 if part[1] in ('body', 'head') else 512
        image.scale(min(size, image.size[0]), min(size, image.size[1]))
        image.file_format = 'WEBP'
        image.save(filepath=str(made / f"{name}.{part[1].replace('_opacity', '')}.{part[2]}.webp"), quality=82)

for clip in chosen['clips'].values():
    # One that names its own f_ or m_ is for everybody: the women's cheers are blown kisses.
    for file in [clip] if clip[1] == '_' else [f'f_{clip}', f'm_{clip}']:
        save_model(next(rocketbox.glob(f'Animations/*/{file}.max.fbx')), made / f'{file}.glb', True)
