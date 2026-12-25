"""Teaches the network that puts right how the pose model sees depth. Usage: teach.py folder steps. See README.md."""
import json, struct, sys, time
from functools import partial
from pathlib import Path
import numpy as np

FOLDER, STEPS = Path(sys.argv[1]), int(sys.argv[2])
EDITOR = Path(__file__).parents[2] / 'apps/editor'

# What is asked for: the directions of ten limbs, and the left and the top of the hips, chest and head. As in body.ts.
LIMBS = [('LeftArm', 'LeftForeArm'), ('LeftForeArm', 'LeftHand'), ('RightArm', 'RightForeArm'), ('RightForeArm', 'RightHand'), ('LeftUpLeg', 'LeftLeg'),
         ('LeftLeg', 'LeftFoot'), ('RightUpLeg', 'RightLeg'), ('RightLeg', 'RightFoot'), ('LeftFoot', 'LeftToeBase'), ('RightFoot', 'RightToeBase')]
# The same limbs among the 33 points, and which is the same on the other side.
PAIRS = [(11, 13), (13, 15), (12, 14), (14, 16), (23, 25), (25, 27), (24, 26), (26, 28), (27, 31), (28, 32)]
TWIN = [2, 3, 0, 1, 6, 7, 4, 5, 9, 8]
MIRRORED = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31]
HALF = 4  # So many moments before and after are seen too.


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def middle(points):
    return (points[:, 23:24] + points[:, 24:25]) / 2


def left_and_top(turns):
    x, y, z, w = np.moveaxis(turns, -1, 0)
    return [np.stack([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], -1), np.stack([2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], -1)]


class Clip:
    """What was seen and what is true, turned so that the hips are straight ahead. The other half of this is lift.ts."""

    def __init__(self, flat, world, sure, true, lengths):
        self.flat, self.world, self.sure, self.true, self.lengths = flat, world, sure, true, lengths

    @staticmethod
    def read(file):
        clip = json.loads(file.read_text())
        frames, spread = [f for f in clip['frames'] if f.get('world')], np.tan(np.radians(clip['fov'] / 2))
        image, world = np.array([f['image'] for f in frames]), np.array([f['world'] for f in frames])[..., :3] * [1, -1, -1]
        ray = np.stack([(image[..., 0] - .5) * 2 * spread * clip['aspect'], (.5 - image[..., 1]) * 2 * spread, -np.ones(image.shape[:-1])], -1)
        back = -unit(middle(ray)[:, 0])
        right = unit(np.cross([[0, 1, 0]], back))
        turn = np.stack([right, np.cross(back, right), back], -2)
        ray = np.einsum('nij,npj->npi', turn, ray)
        joint = lambda name: np.array([f['truth'][name] for f in frames])
        true = [unit(joint(b) - joint(a)) for a, b in LIMBS]
        for name in ('Hips', 'Spine2', 'Head'):
            true += left_and_top(np.array([f['turn'][name] for f in frames]))
        long = np.percentile(np.linalg.norm(np.stack([world[:, b] - world[:, a] for a, b in PAIRS], 1), axis=-1), 60, axis=0)
        return Clip(ray[..., :2] / np.maximum(-ray[..., 2:], .1), world, image[..., 3], np.einsum('nij,noj->noi', turn, np.stack(true, 1)), (long + long[TWIN]) / 2)

    def mirrored(self):
        """Mirrored people are people too."""
        true = (self.true * [-1, 1, 1])[:, TWIN + list(range(10, 16))]
        true[:, 10::2] *= -1  # Their left is still their left.
        return Clip(self.flat[:, MIRRORED] * [-1, 1], self.world[:, MIRRORED] * [-1, 1, 1], self.sure[:, MIRRORED], true, self.lengths[TWIN])

    def guess(self):
        """How they stand going by the model alone."""
        w = self.world
        up, ears, ahead = w[:, 11] + w[:, 12] - w[:, 23] - w[:, 24], unit(w[:, 7] - w[:, 8]), unit(w[:, 0] - (w[:, 7] + w[:, 8]) / 2)
        rest = [w[:, 23] - w[:, 24], up, w[:, 11] - w[:, 12], up, ears, np.cross(ahead, ears)]
        return np.stack([unit(v) for v in [w[:, b] - w[:, a] for a, b in PAIRS] + rest], 1).astype('f4')

    def far(self):
        """How far the hips are from the camera: the size of the body in the picture against its size in metres."""
        solid = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
        flat, world = (self.flat - middle(self.flat))[:, solid], (self.world - middle(self.world))[:, solid]
        far = np.full(len(flat), 2.5)
        for _ in range(6):
            seen = world[..., :2] / np.maximum(far[:, None, None] - world[..., 2:], .3)
            far = far * (seen * flat).sum((1, 2)) / np.maximum((flat * flat).sum((1, 2)), 1e-9)
        return np.median(far[self.around()], 1)

    def around(self):
        return np.clip(np.arange(len(self.flat))[:, None] + np.arange(-HALF, HALF + 1), 0, len(self.flat) - 1)

    def inputs(self, lengths=None):
        n, size = len(self.flat), lambda v: np.sqrt((v ** 2).sum(-1).mean(1))[:, None, None]
        flat = self.flat - middle(self.flat)
        across = np.stack([self.flat[:, b] - self.flat[:, a] for a, b in PAIRS], 1) * self.far()[:, None, None] / (self.lengths if lengths is None else lengths)[None, :, None]
        towards = np.sqrt(np.clip(1 - (across ** 2).sum(-1), 0, 1))
        return np.concatenate([(flat / size(flat)).reshape(n, -1), (self.world / size(self.world)).reshape(n, -1), np.clip(across, -1.6, 1.6).reshape(n, -1), towards, self.sure], 1).astype('f4')


def degrees(a, b):
    return np.degrees(np.arccos(np.clip((unit(a) * unit(b)).sum(-1), -1, 1)))


def bends(ways):
    return np.stack([degrees(ways[:, a], ways[:, a + 1]) for a in (0, 2, 4, 6)], 1)


def told(errors):
    return f'half within {np.median(errors):.1f}, 95% within {np.percentile(errors, 95):.0f}, {100 * (errors < 8).mean():.0f}% within 8, {100 * (errors < 15).mean():.0f}% within 15'


def teach():
    import jax, jax.numpy as jnp
    all_ = [Clip.read(f) for f in sorted((FOLDER / 'practice').glob('*.json'), key=lambda f: int(f.stem))]
    kept, clips = all_[::12], [c for i, c in enumerate(all_) if i % 12]
    moves = {f.stem: Clip.read(f) for f in sorted((FOLDER / 'moves').glob('*.json'))}
    r = np.random.default_rng(1)
    X, Y, B, I, n = [], [], [], [], 0
    for clip in clips + [c.mirrored() for c in clips]:
        X.append(clip.inputs(clip.lengths * np.exp(r.normal(0, .04, 10))))
        Y.append(clip.true.astype('f4'))
        B.append(clip.guess())
        I.append(clip.around() + n)
        n += len(clip.flat)
    X, Y, B, I = (jnp.array(np.concatenate(v)) for v in (X, Y, B, I))
    print(n, 'pictures. The model alone on the moves, in degrees:', told(np.concatenate([degrees(c.guess()[:, :8], c.true[:, :8]) for c in moves.values()])))

    keys, dense = jax.random.split(jax.random.PRNGKey(0), 3), lambda k, a, b: (jax.random.normal(k, (a, b)) * np.sqrt(1 / a), jnp.zeros(b))
    P = {'a': dense(keys[0], X.shape[1], 96), 'b': dense(keys[1], 96 * (2 * HALF + 1), 256), 'c': dense(keys[2], 256, 256), 'd': (jnp.zeros((256, 48)), jnp.zeros(48))}

    def net(P, x, guess, key=None):
        def drop(h, i, share):
            return h if key is None else h * jax.random.bernoulli(jax.random.fold_in(key, i), 1 - share, h.shape) / (1 - share)
        layer = lambda name, h: jax.nn.silu(h @ P[name][0] + P[name][1])
        h = drop(layer('a', x).reshape(len(x), -1), 0, .1)
        h = drop(layer('b', h), 1, .15)
        h = drop(h + layer('c', h), 2, .15)
        return guess + (h @ P['d'][0] + P['d'][1]).reshape(-1, 16, 3)

    def shaken(key, x, y, guess):
        """The webcam held at a slant, and points that tremble."""
        k0, k1, k2, k3 = jax.random.split(key, 4)
        a = jax.random.normal(k0, (len(x),)) * .12

        def roll(v):
            c, s = (f(a).reshape((-1,) + (1,) * (v.ndim - 1)) for f in (jnp.cos, jnp.sin))
            return jnp.concatenate([v[..., :1] * c - v[..., 1:2] * s, v[..., :1] * s + v[..., 1:2] * c, v[..., 2:]], -1)
        at = x.shape[:2]
        flat, world, across = roll(x[..., :66].reshape(*at, 33, 2)), roll(x[..., 66:165].reshape(*at, 33, 3)), roll(x[..., 165:185].reshape(*at, 10, 2))
        flat += jax.random.normal(k1, flat.shape) * .012
        world += jax.random.normal(k2, world.shape) * .02
        across *= 1 + jax.random.normal(k3, (len(x), 1, 1, 1)) * .03
        return jnp.concatenate([flat.reshape(*at, 66), world.reshape(*at, 99), across.reshape(*at, 20), x[..., 185:]], -1), roll(y), roll(guess)

    def loss(P, key, i):
        k0, k1, k2 = jax.random.split(key, 3)
        # Live, nobody knows yet what comes next.
        live = jax.random.bernoulli(k0, .35, (len(i), 1)) & (jnp.arange(2 * HALF + 1) > HALF)
        x, y, guess = shaken(k1, X[jnp.where(live, I[i][:, HALF:HALF + 1], I[i])], Y[i], B[i])
        out = net(P, x, guess, k2)
        long = jnp.linalg.norm(out, axis=-1)
        off = jnp.linalg.norm(out / jnp.maximum(long, 1e-3)[..., None] - y, axis=-1)
        return jnp.sqrt(off ** 2 + .01).mean() + .02 * ((long - 1) ** 2).mean()

    @jax.jit
    def step(P, m, v, steady, key, t):
        value, g = jax.value_and_grad(loss)(P, key, jax.random.randint(key, (512,), 0, len(I)))
        rate = 2e-3 * jnp.minimum(1, t / 300) * (.5 + .5 * jnp.cos(jnp.pi * t / STEPS)) + 1e-6
        each = partial(jax.tree.map)
        m, v = each(lambda a, b: .9 * a + .1 * b, m, g), each(lambda a, b: .999 * a + .001 * b * b, v, g)
        P = each(lambda p, a, b: p - rate * (a / (1 - .9 ** t) / (jnp.sqrt(b / (1 - .999 ** t)) + 1e-8) + .02 * p), P, m, v)
        return P, m, v, each(lambda a, b: .998 * a + .002 * b, steady, P), value

    answer = jax.jit(net)

    def test(P, clips, live=False):
        out = []
        for c in clips:
            i = c.around()
            out.append(np.array(answer(P, c.inputs()[np.where(np.arange(2 * HALF + 1) > HALF, i[:, HALF:HALF + 1], i) if live else i], c.guess())))
        return out
    limbs = lambda out, clips: np.concatenate([degrees(o[:, :8], c.true[:, :8]) for o, c in zip(out, clips)])

    zero, steady, began = jax.tree.map(jnp.zeros_like, P), P, time.time()
    m, v = zero, zero
    for t in range(1, STEPS + 1):
        P, m, v, steady, value = step(P, m, v, steady, jax.random.PRNGKey(t), t)
        if t % max(1, STEPS // 5) == 0:
            print(f'{t} steps, {time.time() - began:.0f} s, practice that was kept apart: {told(limbs(test(steady, kept), kept))}', flush=True)
    all_moves = list(moves.values())
    out = test(steady, all_moves)
    for name, o in zip(moves, out):
        print(name.ljust(16), told(degrees(o[:, :8], moves[name].true[:, :8])))
    print('all moves:', told(limbs(out, all_moves)))
    print('bends of elbows and knees:', told(np.concatenate([np.abs(bends(o) - bends(c.true)) for o, c in zip(out, all_moves)])))
    print('live:', told(limbs(test(steady, all_moves, True), all_moves)))
    return {k: tuple(np.array(x) for x in v) for k, v in steady.items()}


def save(net, file):
    """Weights in bytes, with one scale for each output."""
    with open(file, 'wb') as out:
        for weights, bias in net.values():
            scale = np.maximum(np.abs(weights).max(0), 1e-9) / 127
            small = np.round(weights / scale).astype('i1').tobytes()
            out.write(struct.pack('<II', *weights.shape) + scale.astype('<f4').tobytes() + bias.astype('<f4').tobytes() + small + b'\0' * (-len(small) % 4))


def save_moves(file):
    """The moves of one figure for the unit tests: what is seen and what is true, in whole numbers of 1/8000."""
    clips = [json.loads(f.read_text()) | {'name': f.stem} for f in sorted((FOLDER / 'moves').glob('man-*.json'))]
    index, numbers = [], []
    for c in clips:
        frames = [f for f in c['frames'] if f.get('world')]
        index.append({'name': c['name'][4:], 'count': len(frames), 'fov': c['fov'], 'aspect': c['aspect'], 'times': [round(f['t'], 4) for f in frames]})
        for f in frames:
            limbs = [unit(np.array(f['truth'][b]) - np.array(f['truth'][a])) for a, b in LIMBS]
            whole = [v for name in ('Hips', 'Spine2', 'Head') for v in left_and_top(np.array(f['turn'][name]))]
            hips = (np.array(f['truth']['LeftUpLeg']) + np.array(f['truth']['RightUpLeg'])) / 2
            numbers.append(np.concatenate([np.array(f['image'])[:, [0, 1, 3]].ravel(), np.array(f['world'])[:, :3].ravel(), np.concatenate(limbs + whole), hips]))
    text = json.dumps(index).encode()
    text += b' ' * (-len(text) % 4)
    file.write_bytes(struct.pack('<I', len(text)) + text + np.clip(np.round(np.array(numbers) * 8000), -32767, 32767).astype('<i2').tobytes())


save(teach(), EDITOR / 'src/acting/depth.bin')
save_moves(EDITOR / 'test/moves.bin')
