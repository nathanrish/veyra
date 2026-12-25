import { Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { turnOf, way, type Pose } from './body.ts';
import type { Joint, Role, Skeleton } from './skeleton.ts';

/** Gives an actor's pose to a character. Only directions are taken over, so no limb changes its length. */

/** How the actor stood at rest: where their hips were, and how long their legs are. */
export interface Actor { stands: [number, number, number]; legs: number }

/** Where a thing goes, in the model's own space. */
export type Placed = Map<Object3D, Matrix4>;

const ONE = new Vector3(1, 1, 1);
type Side = 'L' | 'R';

export interface Performance { placed: Placed; ankles: Record<Side, Vector3>; hips: Vector3 }

/** Where a leg should end instead, and by how much. */
export type Pins = Partial<Record<Side, { at: Vector3; share: number }>>;

export function perform({ joints, by, faces, rest, legs }: Skeleton, pose: Pose, actor: Actor, { height, pins = {} }: { height?: number; pins?: Pins } = {}): Performance {
  const back = faces.clone().invert();
  /** The same direction or turn, for a body that faces another way. */
  const toModel = (v: Vector3) => v.applyQuaternion(faces);
  const turn = (what: 'hips' | 'chest' | 'head') => faces.clone().multiply(turnOf(pose, what)).multiply(back);

  const turns = new Map<Joint, Quaternion>(), places = new Map<Joint, Vector3>();
  const size = legs / actor.legs;
  const hips = by.hips!, hipsTurn = turn('hips');
  const moved = toModel(new Vector3(...pose.hips).sub(new Vector3(...actor.stands)).multiplyScalar(size));
  if (height !== undefined) { const up = toModel(new Vector3(0, 1, 0)); moved.addScaledVector(up, height - moved.dot(up)); }
  // It is the middle between the legs that was followed, not where the model happens to turn.
  const middle = by['upperLeg.L']!.at.clone().add(by['upperLeg.R']!.at).multiplyScalar(0.5);
  const hipsAt = middle.clone().add(moved);
  const carry = (joint: Joint, turned: Quaternion, from: Vector3, to: Vector3) => {
    turns.set(joint, turned);
    places.set(joint, joint.at.clone().sub(from).applyQuaternion(turned).add(to));
  };
  carry(hips, hipsTurn, middle, hipsAt);

  const chest = by.chest ?? hips, chestTurn = by.chest ? turn('chest') : hipsTurn;
  if (by.chest) {
    // What lies between the hips and the chest shares the bend.
    const line: Joint[] = [];
    for (let o = by.chest.part.parent; o && o !== hips.part; o = o.parent) { const j = joints.find((x) => x.part === o); if (j) line.unshift(j); if (!o.parent) break; }
    const inside = by.chest.part.parent === hips.part || line.length > 0 ? line : [];
    let last = hips;
    [...inside, by.chest].forEach((j, i, all) => { carry(j, hipsTurn.clone().slerp(chestTurn, (i + 1) / all.length), last.at, places.get(last)!); last = j; });
  }

  // A neck turns half as far as the head.
  const head = by.head!, headTurn = turn('head');
  let holds = chest;
  const neck: Joint[] = [];
  for (let o = head.part.parent; o && o !== chest.part && o !== hips.part; o = o.parent) { const j = joints.find((x) => x.part === o); if (j && !turns.has(j)) neck.unshift(j); if (!o.parent) break; }
  neck.forEach((j, i) => { carry(j, chestTurn.clone().slerp(headTurn, (i + 1) / (neck.length + 1)), holds.at, places.get(holds)!); holds = j; });
  carry(head, headTurn, holds.at, places.get(holds)!);

  const ankles = {} as Record<Side, Vector3>;
  const limb = (names: [Role, Role, Role], from: Joint, ways: [Vector3, Vector3], pin?: Pins[Side]): { end: Vector3; turned: Quaternion } => {
    const [upper, lower, end] = names.map((n) => by[n]);
    const base = turns.get(from)!, at = places.get(from)!;
    const root = upper!.at.clone().sub(from.at).applyQuaternion(base).add(at);
    const down = toModel(new Vector3(0, -1, 0));
    const first = lower ? lower.at.clone().sub(upper!.at) : end ? end.at.clone().sub(upper!.at) : down.clone();
    const second = lower ? (end ? end.at.clone().sub(lower.at) : first.clone()) : null;
    let [a, b] = ways as [Vector3, Vector3];
    if (!second) a = a.clone().multiplyScalar(0.5).add(b.clone().multiplyScalar(0.5)).normalize();
    else if (pin) [a, b] = reach(root, pin, a, b, first.length(), second.length());
    const swing = (rest: Vector3, wanted: Vector3, held: Quaternion) => new Quaternion().setFromUnitVectors(rest.clone().normalize().applyQuaternion(held), wanted).multiply(held);
    const one = swing(first, a, base);
    turns.set(upper!, one);
    places.set(upper!, root);
    let tip = first.clone().applyQuaternion(one).add(root), turned = one;
    if (lower && second) {
      turned = swing(second, b, one);
      turns.set(lower, turned);
      places.set(lower, tip);
      tip = second.clone().applyQuaternion(turned).add(tip);
    }
    if (end) { turns.set(end, turned); places.set(end, tip); }
    return { end: tip, turned };
  };
  for (const s of ['L', 'R'] as const) {
    const look = (w: 'upperArm' | 'lowerArm' | 'upperLeg' | 'lowerLeg') => toModel(way(pose, `${w}.${s}`));
    limb([`upperArm.${s}`, `lowerArm.${s}`, `hand.${s}`], chest, [look('upperArm'), look('lowerArm')]);
    const leg = limb([`upperLeg.${s}`, `lowerLeg.${s}`, `foot.${s}`], hips, [look('upperLeg'), look('lowerLeg')], pins[s]);
    ankles[s] = leg.end;
    const foot = by[`foot.${s}`], toe = by[`toe.${s}`];
    if (foot) {
      // Straight ahead and level is how a foot rests, whichever way its bone was drawn.
      const ahead = toModel(new Vector3(0, 0, 1)), wanted = toModel(way(pose, `foot.${s}`));
      const level = turns.get(foot)!, now = ahead.clone().applyQuaternion(level);
      const flat = toModel(footLevel(way(pose, `foot.${s}`)));
      const t = new Quaternion().setFromUnitVectors(now, flat.lengthSq() ? flat : wanted).multiply(level);
      turns.set(foot, t);
      if (toe) { turns.set(toe, t); places.set(toe, toe.at.clone().sub(foot.at).applyQuaternion(t).add(places.get(foot)!)); }
    }
  }

  const placed: Placed = new Map();
  for (const joint of joints) {
    const before = rest.get(joint.part)!, t = turns.get(joint);
    // A timeline can only turn what has a name. What hangs on the rest makes up for it.
    if (t && joint.part.name && joint.part.parent && rest.has(joint.part.parent)) {
      const to = places.get(joint)!;
      placed.set(joint.part, new Matrix4().compose(to, t, ONE).multiply(new Matrix4().makeTranslation(-joint.at.x, -joint.at.y, -joint.at.z)).multiply(before));
    }
  }
  return { placed, ankles, hips: moved };
}

/** From ankle to toes a foot at rest points downwards. That angle is a shape of the foot, not a pose. */
const REST_FOOT = 0.3;
function footLevel(v: Vector3): Vector3 {
  const flat = Math.hypot(v.x, v.z);
  if (flat < 1e-3) return v.clone();
  const angle = Math.atan2(v.y, flat) + REST_FOOT;
  return new Vector3((v.x / flat) * Math.cos(angle), Math.sin(angle), (v.z / flat) * Math.cos(angle));
}

/** Bends a leg so that it ends where a foot should stay, with the knee on the side where it was. */
function reach(from: Vector3, { at, share }: { at: Vector3; share: number }, a: Vector3, b: Vector3, la: number, lb: number): [Vector3, Vector3] {
  const end = from.clone().addScaledVector(a, la).addScaledVector(b, lb).lerp(at, share);
  const line = end.sub(from), far = Math.min(Math.max(line.length(), Math.abs(la - lb) + 1e-4), (la + lb) * 0.9999);
  line.normalize();
  const knee = a.clone().addScaledVector(line, -a.dot(line));
  if (knee.lengthSq() < 1e-6) knee.crossVectors(line, new Vector3(1, 0, 0));
  knee.normalize();
  const cos = Math.min(1, Math.max(-1, (la * la + far * far - lb * lb) / (2 * la * far)));
  const first = line.clone().multiplyScalar(cos).addScaledVector(knee, Math.sqrt(1 - cos * cos));
  return [first, line.multiplyScalar(far).addScaledVector(first, -la).normalize()];
}
