import { Vector3 } from 'three';

/** Poses that nobody planned, within what a body can do. The network learns from these. */

const { sin, cos } = Math, DEG = Math.PI / 180;

/** The same numbers for the same seed, on any computer. */
export const numbers = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The names are those of moves.js. */
export function anyPose(random, facing) {
  const from = (a, b) => a + (b - a) * random(), chance = (share) => random() < share;
  /** From -1 to 1, and mostly near 0. */
  const near = () => (random() + random() + random() - 1.5) / 1.5;
  const p = {
    x: from(-0.5, 0.5), y: 0, z: from(-0.4, 0.4), nod: near() * 0.6, look: near() * 0.9, twist: near() * 0.6,
    side: chance(0.5) ? near() * 0.15 : near() * 0.6, lean: chance(0.6) ? near() * 0.2 : from(-0.3, 1.2), turn: facing + (chance(0.8) ? near() * 0.6 : near() * 2),
  };
  /** A second half that bends by an angle towards a side. */
  const bent = (first, towards, angle) => {
    const across = towards.clone().addScaledVector(first, -towards.dot(first)).normalize();
    return [first, first.clone().multiplyScalar(cos(angle)).addScaledVector(across, sin(angle)).normalize()];
  };
  const arm = (side) => {
    let first;
    if (chance(0.3)) first = new Vector3(side * from(0.05, 0.5), -1, from(-0.35, 0.4)).normalize(); else {
      const up = from(-80, 85) * DEG, round = from(-35, 130) * DEG;
      first = new Vector3(side * cos(up) * cos(round), sin(up), cos(up) * sin(round));
    }
    const angle = (chance(0.3) ? from(0, 25) : from(10, 145)) * DEG;
    return bent(first, new Vector3(-side * from(-0.2, 1), from(-0.5, 1), from(0.1, 1.2)), angle);
  };
  const calm = chance(0.45);
  const loose = (side) => {
    const ahead = (calm ? near() * 18 : from(-25, 100)) * DEG, out = (calm ? from(0, 12) : from(-5, 40)) * DEG, knee = Math.max(0, calm ? near() * 25 : from(-20, 125)) * DEG;
    return bent(new Vector3(side * sin(out), -cos(out) * cos(ahead), sin(ahead) * cos(out)), new Vector3(side * near() * 0.35, 0, -1), knee);
  };
  [p.lua, p.lla] = arm(1);
  [p.rua, p.rla] = arm(-1);
  [p.lul, p.lll] = loose(1);
  [p.rul, p.rll] = loose(-1);
  const mirrored = (v) => new Vector3(-v.x, v.y, v.z);
  if (chance(0.4)) [p.rul, p.rll] = [mirrored(p.lul), mirrored(p.lll)];

  if (chance(0.68)) {
    // Feet that carry the body: put somewhere on the floor, and the knees go where they have to. In parts of a leg.
    const high = chance(0.45) ? from(0.93, 0.995) : from(0.42, 0.97), wide = chance(0.6) ? from(0.02, 0.14) : from(0.1, 0.42), step = chance(0.4) ? 0 : near() * 0.55;
    const lifted = chance(0.4) ? (chance(0.5) ? 1 : -1) : 0, up = from(0.05, 0.75), ahead = from(-0.45, 0.75);
    const standing = (side) => {
      const foot = new Vector3(side * wide, -high + (lifted === side ? up : 0), lifted === side ? ahead : (side * step) / 2);
      const long = Math.min(Math.max(foot.length(), 0.22), 0.995), way = foot.normalize();
      // Both halves are as long, so the knee is as far from one end as from the other.
      const [, knee] = bent(way, new Vector3(side * (0.1 + wide * 2.2 * (1.2 - high)), 0, 1), Math.acos(long));
      return [knee, way.clone().multiplyScalar(2 * long).sub(knee).normalize()];
    };
    [p.lul, p.lll] = standing(1);
    [p.rul, p.rll] = standing(-1);
    if (high < 0.8) p.lean = from(0.1, 1) * (1 - high) * 1.6 + near() * 0.1;
  }
  p.lf = chance(0.6) ? 0 : near() * 0.7;
  p.rf = chance(0.6) ? 0 : near() * 0.7;
  return p;
}

export function between(a, b, share) {
  const k = share * share * (3 - 2 * share);
  return Object.fromEntries(Object.keys(a).map((n) => [n, typeof a[n] === 'number' ? a[n] + (b[n] - a[n]) * k : a[n].clone().lerp(b[n], k).normalize()]));
}
