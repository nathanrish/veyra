import { beforeAll, describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, Object3D, Vector3 } from 'three';
import { bevel, edgesOf, extrude, inset, meshFor, parseScene, type Scene } from '@veyra/core';
import { Physics, startPhysics, STEP, type Controls, type Stage } from '../src/physics.ts';
import { Steps } from '../src/steps.ts';
import { createObject, placeObject } from '../src/view.ts';

beforeAll(startPhysics);

const STILL: Controls = { right: 0, ahead: 0, jump: false };
const AHEAD: Controls = { ...STILL, ahead: 1 };
const floor = { id: 'floor', rotation: [-90, 0, 0], scale: [40, 40, 1], shape: { type: 'plane' }, body: 'solid' };
const hero = { id: 'hero', position: [0, 0.5, 0], shape: { type: 'box' } };

/** A scene as the player would set it up, less the drawing. The camera looks along -Z. */
function world(nodes: object[], extra: object = {}, dress?: (stage: Stage) => void) {
  const scene: Scene = parseScene({
    formatVersion: 1, camera: { position: [0, 3, 8], target: [0, 0, 0] }, nodes, player: { node: 'hero' }, ...extra,
  });
  const root = new Object3D();
  const objects = new Map(scene.nodes.map((n) => { const o = createObject(n); placeObject(o, n); return [n.id, o]; }));
  for (const n of scene.nodes) (n.parent ? objects.get(n.parent)! : root).add(objects.get(n.id)!);
  const stage: Stage = {
    object: (id) => objects.get(id)!, camera: { position: new Vector3(0, 3, 8) }, target: new Vector3(), own: { position: new Vector3(0, 3, 8), target: new Vector3() }, moveShadows() {},
  };
  dress?.(stage);
  let physics = new Physics(scene, stage);
  const touched: string[] = [];
  let falls = 0;
  const go = (seconds: number, controls = STILL, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      const happened = physics.step(controls);
      touched.push(...happened.touched);
      if (happened.fell) falls++;
      physics.show(1);
      each?.();
    }
  };
  const at = (id = 'hero') => objects.get(id)!.getWorldPosition(new Vector3());
  const replace = () => { physics = new Physics(scene, stage, { before: physics }); };
  return { get physics() { return physics; }, replace, stage, objects, go, at, touched, get falls() { return falls; } };
}
const touch = (node: string) => ({ when: { event: 'touch', node }, do: [{ action: 'hide', node }] });

describe('edited shapes', () => {
  it('P6-08 things fall into a hollow, and stay on the rim they were made with', () => {
    const cup = extrude(inset(meshFor('box'), [4], 0.1).mesh, [4], -0.8).mesh;
    const ball = { shape: { type: 'sphere' }, scale: [0.6, 0.6, 0.6], body: 'falling' };
    const w = world([
      { id: 'cup', shape: { type: 'box', mesh: cup }, scale: [4, 2, 4], body: 'solid' }, { id: 'hero', position: [20, 0, 0], shape: { type: 'box' } },
      { id: 'in', ...ball, position: [0.3, 3, 0] }, { id: 'die', position: [0, 5, 0], scale: [0.8, 0.8, 0.8], shape: { type: 'box', mesh: bevel(meshFor('box'), edgesOf(meshFor('box')), 0.1).mesh }, body: 'falling' },
    ]);
    w.go(4);
    expect(w.at('in').y).toBeGreaterThan(-0.4);
    expect(w.at('in').y).toBeLessThan(0.6); // The floor of the hollow is at -0.6, the rim at 1.
    expect(w.at('die').y).toBeGreaterThan(-0.4);
    expect(w.at('die').y).toBeLessThan(1);
  });
  it.each(['solid', 'falling'])('P9-11 a thin post that Rapier finds no skin for can be %s', (body) => {
    const w = world([{ ...floor, position: [0, -0.745, 0] }, { ...hero, position: [4, 0, 0] }, { id: 'post', scale: [0.18, 1.49, 0.03], shape: { type: 'cylinder' }, body }]);
    w.go(3);
    expect(w.at('post').y).toBeGreaterThan(-0.75);
  });
});

describe('the player', () => {
  it('P4-02 walks where the camera looks, at its speed, and turns that way', () => {
    const w = world([floor, hero], { player: { node: 'hero', speed: 3 } });
    w.go(2, AHEAD);
    expect(w.at().z).toBeCloseTo(-5.8, 0);
    expect(w.at().x).toBeCloseTo(0, 2);
    const front = () => new Vector3(0, 0, 1).applyQuaternion(w.objects.get('hero')!.quaternion);
    expect(front().z).toBeCloseTo(-1, 1);
    const before = w.at().x;
    w.go(1, { ...STILL, right: 1 });
    expect(w.at().x - before).toBeCloseTo(2.8, 0);
    expect(front().x).toBeCloseTo(1, 1);
    // Going diagonally is not faster.
    const from = w.at();
    w.go(1, { ...STILL, right: 1, ahead: 1 });
    expect(w.at().distanceTo(from)).toBeLessThan(3.1);
  });
  it('P4-03 jumps as high as chosen, only from the ground, once for each press', () => {
    for (const jump of [0, 1, 3]) {
      const w = world([floor, hero], { player: { node: 'hero', jump } });
      w.go(0.5);
      const ground = w.at().y;
      let top = 0;
      w.go(3, { ...STILL, jump: true }, () => { top = Math.max(top, w.at().y - ground); });
      expect(top).toBeCloseTo(jump, 1);
      expect(w.at().y).toBeCloseTo(ground, 2);
    }
    const w = world([floor, hero]);
    let top = 0;
    let tap = false;
    w.go(0.5);
    for (let i = 0; i < 40; i++) { tap = !tap; w.go(STEP, { ...STILL, jump: tap }, () => { top = Math.max(top, w.at().y); }); }
    expect(top).toBeLessThan(1.8);
  });
  it('P4-03 lands on solid things it can reach', () => {
    const w = world([floor, hero, { id: 'ledge', position: [0, 0.5, -2.2], scale: [4, 1, 2], shape: { type: 'box' }, body: 'solid' }]);
    w.go(0.2);
    w.go(0.45, { ...AHEAD, jump: true });
    w.go(0.6);
    expect(w.at().y).toBeCloseTo(1.52, 1);
  });
  it('P4-03 walks up steps and gentle slopes, but not steep ones', () => {
    const steps = [1, 2, 3, 4].map((i) => ({ id: `step-${i}`, position: [0, i * 0.075, -1.5 - i * 0.6], scale: [3, i * 0.15, 0.6], shape: { type: 'box' }, body: 'solid' }));
    const up = world([floor, hero, ...steps]);
    let top = 0;
    up.go(2, AHEAD, () => { top = Math.max(top, up.at().y); });
    expect(top).toBeCloseTo(1.1, 1);
    const slope = (angle: number) => {
      const w = world([floor, hero, { id: 'slope', position: [0, 0, -5], rotation: [angle, 0, 0], scale: [4, 0.1, 6], shape: { type: 'box' }, body: 'solid' }]);
      w.go(2, AHEAD);
      return w;
    };
    expect(slope(30).at().y).toBeGreaterThan(1.5);
    expect(slope(65).at().y).toBeLessThan(0.7);
    const rest = slope(30);
    rest.go(0.5);
    const { y } = rest.at();
    rest.go(2);
    expect(rest.at().y).toBeCloseTo(y, 2);
  });
  it('P4-02 never gets stuck on flat ground, whatever its size and speed', () => {
    for (const size of [0.1, 0.6, 1, 4]) for (const speed of [0.5, 4, 20]) for (const right of [0, 0.7]) {
      const w = world([floor, { ...hero, position: [0, size, 0], scale: [size, size * 2, size] }], { player: { node: 'hero', speed } });
      w.go(0.5, { ...AHEAD, right });
      const from = w.at();
      w.go(0.4, { ...AHEAD, right });
      expect(w.at().distanceTo(from) / (speed * 0.4)).toBeCloseTo(1, 1);
    }
  });
  it('P4-04 is not squeezed through a corner or a thin wall, even at full speed', () => {
    const wall = (id: string, x: number, z: number, turn: number) => ({ id, position: [x, 1, z], rotation: [0, turn, 0], scale: [30, 4, 0.05], shape: { type: 'box' }, body: 'solid' });
    const w = world([floor, hero, wall('a', 0, -4, 0), wall('b', 4, 0, 90)], { player: { node: 'hero', speed: 50 } });
    w.go(3, { ...AHEAD, right: 1 });
    expect(w.at().x).toBeCloseTo(3.47, 1);
    expect(w.at().z).toBeCloseTo(-3.47, 1);
  });
  it('P4-04 is stopped by solid things, and passes hidden ones and things with no part in the game', () => {
    const wall = { id: 'wall', position: [0, 1, -2], scale: [6, 2, 0.4], shape: { type: 'box' } };
    const stop = (extra: object) => { const w = world([floor, hero, { ...wall, ...extra }]); w.go(2, AHEAD); return w.at().z; };
    expect(stop({ body: 'solid' })).toBeCloseTo(-1.3, 1);
    expect(stop({})).toBeLessThan(-6);
    expect(stop({ body: 'solid', visible: false })).toBeLessThan(-6);
    expect(stop({ body: 'zone' })).toBeLessThan(-6);
  });
  it('P4-04 an imported model blocks with its real shape', () => {
    // An arch: two posts and a beam. A box around it would have no way through.
    const arch = (stage: Stage) => {
      const model = new Group();
      for (const [x, y, w, h] of [[-1.5, 1, 1, 2], [1.5, 1, 1, 2], [0, 2.5, 4, 1]] as const) {
        const post = new Mesh(new BoxGeometry(w, h, 0.5));
        post.position.set(x, y, 0);
        model.add(post);
      }
      stage.object('arch').add(model);
    };
    const through = (x: number) => {
      const w = world([floor, { ...hero, position: [x, 0.5, 0] }, { id: 'arch', position: [0, 0, -3], body: 'solid' }], {}, arch);
      w.go(2, AHEAD);
      return w.at().z;
    };
    expect(through(0)).toBeLessThan(-6);
    expect(through(1.5)).toBeGreaterThan(-2.4);
  });
  it('P4-06 touching happens once for each arrival', () => {
    const coin = { id: 'coin', position: [0, 0.5, -3], shape: { type: 'sphere' } };
    const w = world([floor, hero, coin], { interactions: [touch('coin'), touch('floor')] });
    w.go(1.5, AHEAD);
    w.go(1.5, { ...STILL, ahead: -1 });
    expect(w.touched).toEqual(['floor', 'coin', 'coin']);
    w.objects.get('coin')!.visible = false;
    w.go(2, AHEAD);
    expect(w.touched).toHaveLength(3);
  });
  it('P4-06 standing on or leaning against something counts once', () => {
    const w = world([floor, hero, { id: 'crate', position: [0, 0.5, -2], body: 'falling', shape: { type: 'box' } }, { id: 'wall', position: [0, 1, -4], scale: [6, 2, 0.4], shape: { type: 'box' }, body: 'solid' }],
      { interactions: [touch('crate'), touch('floor'), touch('wall')] });
    w.go(5, AHEAD);
    expect(w.touched.filter((id) => id === 'floor')).toHaveLength(1);
    expect(w.touched.filter((id) => id === 'crate')).toHaveLength(1);
  });
  it('P4-07 falling off the world returns it to the start', () => {
    const w = world([{ ...floor, scale: [4, 4, 1] }, hero]);
    w.go(1.2, AHEAD);
    expect(w.falls).toBe(0);
    w.go(1.2);
    expect(w.falls).toBe(1);
    expect(w.at().x).toBeCloseTo(0, 1);
    expect(w.at().z).toBeCloseTo(0, 1);
    expect(w.at().y).toBeCloseTo(0.5, 1);
  });
  it('P4-08 the camera follows, or stays', () => {
    const follow = world([floor, hero]);
    follow.go(3, AHEAD); follow.go(1.5);
    expect(follow.stage.own.position.z - 8).toBeCloseTo(follow.at().z, 1);
    expect(follow.stage.own.target.z).toBeCloseTo(follow.at().z, 1);
    const fixed = world([floor, hero], { player: { node: 'hero', camera: 'fixed' } });
    fixed.go(3, AHEAD);
    expect(fixed.stage.own.position.toArray()).toEqual([0, 3, 8]);
  });
  it('P5-03 carries on where it was when the scene is changed during play', () => {
    const w = world([floor, hero], {});
    w.go(1, { ...AHEAD, right: 1 });
    const before = w.at();
    const camera = w.stage.own.position.clone();
    w.replace();
    w.go(STEP);
    expect(w.at().distanceTo(before)).toBeLessThan(0.1);
    expect(w.stage.own.position.distanceTo(camera)).toBeLessThan(0.2);
    const size = w.at().y;
    w.go(0.5);
    expect(w.at().y).toBeCloseTo(size, 2);
    w.go(6, AHEAD); // Off the edge, and back to where the game began.
    expect(w.falls).toBe(1);
    w.go(0.1);
    expect(Math.abs(w.at().x)).toBeLessThan(0.1);
  });
  it('works when the player and other things are inside groups that are moved, turned and scaled', () => {
    const w = world([
      floor, { id: 'group', position: [3, 0, 0], rotation: [0, 90, 0], scale: [2, 2, 2] },
      { ...hero, parent: 'group' }, { id: 'hat', parent: 'hero', position: [0, 0.7, 0], shape: { type: 'cylinder' }, body: 'solid' },
    ]);
    w.go(1, AHEAD);
    expect(w.at().x).toBeCloseTo(3, 1);
    expect(w.at().z).toBeCloseTo(-3.7, 0);
  });
});

describe('things', () => {
  it('P4-05 fall, rest on solid things and can be pushed', () => {
    const w = world([floor, hero, { id: 'crate', position: [0, 3, -2], shape: { type: 'box' }, body: 'falling' }]);
    w.go(2);
    expect(w.at('crate').y).toBeCloseTo(0.5, 1);
    w.go(2, AHEAD);
    expect(w.at('crate').z).toBeLessThan(-3);
    expect(w.at('crate').y).toBeGreaterThan(0.4);
  });
  it('P4-05 come to rest, so a finished scene stops costing power', () => {
    const w = world([floor, { id: 'ball', position: [0, 2, 0], shape: { type: 'sphere' }, body: 'falling' }], { player: undefined });
    expect(w.physics.active).toBe(true);
    w.go(6);
    expect(w.physics.active).toBe(false);
  });
  it('a solid thing moved by an animation pushes the player', () => {
    const w = world([floor, hero, { id: 'wall', position: [0, 1, 3], scale: [6, 2, 0.4], shape: { type: 'box' }, body: 'solid' }]);
    const wall = w.objects.get('wall')!;
    w.go(2, STILL, () => { wall.position.z -= 2 * STEP; });
    expect(w.at().z).toBeLessThan(-1.2);
  });
  it('P4-05 what rests on something falls when it is hidden, however long it has rested', () => {
    const w = world([floor, { id: 'table', position: [0, 1, 0], shape: { type: 'box' }, body: 'solid' }, { id: 'ball', position: [0, 2, 0], shape: { type: 'sphere' }, body: 'falling' }], { player: undefined });
    w.go(5);
    expect(w.physics.active).toBe(false);
    w.objects.get('table')!.visible = false;
    expect(w.physics.active).toBe(true); // Or nobody would take the next step.
    w.go(2);
    expect(w.at('ball').y).toBeCloseTo(0.5, 1);
  });
  it('P4-05 what falls out of the world stops costing anything', () => {
    const w = world([{ id: 'edge', position: [5, 0, 0], shape: { type: 'box' }, body: 'solid' }, { id: 'ball', shape: { type: 'sphere' }, body: 'falling' }], { player: undefined });
    w.go(3);
    expect(w.at('ball').y).toBeLessThan(-8);
    expect(w.physics.active).toBe(false);
  });
  it('odd shapes and empty groups do not break anything', () => {
    const w = world([floor, hero,
      { id: 'egg', position: [3, 2, 0], scale: [1, 2, 1], shape: { type: 'sphere' }, body: 'falling' },
      { id: 'pill', position: [-3, 2, 0], scale: [1, 1, 2], shape: { type: 'cylinder' }, body: 'solid' },
      { id: 'flat', position: [5, 2, 0], scale: [1, 0, 1], shape: { type: 'box' }, body: 'solid' },
      { id: 'empty', body: 'solid' }, { id: 'mirror', position: [7, 1, 0], scale: [-1, 1, 1], shape: { type: 'box' }, body: 'falling' }]);
    w.go(2);
    expect(w.at('egg').y).toBeLessThan(1.1);
    expect(w.at('mirror').y).toBeCloseTo(0.5, 1);
  });
});

it('P4-22 the same input gives the same result at any frame rate', () => {
  const play = (rate: number) => {
    const w = world([floor, hero, { id: 'crate', position: [0.2, 0.5, -2], shape: { type: 'box' }, body: 'falling' }]);
    const steps = new Steps(STEP);
    let n = 0;
    for (let frame = 0; frame < rate * 3; frame++) {
      steps.run(1 / rate, () => { n++; w.physics.step({ ...AHEAD, jump: n > 60 && n < 70 }); return true; });
    }
    w.physics.show(1);
    return [n, ...w.at().toArray(), ...w.at('crate').toArray()];
  };
  const [slow, usual, fast] = [play(24), play(60), play(144)];
  expect(usual[0]).toBe(180);
  expect(slow).toEqual(usual);
  expect(fast).toEqual(usual);
});
