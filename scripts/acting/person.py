"""Builds dressed adults with a skeleton from the CC0 base body of MakeHuman. Usage: person.py folder"""
import gzip, json, struct, sys
from pathlib import Path
import numpy as np

FOLDER = Path(sys.argv[1])
DATA = FOLDER / 'anny/anny/data/mpfb2'


def read_body():
    points, faces, group = [], [], ''
    for line in open(DATA / '3dobjs/base.obj'):
        words = line.split()
        if not words:
            continue
        if words[0] == 'v':
            points.append([float(x) for x in words[1:4]])
        elif words[0] == 'g':
            group = words[1]
        elif words[0] == 'f':
            faces.append((group, [int(x.split('/')[0]) - 1 for x in words[1:]]))
    return np.array(points), faces


def shape(points, name, share):
    for line in gzip.open(DATA / f'targets/macrodetails/{name}.target.gz', 'rt'):
        if line.strip() and line[0] != '#':
            i, *by = line.split()
            points[int(i)] += share * np.array([float(x) for x in by])


def triangles(faces):
    return np.array([t for f in faces for t in ([f[:3]] + ([[f[0], f[2], f[3]]] if len(f) == 4 else []))])


def person(out, sex, tall, muscle='averagemuscle', weight='averageweight', seed=None):
    """Tall is from -1 to 1. A seed gives other colours."""
    points, faces = read_body()
    for origin in ('african', 'asian', 'caucasian'):
        shape(points, f'{origin}-{sex}-young', 1 / 3)
    shape(points, f'universal-{sex}-young-{muscle}-{weight}', 1)
    if tall:
        shape(points, f'height/{sex}-young-averagemuscle-averageweight-{"max" if tall > 0 else "min"}height', abs(tall))
    points *= 0.1

    # The skeleton, with the names that Mixamo gave it.
    cubes = {}
    for group, face in faces:
        if group.startswith('joint'):
            cubes.setdefault(group, set()).update(face)
    rig = json.load(open(DATA / 'rigs/standard/rig.mixamo.json'))
    rig = rig.get('bones', rig)

    def place(at):
        if at['strategy'] == 'CUBE':
            return points[list(cubes[at['cube_name']])].mean(0)
        return points[at['vertex_index']] if at['strategy'] == 'VERTEX' else points[at['vertex_indices']].mean(0)

    names = []

    def walk(parent):
        for name in rig:
            if rig[name]['parent'] == parent:
                names.append(name)
                walk(name)
    walk('')
    index = {name: i for i, name in enumerate(names)}
    holds = np.zeros((len(points), len(names)))
    for name, all_ in json.load(open(DATA / 'rigs/standard/weights.mixamo.json'))['weights'].items():
        for i, weight_ in all_:
            holds[i, index[name]] = weight_
    floor = points[[i for group, face in faces if group == 'body' for i in face], 1].min()
    head = {name: place(rig[name]['head']) - [0, floor, 0] for name in names}
    points[:, 1] -= floor

    # The clothes: every face belongs to one, going by the bone that moves it.
    bone = [names[i].split(':')[1] for i in holds.argmax(1)]
    wears = {k: [] for k in ('iris', 'skin', 'shirt', 'trousers', 'shoes', 'hair', 'eyes')}
    waist = head['mixamorig:Hips'][1] + 0.02
    for group, face in faces:
        near = [bone[i] for i in face]
        has = lambda *words: [any(w in b for w in words) for b in near]
        if group == 'body':
            if any(has('Foot', 'Toe')):
                wears['shoes'].append(face)
            elif all(has('Hand', 'ForeArm', 'Head', 'Neck')):
                wears['skin'].append(face)
        elif group == 'helper-tights' and not any(has('Hand', 'Foot', 'Toe')):
            wears['trousers' if points[face, 1].mean() < waist and not any(has('Arm')) else 'shirt'].append(face)
        elif group in ('helper-l-eye', 'helper-r-eye'):
            wears['eyes'].append(face)
    on_head = [f for f in wears['skin'] if all('Head' in bone[i] for i in f)]
    around = points[[i for f in on_head for i in f]]
    top, back, deep = around[:, 1].max(), around[:, 2].min(), np.ptp(around[:, 2])

    def covered(face):
        _, y, z = points[face].mean(0)
        return y > top - 0.055 or (z < back + 0.52 * deep and y > top - (0.2 if sex == 'male' else 0.24))
    wears['hair'] = [f for f in on_head if covered(f)]
    hair = set(map(tuple, wears['hair']))
    wears['skin'] = [f for f in wears['skin'] if tuple(f) not in hair]
    front = points[[i for f in wears['eyes'] for i in f], 2].max() - 0.004
    wears['iris'] = [f for f in wears['eyes'] if points[f, 2].mean() > front]
    wears['eyes'] = [f for f in wears['eyes'] if points[f, 2].mean() <= front]

    colour = dict(iris=(.05, .03, .02), skin=(.72, .48, .36), shirt=(.12, .28, .5), trousers=(.13, .13, .15), shoes=(.75, .75, .72), hair=(.06, .04, .03), eyes=(.8, .8, .8))
    if sex == 'female':
        colour.update(skin=(.42, .25, .17), shirt=(.6, .2, .12), trousers=(.2, .24, .36))
    if seed is not None:
        r = np.random.default_rng(seed)
        colour.update(skin=tuple(np.array([.8, .56, .44]) * r.uniform(.12, 1)), hair=tuple(np.array([.35, .22, .12]) * r.uniform(.1, 1.6)),
                      shirt=tuple(r.uniform(.03, .9, 3)), trousers=tuple(r.uniform(.03, .6, 3)), shoes=tuple(r.uniform(.05, .8, 3)))

    # Cloth does not follow every curve of a body, and hangs a little off it.
    beside = {}
    for piece in ('shirt', 'trousers'):
        for f in wears[piece]:
            for a in range(len(f)):
                beside.setdefault(f[a], set()).update((f[a - 1], f[(a + 1) % len(f)]))
    for _ in range(14):
        before = points.copy()
        for i, others in beside.items():
            if len(others) >= 4:
                points[i] = (before[i] + before[list(others)].mean(0)) / 2
    normals = np.zeros_like(points)
    for piece in wears.values():
        if piece:
            t = triangles(piece)
            n = np.cross(points[t[:, 1]] - points[t[:, 0]], points[t[:, 2]] - points[t[:, 0]])
            for a in range(3):
                np.add.at(normals, t[:, a], n)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
    for piece, off in (('trousers', .014), ('shirt', .022), ('hair', .012)):
        i = np.unique(triangles(wears[piece]))
        points[i] += normals[i] * off

    write(out, points, normals, wears, colour, holds, names, index, rig, head)


def write(out, points, normals, wears, colour, holds, names, index, rig, head):
    most = np.argsort(-holds, 1)[:, :4]
    share = np.take_along_axis(holds, most, 1)
    total = share.sum(1, keepdims=True)
    share = np.where(total > 0, share / np.maximum(total, 1e-9), [1, 0, 0, 0])
    data, views, accessors = bytearray(), [], []

    def add(a, component, kind, target=None, ends=False):
        data.extend(b'\0' * (-len(data) % 4))
        views.append({'buffer': 0, 'byteOffset': len(data), 'byteLength': a.nbytes, **({'target': target} if target else {})})
        data.extend(a.tobytes())
        accessors.append({'bufferView': len(views) - 1, 'componentType': component, 'count': len(a), 'type': kind, **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if ends else {})})
        return len(accessors) - 1

    primitives, materials = [], []
    for piece, faces in wears.items():
        if not faces:
            continue
        used, order = np.unique(triangles(faces), return_inverse=True)
        primitives.append({'material': len(materials), 'indices': add(order.reshape(-1).astype('<u2'), 5123, 'SCALAR', 34963), 'attributes': {
            'POSITION': add(points[used].astype('<f4'), 5126, 'VEC3', 34962, True), 'NORMAL': add(normals[used].astype('<f4'), 5126, 'VEC3', 34962),
            'JOINTS_0': add(most[used].astype('u1'), 5121, 'VEC4', 34962), 'WEIGHTS_0': add(share[used].astype('<f4'), 5126, 'VEC4', 34962)}})
        materials.append({'name': piece, 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorFactor': [*colour[piece], 1], 'metallicFactor': 0, 'roughnessFactor': .85}})
    nodes = []
    for name in names:
        parent, children = rig[name]['parent'], [index[c] for c in names if rig[c]['parent'] == name]
        nodes.append({'name': name, 'translation': (head[name] - (head[parent] if parent else 0)).tolist(), **({'children': children} if children else {})})
    inverse = np.stack([np.block([[np.eye(3), -head[n][:, None]], [np.zeros((1, 3)), 1]]).T for n in names]).astype('<f4').reshape(len(names), 16)
    nodes.append({'name': 'Body', 'mesh': 0, 'skin': 0})
    skin = {'joints': list(range(len(names))), 'skeleton': 0, 'inverseBindMatrices': add(inverse, 5126, 'MAT4')}
    data.extend(b'\0' * (-len(data) % 4))
    text = json.dumps({
        'asset': {'version': '2.0', 'copyright': 'CC0, from the MakeHuman base mesh'}, 'scene': 0, 'scenes': [{'nodes': [0, len(nodes) - 1]}], 'nodes': nodes,
        'meshes': [{'primitives': primitives}], 'materials': materials, 'skins': [skin], 'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(data)}],
    }).encode()
    text += b' ' * (-len(text) % 4)
    out.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(data)) + struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(data), b'BIN\0') + bytes(data))
    print(out)


person(FOLDER / 'man.glb', 'male', 0)
person(FOLDER / 'woman.glb', 'female', 0)
r = np.random.default_rng(7)
for i in range(12):
    person(FOLDER / f'{i}.glb', ('male', 'female')[i % 2], r.uniform(-.8, .8), ('minmuscle', 'averagemuscle', 'maxmuscle')[i % 3], ('minweight', 'averageweight', 'maxweight')[(i // 3) % 3], i)
