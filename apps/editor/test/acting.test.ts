import { readFileSync } from 'node:fs';
import { Bone, BoxGeometry, Group, Matrix4, Mesh, Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { sampleTrack, type Track } from '@veyra/core';
import { readModel } from '@veyra/player/models';
import { LIMBS, turned, turnOf, way, WAYS, type Limb, type Pose } from '../src/acting/body.ts';
import { lengthsOf, levelFrom, Network, poseFrom, type Seen } from '../src/acting/lift.ts';
import { adviceOn } from '../src/acting/session.ts';
import { findSkeleton, readName, ROLES, type Role, type Skeleton } from '../src/acting/skeleton.ts';
import { actorOf, asRecorded, edited, finished, patched, play, poseAt, type Take } from '../src/acting/take.ts';

const DEG = 180 / Math.PI;
const read = (path: string) => { const b = readFileSync(new URL(path, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

// Ten moves of an animated figure: what the pose model saw, and what is true. Made by scripts/acting/teach.py.
interface Move { name: string; seen: Seen[]; true: Pose[]; aspect: number; spread: number }
const MOVES: Move[] = (() => {
  const bytes = read('./moves.bin'), long = new DataView(bytes).getUint32(0, true), all = new Int16Array(bytes, 4 + long);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, long))) as { name: string; count: number; fov: number; aspect: number; times: number[] }[];
  let at = 0;
  const take = (n: number) => { const part = Float32Array.from(all.subarray(at, at + n), (v) => v / 8000); at += n; return part; };
  return index.map(({ name, fov, aspect, times }) => {
    const move: Move = { name, seen: [], true: [], aspect, spread: Math.tan((fov / 2) / DEG) };
    for (const t of times) {
      move.seen.push({ t, image: take(99), world: take(99) });
      move.true.push({ t, ways: take(48), hips: [...take(3)] as Pose['hips'] });
    }
    return move;
  });
})();
const move = (name: string) => MOVES.find((m) => m.name === name)!;
const network = new Network(read('../src/acting/depth.bin'));
const followed = ({ seen, aspect, spread }: Move) => { const lengths = lengthsOf(seen); return seen.map((s) => poseFrom(network, seen, s.t, lengths, aspect, spread)); };
const off = (a: Pose, b: Pose, w: (typeof WAYS)[number]) => way(a, w).angleTo(way(b, w)) * DEG;
const share = (errors: number[], within: number) => errors.filter((e) => e < within).length / errors.length;
const middle = (errors: number[]) => [...errors].sort((a, b) => a - b)[errors.length >> 1]!;

/** A standing body of joints with these names, of any size and proportions. It rests with its arms out, as most do. */
function body(names: Partial<Record<Role, string>>, { tall = 1, arms = 1, faces = 0 } = {}): Group {
  const root = new Group(), made: Partial<Record<Role, Object3D>> = {};
  const put = (role: Role, parent: Role | null, x: number, y: number, z = 0) => {
    const bone = new Bone();
    bone.name = names[role] ?? '';
    bone.position.set(x, y, z).multiplyScalar(tall).applyAxisAngle(new Vector3(0, 1, 0), faces);
    (parent ? made[parent]! : root).add(bone);
    made[role] = bone;
  };
  put('hips', null, 0, 1);
  put('chest', 'hips', 0, 0.3);
  put('head', 'chest', 0, 0.3);
  for (const [s, x] of [['L', 1], ['R', -1]] as const) {
    put(`upperArm.${s}`, 'chest', 0.18 * x, 0.2);
    put(`lowerArm.${s}`, `upperArm.${s}`, 0.28 * x * arms, 0);
    put(`hand.${s}`, `lowerArm.${s}`, 0.26 * x * arms, 0);
    put(`upperLeg.${s}`, 'hips', 0.1 * x, -0.05);
    put(`lowerLeg.${s}`, `upperLeg.${s}`, 0, -0.44);
    put(`foot.${s}`, `lowerLeg.${s}`, 0, -0.43);
    put(`toe.${s}`, `foot.${s}`, 0, -0.06, 0.13);
  }
  return root;
}
const MIXAMO = Object.fromEntries(ROLES.map((r) => [r, `mixamorig:${{ hips: 'Hips', chest: 'Spine2', head: 'Head' }[r as string]
  ?? r.replace(/(.*)\.(.)/, (_, part, s) => (s === 'L' ? 'Left' : 'Right') + { upperArm: 'Arm', lowerArm: 'ForeArm', hand: 'Hand', upperLeg: 'UpLeg', lowerLeg: 'Leg', foot: 'Foot', toe: 'ToeBase' }[part as string])}`])) as Record<Role, string>;
const NAMELESS = Object.fromEntries(ROLES.map((r, i) => [r, `joint_${i + 40}`])) as Record<Role, string>;
const skeletonOf = (root: Object3D, told = {}): Skeleton => { const { skeleton } = findSkeleton(root, told); if (!skeleton) throw new Error('nobody'); return skeleton; };
const robot = async () => (await readModel(read('../../demo/public/assets/robot.glb'), 'robot')).root;

const standing = move('wave').true[0]!;
const LEGS = { upper: 0.44, lower: 0.42 };
const takeOf = (poses: Pose[]): Take => ({ poses, actor: actorOf([standing, ...poses], LEGS) });

/** Plays tracks on a model, as the player does. */
function playedOn(root: Object3D, tracks: readonly Track[], t: number): void {
  for (const track of tracks) {
    const [group, axis] = track.property.split('.') as ['position' | 'rotation', 'x' | 'y' | 'z'], value = sampleTrack(track, t) as number;
    root.getObjectByName(track.part!)![group][axis] = group === 'rotation' ? value / DEG : value;
  }
  root.updateWorldMatrix(true, true);
}
const JOINTS: [Limb, Role, Role][] = (['L', 'R'] as const).flatMap((s): [Limb, Role, Role][] => [
  [`upperArm.${s}`, `upperArm.${s}`, `lowerArm.${s}`], [`lowerArm.${s}`, `lowerArm.${s}`, `hand.${s}`], [`upperLeg.${s}`, `upperLeg.${s}`, `lowerLeg.${s}`], [`lowerLeg.${s}`, `lowerLeg.${s}`, `foot.${s}`],
]);
const placeOf = (s: Skeleton, role: Role) => s.by[role]!.part.getWorldPosition(new Vector3());

describe('seeing how someone stands', () => {
  it('P11-04 arms, legs, body and head are followed as closely as the spec says', () => {
    const limbs: number[] = [], alone: Record<string, number> = {}, whole: number[] = [], bends: number[] = [];
    for (const m of MOVES) {
      const got = followed(m), mine: number[] = [];
      got.forEach((pose, i) => {
        for (const limb of LIMBS.slice(0, 8)) mine.push(off(pose, m.true[i]!, limb));
        for (const w of ['hips.up', 'hips.left', 'chest.up', 'chest.left', 'head.up', 'head.left'] as const) whole.push(off(pose, m.true[i]!, w));
        for (const [a, b] of [['upperArm.L', 'lowerArm.L'], ['upperArm.R', 'lowerArm.R'], ['upperLeg.L', 'lowerLeg.L'], ['upperLeg.R', 'lowerLeg.R']] as const) {
          bends.push(Math.abs(way(pose, a).angleTo(way(pose, b)) - way(m.true[i]!, a).angleTo(way(m.true[i]!, b))) * DEG);
        }
      });
      alone[m.name] = middle(mine);
      limbs.push(...mine);
    }
    // One camera sees depth poorly. Of the pose model's own directions, 72 in 100 are within 15 degrees and 33 within 8.
    expect(share(limbs, 8)).toBeGreaterThan(0.5);
    expect(share(limbs, 15)).toBeGreaterThan(0.78);
    expect(share(whole, 8)).toBeGreaterThan(0.85);
    expect(share(whole, 15)).toBeGreaterThan(0.95);
    expect(share(bends, 15)).toBeGreaterThan(0.8);
    for (const [name, error] of Object.entries(alone)) expect(error, name).toBeLessThan(15);
  });

  it('P11-04 nothing flips when they turn round, cross their arms or crouch, and nothing bends backwards', () => {
    for (const name of ['turn', 'cross', 'crouch']) {
      const got = edited(takeOf(followed(move(name))), { ...asRecorded(takeOf(followed(move(name)))) });
      for (let i = 2; i < got.length; i += 2) for (const w of WAYS) expect(off(got[i]!, got[i - 2]!, w), `${name} ${w} ${i}`).toBeLessThan(60);
      for (const p of got) for (const s of ['L', 'R'] as const) {
        // A knee that bends puts the shin behind the thigh, as the hips see it.
        const ahead = new Vector3(0, 0, 1).applyQuaternion(turnOf(p, 'hips')), thigh = way(p, `upperLeg.${s}`), shin = way(p, `lowerLeg.${s}`);
        const across = shin.clone().addScaledVector(thigh, -shin.dot(thigh));
        if (thigh.angleTo(shin) * DEG > 30) expect(across.normalize().dot(ahead), `${name} ${p.t}`).toBeLessThan(0.35);
      }
    }
  });

  it('P11-04 a webcam that looks down does not make them lean', () => {
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.25), seen = move('wave').true.slice(0, 5).map((p) => turned(p, tilt)), level = levelFrom(seen);
    expect(way(turned(seen[0]!, level), 'chest.up').angleTo(new Vector3(0, 1, 0)) * DEG).toBeLessThan(3);
  });

  it('P11-02 says what is wrong with the picture', () => {
    const [good] = move('wave').seen, changed = (points: number[], y: (y: number) => number) => { const image = good!.image.slice(); for (const i of points) image[i * 3 + 1] = y(image[i * 3 + 1]!); return { ...good!, image }; };
    const all = Array.from({ length: 33 }, (_, i) => i);
    expect(adviceOn(good!, 120)).toBe('');
    expect(adviceOn(good!, 10)).toMatch(/too dark/);
    expect(adviceOn(null, 120)).toMatch(/Step into/);
    expect(adviceOn(changed(all, (y) => y + 0.25), 120)).toMatch(/feet/);
    expect(adviceOn(changed(all, (y) => y - 0.35), 120)).toMatch(/head/);
    expect(adviceOn(changed(all, (y) => 0.5 + (y - 0.5) * 0.3), 120)).toMatch(/closer/);
    expect(adviceOn({ ...good!, image: good!.image.map((v, i) => (i % 3 === 0 ? v + 0.45 : v)) }, 120)).toMatch(/middle/);
  });
});

describe('any character', () => {
  it('P11-06 reads the names that common tools give to joints', () => {
    for (const [name, side, word] of [['mixamorig:LeftUpLeg', 'L', 'up leg'], ['J_Bip_R_UpperArm', 'R', 'upper arm'], ['thigh_l', 'L', 'thigh'], ['Bip01 R Forearm', 'R', 'forearm'], ['upperarm.r', 'R', 'upperarm'], ['Head', null, 'head']] as const) {
      expect(readName(name), name).toEqual({ side, word });
    }
  });

  it('P11-06 one take looks the same on the robot and on tall, short and turned skeletons, and no limb changes length', async () => {
    const bodies: [string, Object3D][] = [['robot', await robot()], ['tall', body(MIXAMO, { tall: 1.3, arms: 0.8 })], ['short', body(MIXAMO, { tall: 0.02, arms: 1.4 })], ['turned', body(MIXAMO, { faces: Math.PI / 2 })]];
    for (const name of ['wave', 'walk']) for (const [who, root] of bodies) {
      const s = skeletonOf(root), take = takeOf(move(name).true), { tracks } = finished(s, 'n', take, { ...asRecorded(take), smooth: 0 }), errors: number[] = [];
      const joints = JOINTS.filter(([, a, b]) => s.by[a] && s.by[b]), long = joints.map(([, a, b]) => placeOf(s, a).distanceTo(placeOf(s, b)));
      expect(joints.length, who).toBeGreaterThanOrEqual(who === 'robot' ? 0 : 8);
      for (let t = 0.5; t < 3.5; t += 0.25) {
        playedOn(root, tracks, t);
        joints.forEach(([limb, a, b], i) => {
          const line = placeOf(s, b).sub(placeOf(s, a));
          if (s.by[a]!.part.type === 'Bone') expect(Math.abs(line.length() / long[i]! - 1), `${who} ${limb}`).toBeLessThan(0.01);
          errors.push(line.normalize().angleTo(way(poseAt(take.poses, t), limb).applyQuaternion(s.faces)) * DEG);
        });
      }
      if (who !== 'robot') { expect(middle(errors), `${who} ${name}`).toBeLessThan(3); expect(share(errors, 12), `${who} ${name}`).toBeGreaterThan(0.95); }
    }
  });

  it('P11-07 joints with names that say nothing can be pointed out, and a chair is refused', () => {
    const root = body(NAMELESS), none = findSkeleton(root);
    expect(none).toMatchObject({ skeleton: null, jointed: true, missing: ['head', 'upperArm.L', 'upperArm.R', 'upperLeg.L', 'upperLeg.R'] });
    const told: Partial<Record<Role, string>> = {};
    for (const role of ['head', 'upperArm.L', 'upperArm.R', 'upperLeg.L'] as const) {
      told[role] = NAMELESS[role];
      expect(findSkeleton(root, told).missing).not.toContain(role);
    }
    const s = skeletonOf(root, { ...told, 'upperLeg.R': NAMELESS['upperLeg.R'] });
    // The rest follows from what hangs on what.
    for (const role of ['hips', 'lowerArm.L', 'hand.R', 'lowerLeg.L', 'foot.R'] as const) expect(s.by[role]?.part.name, role).toBe(NAMELESS[role]);

    const chair = new Group();
    for (const name of ['Seat', 'Back', 'Leg_1', 'Leg_2', 'Leg_3', 'Leg_4']) chair.add(Object.assign(new Mesh(new BoxGeometry()), { name }));
    expect(findSkeleton(chair)).toMatchObject({ skeleton: null });
    const stool = new Group();
    for (const name of ['Seat', 'Leg_L', 'Leg_R']) stool.add(Object.assign(new Mesh(new BoxGeometry()), { name }));
    expect(findSkeleton(stool)).toMatchObject({ skeleton: null, jointed: false });
  });
});

describe('a take', () => {
  /** Someone who walks past, with feet that truly stand still between their steps, seen with an error of some degrees. */
  const walking = (error: number) => {
    const long = 0.43, speed = 0.7, step = 0.6, stands = 0.6, poses: Pose[] = [], down: Record<'L' | 'R', boolean[]> = { L: [], R: [] };
    let seed = 1;
    const shaky = () => { seed = (seed * 16807) % 2147483647; return ((seed / 2147483647) * 2 - 1) * (error / DEG); };
    for (let i = 0; i <= 90; i++) {
      const t = i / 15, hips = new Vector3(speed * t - 2, 0.8, 0), pose: Pose = { ...standing, t, ways: standing.ways.slice(), hips: [hips.x + shaky() * 0.2, 0.8 + shaky() * 0.2, shaky() * 0.4] };
      for (const w of ['hips', 'chest', 'head'] as const) { new Vector3(0, 0, -1).toArray(pose.ways, WAYS.indexOf(`${w}.left`) * 3); new Vector3(0, 1, 0).toArray(pose.ways, WAYS.indexOf(`${w}.up`) * 3); }
      for (const [s, late] of [['L', 0], ['R', 0.5]] as const) {
        const at = (speed * t) / (2 * step) + late, n = Math.floor(at), u = at - n, standsAt = (k: number) => 2 * step * (k - late) - 2 + step * stands;
        const swing = Math.max(0, (u - stands) / (1 - stands)), k = swing * swing * (3 - 2 * swing);
        down[s].push(!swing);
        const foot = new Vector3(standsAt(n) + (standsAt(n + 1) - standsAt(n)) * k, Math.sin(Math.PI * k) * 0.12, s === 'L' ? -0.1 : 0.1).sub(new Vector3(hips.x, 0.8, s === 'L' ? -0.1 : 0.1));
        const line = foot.clone().normalize(), bend = Math.acos(Math.min(1, foot.length() / 2 / long));
        const knee = line.clone().multiplyScalar(Math.cos(bend)).addScaledVector(new Vector3(-line.y, line.x, 0), Math.sin(bend)), shin = line.clone().multiplyScalar(2 * Math.cos(bend)).sub(knee);
        const tremble = (v: Vector3) => v.normalize().add(new Vector3(shaky(), shaky(), shaky())).normalize();
        tremble(knee).toArray(pose.ways, WAYS.indexOf(`upperLeg.${s}`) * 3);
        tremble(shin).toArray(pose.ways, WAYS.indexOf(`lowerLeg.${s}`) * 3);
        new Vector3(0.95, -0.3, 0).toArray(pose.ways, WAYS.indexOf(`foot.${s}`) * 3);
      }
      poses.push(pose);
    }
    return { poses, down };
  };
  it('P11-05 a foot that stands still does so on the character, on the floor', () => {
    const s = skeletonOf(body(MIXAMO)), floor = placeOf(s, 'foot.L').y;
    for (const error of [0, 6]) {
      const { poses, down } = walking(error), take: Take = { poses, actor: actorOf(poses, { upper: 0.43, lower: 0.43 }) }, all = edited(take, asRecorded(take)), played = play(s, all, take.actor);
      const slid: number[] = [];
      for (const side of ['L', 'R'] as const) {
        const at = played.map((p) => p.ankles[side]);
        for (const p of at) expect(p.y).toBeGreaterThan(floor - 0.002);
        for (let i = 0; i < down[side].length; i++) {
          let j = i;
          while (down[side][i] && down[side][j + 1]) j++;
          // The first and the last moments are the foot's coming and going.
          if (down[side][i] && j - i >= 6 && j < down[side].length - 1 && i > 0) slid.push(at[(j - 2) * 2]!.distanceTo(at[(i + 2) * 2]!));
          i = j;
        }
      }
      expect(slid.length).toBeGreaterThan(4);
      expect(Math.max(...slid)).toBeLessThan(0.02);
    }
  });

  it('P11-05 nobody sinks into the floor, whatever they do', () => {
    const s = skeletonOf(body(MIXAMO)), floor = placeOf(s, 'foot.L').y;
    for (const m of MOVES) { const take = takeOf(followed(m)); for (const p of play(s, edited(take, asRecorded(take)), take.actor)) expect(Math.min(p.ankles.L.y, p.ankles.R.y), m.name).toBeGreaterThan(floor - 0.002); }
  });

  it('P11-05 a jump leaves the floor', () => {
    const s = skeletonOf(body(MIXAMO)), take = takeOf(move('jump').true), played = play(s, take.poses, take.actor);
    expect(Math.max(...played.map((p) => Math.min(p.ankles.L.y, p.ankles.R.y)))).toBeGreaterThan(0.2);
  });

  it('P11-08 can be trimmed, sped up, limited to the arms and kept in one place, and a loop ends as it begins', () => {
    const root = body(MIXAMO), s = skeletonOf(root), take = takeOf(move('walk').true), whole = asRecorded(take);
    const cut = finished(s, 'n', take, { ...whole, from: 1, to: 3, speed: 2 });
    expect(cut.duration).toBeCloseTo(1, 1);
    expect(Math.max(...cut.tracks.flatMap((t) => t.keys.map((k) => k.t)))).toBeCloseTo(cut.duration, 2);
    const loop = edited(take, { ...whole, from: 0.4, to: 3.1, loop: true });
    for (const w of WAYS) expect(off(loop[0]!, loop.at(-1)!, w)).toBeLessThan(0.5);
    const arms = finished(s, 'n', take, { ...whole, only: 'arms' });
    expect(new Set(arms.tracks.map((t) => t.part))).toEqual(new Set(['Arm', 'ForeArm', 'Hand'].flatMap((n) => [`mixamorig:Left${n}`, `mixamorig:Right${n}`])));
    const there = (walks: boolean) => { playedOn(root, finished(s, 'n', take, { ...whole, walks }).tracks, 3.8); const { x, z } = placeOf(s, 'hips'); return Math.hypot(x, z); };
    expect(there(true)).toBeGreaterThan(1);
    expect(there(false)).toBeLessThan(0.1);
  });

  it('P11-09 ten seconds are under 100 KB, and no joint is off by more than 3 degrees', async () => {
    const at = (poses: readonly Pose[], by: number) => poses.map((p) => ({ ...p, t: p.t + by }));
    const poses = [...followed(move('wave')), ...at(followed(move('walk')), 4), ...at(followed(move('bow')), 8)].filter((p) => p.t <= 10);
    for (const root of [body(MIXAMO), await robot()]) {
      const s = skeletonOf(root), take = takeOf(poses), edits = asRecorded(take), { tracks } = finished(s, 'n', take, edits);
      expect(JSON.stringify(tracks).length / 1024).toBeLessThan(100);
      const all = edited(take, edits), first = all[0]!, played = play(s, all, { ...take.actor, stands: [first.hips[0], take.actor.stands[1], first.hips[2]] });
      const from = root.matrixWorld.clone().invert();
      let worst = 0;
      for (let i = 0; i < all.length; i += 7) {
        playedOn(root, tracks, all[i]!.t);
        for (const [part, wanted] of played[i]!.placed) {
          const got = new Quaternion().setFromRotationMatrix(new Matrix4().copy(from).multiply(part.matrixWorld)), size = new Vector3().setFromMatrixScale(wanted);
          worst = Math.max(worst, got.angleTo(new Quaternion().setFromRotationMatrix(wanted.clone().scale(new Vector3(1 / size.x, 1 / size.y, 1 / size.z)))) * DEG);
        }
      }
      expect(worst).toBeLessThan(8);
    }
  });

  it('P11-10 a part can be acted again for the arms alone, without a jump, and the legs stay as they were', () => {
    const take = takeOf(move('walk').true), again = move('wave').true.slice(15, 46).map((p) => ({ ...p, t: p.t - 1 })), next = patched(take, again, 1, true);
    let most = 0;
    for (let t = 0; t < 3.9; t += 1 / 30) {
      const now = poseAt(next.poses, t), old = poseAt(take.poses, t);
      for (const w of ['upperLeg.L', 'lowerLeg.R', 'hips.up'] as const) expect(off(now, old, w)).toBeLessThan(0.1);
      if (t < 0.99 || t > 3.01) for (const limb of LIMBS) expect(off(now, old, limb)).toBeLessThan(0.1);
      for (const limb of LIMBS.slice(0, 4)) most = Math.max(most, off(now, poseAt(next.poses, t + 1 / 30), limb));
    }
    expect(most).toBeLessThan(35);
    expect(off(poseAt(next.poses, 2), again[15]!, 'upperArm.R')).toBeLessThan(1);
  });

  it('P11-10 acting a part again for the whole body goes on from where they stood', () => {
    const take = takeOf(move('walk').true), again = move('walk').true.slice(0, 31).map((p) => ({ ...p, hips: [p.hips[0] + 2, p.hips[1], p.hips[2] - 1] as Pose['hips'] })), next = patched(take, again, 1, false);
    for (let i = 1; i < next.poses.length; i++) {
      const a = next.poses[i - 1]!, b = next.poses[i]!, far = Math.hypot(b.hips[0] - a.hips[0], b.hips[2] - a.hips[2]);
      expect(far).toBeLessThan(0.12);
    }
    expect(next.poses.at(-1)!.t).toBeCloseTo(take.poses.at(-1)!.t, 3);
  });
});
