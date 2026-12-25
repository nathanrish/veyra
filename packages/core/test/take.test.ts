import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  Director, Journey, parseScene, poseFrom, poseInTake, SceneError, secondsOf, steadied, takeOf, type Moment, type Pose, type Shot, type Stop, type Turn,
} from '../src/index.ts';

const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const turn = (q: Quaternion) => q.toArray() as Turn;
/** The camera as the player draws with it. */
function drawn({ position, target, roll = 0 }: Pose): PerspectiveCamera {
  const camera = new PerspectiveCamera();
  camera.position.set(...position);
  camera.lookAt(new Vector3(...target));
  camera.rotateZ(roll);
  return camera;
}
const SHOT = { position: [1, 1.6, 4], target: [1, 1.6, -1], fov: 40 } satisfies Partial<Shot>;

/** Ten seconds of walking in a curve while looking around, as smooth as a rail, or held in a shaking hand. */
function walk(shake: number): Moment[] {
  return Array.from({ length: 601 }, (_, i) => {
    const t = i / 60, wave = (hz: number, start: number) => Math.sin(2 * Math.PI * hz * t + start) * shake;
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 2 + Math.sin(t * 0.6)); // Passes half a turn, where a turn is stored as its opposite.
    q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), wave(5, 1) * 0.5)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.3 + wave(4, 2) * 0.5));
    return { t, position: [2 * Math.sin(t * 0.5) + wave(4, 0), 1.6 + wave(6, 3), 2 * Math.cos(t * 0.5) + wave(5, 5)], turn: turn(q) };
  });
}
const spread = (list: number[]) => Math.sqrt(list.reduce((s, v) => s + v * v, 0) / list.length);

describe('a filmed shot', () => {
  it('P11-17 every way of holding the camera is drawn as it was held, also on its side and straight down', () => {
    const next = random(3);
    const held = Array.from({ length: 300 }, () => new Quaternion(next() - 0.5, next() - 0.5, next() - 0.5, next() - 0.5).normalize());
    for (const x of [-Math.PI / 2, Math.PI / 2]) for (const z of [0, 1, -2]) held.push(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), z).premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), x)));
    for (const q of held) expect(drawn(poseFrom([1, 2, 3], turn(q), 5, 40)).quaternion.angleTo(q)).toBeLessThan(0.003);
  });

  it('P11-17 a kept take plays as it was filmed, whatever pace the phone sent at', () => {
    const next = random(5), all = walk(0.01);
    const sent = all.filter((m, i) => i === 0 || i === 600 || next() < 0.7);
    const take = takeOf(sent, 0);
    expect(secondsOf(take)).toBeCloseTo(10, 1);
    for (const { t, position, turn: q } of all.filter((_, i) => i % 7 === 0)) {
      const camera = drawn(poseInTake(SHOT, take, t));
      const wanted = new Vector3(...position).sub(new Vector3(...all[0]!.position)).add(new Vector3(...SHOT.position));
      expect(camera.position.distanceTo(wanted)).toBeLessThan(0.012);
      expect(camera.quaternion.angleTo(new Quaternion(...q))).toBeLessThan(0.02);
    }
    expect(poseInTake(SHOT, take, 99)).toEqual(poseInTake(SHOT, take, secondsOf(take)));
    expect(JSON.stringify(take).length).toBeLessThan(20_000);
  });

  it('P11-16 steadying takes out the shake and leaves the walk where it was', () => {
    const rail = takeOf(walk(0), 0).moves, shaken = takeOf(walk(0.02), 0);
    const off = (moves: readonly number[], from: number, to: number) => spread(moves.flatMap((v, i) => (i % 7 >= from && i % 7 < to ? [v - rail[i]!] : [])));
    // A take is measured from where it began, so a shake at that moment has moved all of it. That is not counted.
    const level = (moves: readonly number[]) => { const mean = [0, 1, 2].map((j) => moves.reduce((s, v, i) => s + (i % 7 === j ? v - rail[i]! : 0), 0) / (moves.length / 7)); return moves.map((v, i) => v - (mean[i % 7] ?? 0)); };
    const calm = steadied({ ...shaken, steady: 0.5 });
    expect(off(level(calm), 0, 3)).toBeLessThan(0.2 * off(level(shaken.moves), 0, 3));
    expect(off(calm, 3, 7)).toBeLessThan(0.2 * off(shaken.moves, 3, 7));
    const strongest = steadied({ rate: 30, moves: rail, steady: 1 });
    for (let i = 0; i < rail.length; i += 7) expect(Math.hypot(...[0, 1, 2].map((j) => strongest[i + j]! - rail[i + j]!))).toBeLessThan(0.05);
    // What was filmed is kept, so less can be asked for later.
    expect(steadied({ ...shaken, steady: 0 })).toBe(shaken.moves);
  });

  it('P11-17 P11-18 it plays from when it is shown, and stands still with reduced motion', () => {
    const take = takeOf(walk(0), 0), still: Pose = { position: [9, 9, 9], target: [0, 0, 0], fov: 40 };
    const stops: Stop[] = [
      { camera: 'still', arrive: { seconds: 0, ease: 'linear' }, next: { event: 'after', seconds: 1 } },
      { camera: 'filmed', arrive: { seconds: 0.5, ease: 'linear' }, next: { event: 'after', seconds: 10 } },
      { camera: 'still', arrive: { seconds: 0, ease: 'linear' }, next: { event: 'tap' } },
    ];
    for (const calm of [false, true]) {
      const director = new Director(() => still, calm);
      const journey = new Journey({
        stops, director, calm, value: () => 0, look: (id, played) => (id === 'still' ? still : poseInTake(SHOT, take, played)), lasts: (id) => (id === 'still' ? 0 : secondsOf(take)),
      });
      const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 100); i++) { director.advance(0.01); journey.advance(0.01); director.pose(); } return director.pose(); };
      run(1 + (calm ? 0 : 0.5));
      expect([journey.at, director.active]).toEqual([1, !calm]);
      for (const played of [3, 6, 9]) {
        const { position } = run(3), wanted = poseInTake(SHOT, take, calm ? 0 : played).position;
        position.forEach((v, i) => expect(v).toBeCloseTo(wanted[i]!, 1));
      }
      run(2);
      expect(director.pose()).toEqual(still);
    }
  });

  it('P11-17 a scene says what a take has to be', () => {
    const scene = (change: object) => ({ formatVersion: 1, name: 'x', nodes: [{ id: 'box', shape: { type: 'box' } }], cameras: [{ id: 'c', ...SHOT, take: { rate: 30, moves: new Array(14).fill(0) }, ...change }] });
    expect(parseScene(scene({})).cameras[0]!.take!.steady).toBe(0);
    for (const bad of [{ lookAt: 'box' }, { take: { rate: 30, moves: new Array(15).fill(0) } }, { take: { rate: 30, moves: new Array(20_000).fill(0) } }, { take: { rate: 30, moves: [] } }]) expect(() => parseScene(scene(bad))).toThrow(SceneError);
  });
});
