import { Box3, Matrix4, Quaternion, Vector3, type Bone, type Mesh, type Object3D } from 'three';

/** Finds a body in a model: which of its joints is a knee and which an elbow, whatever they are called. */

export const ROLES = [
  'hips', 'chest', 'head',
  'upperArm.L', 'lowerArm.L', 'hand.L', 'upperArm.R', 'lowerArm.R', 'hand.R',
  'upperLeg.L', 'lowerLeg.L', 'foot.L', 'toe.L', 'upperLeg.R', 'lowerLeg.R', 'foot.R', 'toe.R',
] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_NAMES: Record<Role, string> = {
  hips: 'Hips', chest: 'Chest', head: 'Head',
  'upperArm.L': 'Left upper arm', 'lowerArm.L': 'Left forearm', 'hand.L': 'Left hand', 'upperArm.R': 'Right upper arm', 'lowerArm.R': 'Right forearm', 'hand.R': 'Right hand',
  'upperLeg.L': 'Left thigh', 'lowerLeg.L': 'Left shin', 'foot.L': 'Left foot', 'toe.L': 'Left toes', 'upperLeg.R': 'Right thigh', 'lowerLeg.R': 'Right shin', 'foot.R': 'Right foot', 'toe.R': 'Right toes',
};
/** Without these there is nobody to act. */
const NEEDED: readonly Role[] = ['head', 'upperArm.L', 'upperArm.R', 'upperLeg.L', 'upperLeg.R'];

type Piece = 'upperArm' | 'lowerArm' | 'hand' | 'upperLeg' | 'lowerLeg' | 'foot' | 'toe' | 'arm' | 'leg' | 'hips' | 'chest' | 'head';
/** In the order they are tried, on a name without its side and without what stands before it in every name. */
const WORDS: readonly [Piece, RegExp][] = [
  ['toe', /^(toe|toes|toebase|ball|toe0)$/],
  ['foot', /^(foot|feet|ankle)$/],
  ['hand', /^(hand|wrist|palm|fist)$/],
  ['lowerArm', /^(lower ?arm|fore ?arm|elbow|arm ?lower|down ?arm)$/],
  ['upperArm', /^(upper ?arm|up ?arm|arm ?upper)$/],
  ['lowerLeg', /^(lower ?leg|low ?leg|down ?leg|calf|shin|knee|leg ?lower)$/],
  ['upperLeg', /^(upper ?leg|up ?leg|thigh|leg ?upper)$/],
  ['arm', /^arm$/], ['leg', /^leg$/],
  ['head', /^head$/], ['hips', /^(hips?|pelvis)$/], ['chest', /^(chest|upper ?chest|torso|body|spine|trunk)$/],
];

/** Splits "mixamorig:LeftUpLeg", "J_Bip_L_UpperLeg", "thigh_l" and "Bip01 R Thigh" into the side and the rest. */
export function readName(name: string): { side: 'L' | 'R' | null; word: string } {
  let words = name.replace(/^.*:/, '').replace(/^mixamorig\d*/i, '').replace(/^(J_Bip|DEF|ORG|Bip\d+|CC_Base|rig)[-_ .]/i, '')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
  let side: 'L' | 'R' | null = null;
  words = words.filter((w) => {
    if (w === 'l' || w === 'left') { side = 'L'; return false; }
    if (w === 'r' || w === 'right') { side = 'R'; return false; }
    return w !== 'c' && !/^0*[01]$/.test(w);
  });
  // "upperarml" is what is left of "upperarm.l" once a dot has been taken out of it.
  if (!side && words.length === 1) {
    const joined = /^(upperarm|lowerarm|forearm|hand|wrist|upperleg|lowerleg|thigh|shin|calf|foot|toes?|arm|leg)([lr])$/.exec(words[0]!);
    if (joined) { side = joined[2] === 'l' ? 'L' : 'R'; words = [joined[1]!]; }
  }
  return { side, word: words.join(' ') };
}

export interface Joint {
  role: Role | null;
  part: Object3D;
  /** Where it turns, before anything has moved, in the model's own space. */
  at: Vector3;
}

export interface Skeleton {
  /** Everything that moves, parents first. */
  joints: Joint[];
  by: Partial<Record<Role, Joint>>;
  /** From standing straight and facing the viewer, to how this model faces: its left, its top and its front. */
  faces: Quaternion;
  /** The model's place in its own space, before anything has moved. */
  rest: Map<Object3D, Matrix4>;
  /** From the hips down to the ankles. */
  legs: number;
}

export type Found = { skeleton: Skeleton; missing: [] } | { skeleton: null; missing: Role[]; /** Whether pressing its joints could help. */ jointed: boolean };

const isBone = (o: Object3D) => (o as Bone).isBone;

/** Looks for a body. "Told" are the joints that the author has pressed, by name. */
export function findSkeleton(root: Object3D, told: Partial<Record<Role, string>> = {}): Found {
  root.updateWorldMatrix(true, true);
  const all: Object3D[] = [];
  root.traverse((o) => { if (o !== root) all.push(o); });
  const boned = all.some(isBone);
  const candidates = all.filter((o) => o.name && (boned ? isBone(o) || o.children.some(isBone) : true));
  const depth = (o: Object3D): number => (o === root || !o.parent ? 0 : 1 + depth(o.parent));

  const pieces = new Map<string, Object3D>();
  for (const o of candidates) {
    const { side, word } = readName(o.name);
    const piece = WORDS.find(([, words]) => words.test(word))?.[0];
    if (!piece) continue;
    const key = side ? `${piece}.${side}` : piece;
    if (!pieces.has(key)) pieces.set(key, o);
  }
  const by = new Map<Role, Object3D>();
  const give = (role: Role, ...keys: string[]) => { for (const k of keys) { const o = pieces.get(k); if (o && !by.has(role) && ![...by.values()].includes(o)) by.set(role, o); } };
  for (const s of ['L', 'R'] as const) {
    // "Leg" is the shin where there is a thigh, and all of the leg where there is none.
    const hasThigh = pieces.has(`upperLeg.${s}`), hasUpper = pieces.has(`upperArm.${s}`);
    give(`upperLeg.${s}`, `upperLeg.${s}`, ...(hasThigh ? [] : [`leg.${s}`]));
    give(`lowerLeg.${s}`, `lowerLeg.${s}`, ...(hasThigh ? [`leg.${s}`] : []));
    give(`foot.${s}`, `foot.${s}`);
    give(`toe.${s}`, `toe.${s}`);
    give(`upperArm.${s}`, `upperArm.${s}`, ...(hasUpper ? [] : [`arm.${s}`]));
    give(`lowerArm.${s}`, `lowerArm.${s}`);
    give(`hand.${s}`, `hand.${s}`);
  }
  give('head', 'head');
  for (const [role, name] of Object.entries(told) as [Role, string][]) {
    const o = all.find((x) => x.name === name);
    if (o) { for (const [r, x] of by) if (x === o) by.delete(r); by.set(role, o); }
  }
  // What hangs on a thigh is a shin, whatever it is called.
  const moves = (o: Object3D) => (boned ? isBone(o) : o.name !== '');
  const reach = (o: Object3D): number => 1 + Math.max(0, ...o.children.filter(moves).map(reach));
  const next = (from: Role, to: Role) => {
    const o = by.get(from);
    if (!o || by.has(to)) return;
    const found = o.children.filter((c) => moves(c) && ![...by.values()].includes(c)).sort((a, b) => reach(b) - reach(a))[0];
    if (found) by.set(to, found);
  };
  for (const s of ['L', 'R'] as const) {
    next(`upperArm.${s}`, `lowerArm.${s}`);
    next(`lowerArm.${s}`, `hand.${s}`);
    next(`upperLeg.${s}`, `lowerLeg.${s}`);
    next(`lowerLeg.${s}`, `foot.${s}`);
    next(`foot.${s}`, `toe.${s}`);
  }
  const missing = NEEDED.filter((r) => !by.has(r));
  if (missing.length) return { skeleton: null, missing, jointed: boned || candidates.length >= 6 };

  // The hips are what holds both legs and all above them, whatever their name.
  const above = (o: Object3D): Object3D[] => { const up: Object3D[] = []; for (let p: Object3D | null = o; p; p = p === root ? null : p.parent) up.push(p); return up; };
  const holds = (roles: Role[]) => { const lines = roles.map((r) => above(by.get(r)!).slice(1)); return lines[0]!.find((o) => lines.every((l) => l.includes(o))) ?? root; };
  if (!by.has('hips')) {
    const named = pieces.get('hips'), common = holds(['upperLeg.L', 'upperLeg.R', 'head']);
    by.set('hips', named && above(by.get('upperLeg.L')!).includes(named) && above(by.get('head')!).includes(named) ? named : common);
  }
  if (!by.has('chest')) {
    const common = holds(['upperArm.L', 'upperArm.R', 'head']), named = pieces.get('chest');
    if (common !== by.get('hips') && !above(by.get('hips')!).includes(common)) by.set('chest', common);
    else if (named && named !== by.get('hips')) by.set('chest', named);
  }

  const inverse = root.matrixWorld.clone().invert();
  const rest = new Map<Object3D, Matrix4>([[root, new Matrix4()]]);
  for (const o of all) rest.set(o, inverse.clone().multiply(o.matrixWorld));
  const place = (o: Object3D) => new Vector3().setFromMatrixPosition(rest.get(o)!);
  const up = middle(place(by.get('head')!)).sub(middle(place(by.get('upperLeg.L')!), place(by.get('upperLeg.R')!))).normalize();
  // Both pairs count, since a model may stand with one foot ahead of the other.
  const left = place(by.get('upperLeg.L')!).sub(place(by.get('upperLeg.R')!)).add(place(by.get('upperArm.L')!)).sub(place(by.get('upperArm.R')!));
  // Models stand along an axis, also those that hunch or lean.
  const straight = (v: Vector3) => [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].map((a) => a.multiplyScalar(Math.sign(v.dot(a)) || 1)).reduce((best, a) => (a.dot(v) > best.dot(v) ? a : best));
  up.copy(straight(up));
  left.addScaledVector(up, -left.dot(up)).normalize();
  if (straight(left).dot(left) > 0.8) left.copy(straight(left));
  const faces = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(left, up, new Vector3().crossVectors(left, up)));

  const roleOf = new Map([...by].map(([role, o]) => [o, role]));
  const joints: Joint[] = all.concat(roleOf.has(root) ? [root] : []).filter((o) => roleOf.has(o) || isBone(o)).sort((a, b) => depth(a) - depth(b))
    .map((part) => ({ part, role: roleOf.get(part) ?? null, at: place(part) }));
  const found = Object.fromEntries(joints.filter((j) => j.role).map((j) => [j.role, j])) as Partial<Record<Role, Joint>>;
  for (const joint of joints) if (joint.role && !isBone(joint.part) && /Arm|Leg/.test(joint.role)) joint.at.copy(top(joint, inverse, up));
  const ankle = (s: 'L' | 'R') => found[`foot.${s}`]?.at ?? found[`lowerLeg.${s}`]?.at ?? place(root);
  const legs = Math.max(1e-3, middle(found['upperLeg.L']!.at, found['upperLeg.R']!.at).sub(middle(ankle('L'), ankle('R'))).dot(up));
  return { skeleton: { joints, by: found, faces, rest, legs }, missing: [] };
}

const middle = (...points: Vector3[]) => points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);

/** A solid piece turns at its upper end, unless it was made to turn near there already. */
function top({ part, at }: Joint, inverse: Matrix4, up: Vector3): Vector3 {
  const mesh = part as Mesh;
  if (!mesh.isMesh) return at;
  mesh.geometry.computeBoundingBox();
  const box = new Box3().copy(mesh.geometry.boundingBox!).applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
  const centre = box.getCenter(new Vector3()), size = box.getSize(new Vector3());
  const half = (Math.abs(size.x * up.x) + Math.abs(size.y * up.y) + Math.abs(size.z * up.z)) / 2;
  return at.clone().sub(centre).dot(up) > half * 0.5 || half < size.length() / 3.6 ? at : centre.addScaledVector(up, half);
}
