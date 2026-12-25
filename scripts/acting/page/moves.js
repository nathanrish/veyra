import { Quaternion, Vector3 } from 'three';

/** Ten moves whose true joints are known, to measure with. Nothing is taught from them. */

const { sin, cos, PI } = Math;
const to = (x, y, z) => new Vector3(x, y, z).normalize();
/** From 0 to 1 between two moments, gently. */
const ease = (a, b, t) => { const u = Math.min(Math.max((t - a) / (b - a), 0), 1); return u * u * (3 - 2 * u); };
const mix = (a, b, share) => a.clone().lerp(b, share).normalize();

/**
 * How someone stands: which way each limb points, in the hips' own space (they look along z, and their left is x),
 * and the other turns in radians. In the names l and r are sides, ua and la the arms, ul and ll the legs, and lf and rf the feet.
 */
const still = () => ({
  x: 0, y: 0, z: 0, turn: 0, lean: 0, side: 0, twist: 0, nod: 0, look: 0,
  lua: to(0.25, -1, 0.02), lla: to(0.12, -1, 0.2), rua: to(-0.25, -1, 0.02), rla: to(-0.12, -1, 0.2),
  lul: to(0.06, -1, 0.03), lll: to(0.03, -1, -0.03), rul: to(-0.06, -1, 0.03), rll: to(-0.03, -1, -0.03),
});
const down = (x, angle) => to(x, -cos(angle), sin(angle));

/** For each move how many seconds it lasts, and the pose at a moment. */
export const MOVES = {
  wave: [4, (t) => {
    const p = still(), k = ease(0.4, 1, t) - ease(3.2, 3.8, t);
    p.rua = mix(p.rua, to(-1, 0.15, 0.2), k);
    p.rla = mix(p.rla, to(-0.35 + 0.45 * sin(t * 9), 1, 0.25), k);
    p.look = 0.2 * k;
    return p;
  }],
  walk: [4, (t) => {
    const p = still(), a = (t * 2 * PI) / 1.1, leg = (at) => [0.42 * sin(a + at), 0.15 + 0.68 * Math.max(0, cos(a + at))];
    const [l, leftKnee] = leg(0), [r, rightKnee] = leg(PI), arm = 0.5 * sin(a + PI);
    Object.assign(p, { lul: down(0.05, l), lll: down(0.03, l - leftKnee), rul: down(-0.05, r), rll: down(-0.03, r - rightKnee) });
    Object.assign(p, { lua: down(0.16, arm), lla: down(0.08, arm + 0.5), rua: down(-0.16, -arm), rla: down(-0.08, -arm + 0.5) });
    Object.assign(p, { turn: 0.6, x: -0.9 + 0.45 * t, z: -0.6 + 0.3 * t, twist: 0.1 * sin(a) });
    return p;
  }],
  crouch: [4, (t) => {
    const p = still(), k = 0.5 - 0.5 * cos((t * PI) / 2), hip = 1.5 * k, knee = 1.9 * k, ahead = to(0, 0, 1);
    Object.assign(p, { lul: down(0.25 * k + 0.06, hip), lll: down(0.05, hip - knee), rul: down(-0.25 * k - 0.06, hip), rll: down(-0.05, hip - knee), lean: 0.5 * k });
    Object.assign(p, { lua: mix(p.lua, to(0.1, -0.1, 1), k), lla: mix(p.lla, ahead, k), rua: mix(p.rua, to(-0.1, -0.1, 1), k), rla: mix(p.rla, ahead, k) });
    return p;
  }],
  cross: [4, (t) => {
    const p = still(), k = ease(0.5, 1.3, t) - ease(3, 3.7, t);
    Object.assign(p, { lua: mix(p.lua, to(0.25, -1, 0.45), k), lla: mix(p.lla, to(-1, 0.15, 0.35), k), rua: mix(p.rua, to(-0.25, -1, 0.5), k), rla: mix(p.rla, to(1, 0.05, 0.5), k) });
    return p;
  }],
  turn: [5, (t) => ({ ...still(), turn: 2 * PI * ease(0.5, 4.5, t), lua: to(0.6, -1, 0.1), rua: to(-0.6, -1, 0.1) })],
  jump: [3, (t) => {
    const p = still(), u = t % 1.5, k = ease(0, 0.4, u) - ease(0.45, 0.65, u) + 0.7 * (ease(1, 1.12, u) - ease(1.15, 1.45, u)), hip = 0.9 * k, knee = 1.7 * k;
    Object.assign(p, { lul: down(0.06, hip), lll: down(0.03, hip - knee), rul: down(-0.06, hip), rll: down(-0.03, hip - knee), lean: 0.4 * k });
    const up = ease(0.45, 0.7, u) - ease(1, 1.3, u), flies = u - 0.6;
    Object.assign(p, { lua: mix(p.lua, to(0.5, 1, 0.1), up), lla: mix(p.lla, to(0.2, 1, 0.1), up), rua: mix(p.rua, to(-0.5, 1, 0.1), up), rla: mix(p.rla, to(-0.2, 1, 0.1), up) });
    p.y = flies > 0 && flies < 0.45 ? 4.9 * flies * (0.45 - flies) : 0;
    return p;
  }],
  punch: [4, (t) => {
    const p = still(), l = Math.max(0, sin(t * 5)), r = Math.max(0, -sin(t * 5));
    Object.assign(p, { lua: mix(to(0.3, -1, 0.35), to(0.05, 0.05, 1), l), lla: mix(to(-0.2, 0.8, 0.7), to(0, 0.05, 1), l) });
    Object.assign(p, { rua: mix(to(-0.3, -1, 0.35), to(-0.05, 0.05, 1), r), rla: mix(to(0.2, 0.8, 0.7), to(0, 0.05, 1), r) });
    Object.assign(p, { lul: to(0.1, -1, 0.25), lll: to(0.05, -1, -0.1), rul: to(-0.1, -1, -0.2), rll: to(-0.05, -1, -0.35), turn: 0.35, twist: 0.3 * (r - l) });
    return p;
  }],
  stretch: [4, (t) => {
    const p = still(), k = ease(0.2, 1, t);
    Object.assign(p, { lua: mix(p.lua, to(0.35, 1, 0), k), lla: mix(p.lla, to(-0.1, 1, 0.05), k), rua: mix(p.rua, to(-0.35, 1, 0), k), rla: mix(p.rla, to(0.1, 1, 0.05), k) });
    p.side = 0.5 * sin((t - 1) * PI * 0.7) * k;
    return p;
  }],
  kick: [4, (t) => {
    const k = Math.max(0, sin(t * PI)), hip = 1.35 * k;
    return { ...still(), rul: down(-0.08, hip), rll: down(-0.03, hip - 0.8 * (1 - k)), lua: to(0.9, -0.5, 0.3), rua: to(-0.9, -0.5, -0.3), turn: -0.5, lean: -0.25 * k };
  }],
  bow: [4, (t) => {
    const p = still(), k = ease(0.4, 1.5, t) - ease(2.5, 3.6, t);
    Object.assign(p, { lua: mix(p.lua, to(0.3, -0.2, 1), k), rua: mix(p.rua, to(-0.4, -1, -0.4), k), rla: mix(p.rla, to(0.7, -0.5, 0.3), k), turn: 0.7, lean: 1.2 * k });
    return p;
  }],
};

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const about = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle);
/** How far an ankle is above the floor. */
const ANKLE = 0.072;

/** Puts a figure in a pose. Its bones all rest without a turn of their own. */
export function strike(bones, p) {
  const bone = (name) => bones[`mixamorig${name}`], hips = bone('Hips'), chest = new Quaternion();
  for (const b of Object.values(bones)) b.quaternion.identity();
  hips.quaternion.copy(about(Y, p.turn));
  for (const name of ['Spine', 'Spine1', 'Spine2']) {
    bone(name).quaternion.copy(about(X, p.lean / 3)).multiply(about(Z, p.side / 3)).multiply(about(Y, p.twist / 3));
    chest.multiply(bone(name).quaternion);
  }
  bone('Head').quaternion.copy(about(Y, p.look)).multiply(about(X, p.nod));
  /** Points both halves of a limb, held by what is turned like this. Answers with how the lower half is turned. */
  const limb = (upper, lower, end, first, second, held) => {
    const at = (name) => bone(name).position.clone().normalize(), inside = (v, turn) => v.clone().applyQuaternion(turn.clone().invert());
    bone(upper).quaternion.setFromUnitVectors(at(lower), inside(first, held));
    const turned = held.clone().multiply(bone(upper).quaternion);
    bone(lower).quaternion.setFromUnitVectors(at(end), inside(second, turned));
    return turned.multiply(bone(lower).quaternion);
  };
  for (const [side, s] of [['Left', 'l'], ['Right', 'r']]) {
    // Arms are given as if the back were straight.
    const along = (v) => v.clone().applyQuaternion(chest);
    limb(`${side}Arm`, `${side}ForeArm`, `${side}Hand`, along(p[`${s}ua`]), along(p[`${s}la`]), chest);
    const shin = limb(`${side}UpLeg`, `${side}Leg`, `${side}Foot`, p[`${s}ul`], p[`${s}ll`], new Quaternion());
    bone(`${side}Foot`).quaternion.copy(shin.invert()).multiply(about(X, p[`${s}f`] ?? 0));
  }
  // The lower foot stands on the floor, unless they jump.
  hips.position.x = p.x;
  hips.position.z = p.z;
  hips.updateMatrixWorld(true);
  const low = Math.min(...['LeftFoot', 'RightFoot'].map((name) => bone(name).getWorldPosition(new Vector3()).y));
  hips.position.y += ANKLE - low + p.y;
  hips.updateMatrixWorld(true);
}
