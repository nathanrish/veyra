import { beforeAll, describe, expect, it } from 'vitest';
import { Object3D, Quaternion, Vector3 } from 'three';
import { addThing, parseScene, removeNode, updateNode, type Kind, type Scene } from '@veyra/core';
import { Physics, startPhysics, STEP, type Controls, type Stage } from '../src/physics.ts';
import * as works from '../src/things.ts';
import { createObject, placeObject } from '../src/view.ts';

beforeAll(startPhysics);

const STILL: Controls = { right: 0, ahead: 0, jump: false };
const AHEAD: Controls = { ...STILL, ahead: 1 };
const BACK: Controls = { ...STILL, ahead: -1 };
const floor = { id: 'floor', rotation: [-90, 0, 0], scale: [200, 200, 1], shape: { type: 'plane' }, body: 'solid' };
const hero = (x: number, z: number) => ({ id: 'hero', position: [x, 0.5, z], scale: [0.7, 1, 0.7], shape: { type: 'box' } });
const bare = (nodes: object[], extra: object = {}): Scene => parseScene({ formatVersion: 1, nodes: [floor, ...nodes], ...extra });

/** Plays a scene as the player does, less the drawing. The camera looks along -Z. */
function run(first: Scene) {
  let scene = first;
  const root = new Object3D();
  let objects = new Map<string, Object3D>();
  const stage: Stage = {
    object: (id) => objects.get(id)!, camera: { position: new Vector3(0, 3, 8) }, target: new Vector3(), own: { position: new Vector3(0, 3, 8), target: new Vector3() }, moveShadows() {},
  };
  const dress = () => {
    const before = objects;
    objects = new Map(scene.nodes.map((n) => {
      const old = before.get(n.id);
      if (old) return [n.id, old];
      const o = createObject(n);
      placeObject(o, n);
      return [n.id, o];
    }));
    for (const [id, o] of before) if (!objects.has(id)) o.removeFromParent();
    for (const n of scene.nodes) (n.parent ? objects.get(n.parent)! : root).add(objects.get(n.id)!);
  };
  dress();
  let things = new works.Things(scene, stage);
  let physics = new Physics(scene, stage, { works });
  const opened: string[] = [], touched: string[] = [];
  return {
    get things() { return things; }, get physics() { return physics; }, get scene() { return scene; }, objects: (id: string) => objects.get(id)!, opened, touched, stage,
    go(seconds: number, controls: Controls | (() => Controls) = STILL, each?: () => void) {
      for (let i = 0; i < Math.round(seconds / STEP); i++) {
        opened.push(...things.step(STEP, physics.visitor, physics.inTheWay));
        touched.push(...physics.step(typeof controls === 'function' ? controls() : controls).touched);
        physics.show(1);
        each?.();
      }
    },
    change(next: Scene) {
      const old = physics;
      const was = new Map(scene.nodes.map((n) => [n.id, n]));
      scene = next;
      dress();
      for (const n of scene.nodes) { const o = was.get(n.id); if (o && o !== n) placeObject(objects.get(n.id)!, n); }
      things = new works.Things(scene, stage, things);
      physics = new Physics(scene, stage, { works, before: old });
      old.dispose();
    },
    at: (id: string) => objects.get(id)!.getWorldPosition(new Vector3()),
    facing: (id: string) => { const f = new Vector3(0, 0, 1).applyQuaternion(objects.get(id)!.getWorldQuaternion(new Quaternion())); return Math.atan2(f.x, f.z); },
  };
}

const withDoor = (nodes: object[], extra: object = {}, kind: Partial<Kind> = {}) => {
  const { scene, id } = addThing(bare(nodes, extra), 'door', [0, 0, 0]);
  const door = scene.nodes.find((n) => n.id === id)!;
  return { scene: updateNode(scene, id, { kind: { ...door.kind!, ...kind } as Kind }), id, leaf: (door.kind as Extract<Kind, { is: 'door' }>).leaf! };
};
/** Degrees the leaf has turned, more than zero towards -Z for hinges on the left. */
const angleOf = (o: Object3D) => { const f = new Vector3(1, 0, 0).applyQuaternion(o.quaternion); return (Math.atan2(-f.z, f.x) * 180) / Math.PI; };

describe('doors', () => {
  it('P9-02 opens away from the player on both sides, to its limit, and shuts behind them', () => {
    for (const [z, way] of [[4, 1], [-4, -1]] as const) for (const hinge of ['left', 'right'] as const) {
      const { scene, id, leaf } = withDoor([hero(0, z)], { player: { node: 'hero' } }, { hinge, widest: 80 } as Partial<Kind>);
      const w = run(scene);
      let widest = 0;
      w.go(2.2, z > 0 ? AHEAD : BACK, () => { const a = angleOf(w.objects(leaf)) * (hinge === 'left' ? 1 : -1); if (Math.abs(a) > Math.abs(widest)) widest = a; });
      expect(Math.sign(w.at('hero').z)).toBe(-Math.sign(z)); // Through, and out on the other side.
      expect(Math.abs(w.at('hero').x)).toBeLessThan(0.3);
      expect(widest * way).toBeGreaterThan(79);
      expect(widest * way).toBeLessThan(81);
      w.go(3);
      expect(w.things.isOpen(id)).toBe(false);
      expect(w.opened).toEqual([id]);
    }
  });
  it('P9-02 never turns into its own frame', () => {
    const { scene, id, leaf } = withDoor([], {}, { widest: 110 } as Partial<Kind>);
    const w = run(scene);
    const door = scene.nodes.find((n) => n.id === id)!;
    const posts = scene.nodes.filter((n) => n.parent === door.id && /post/.test(n.name!));
    for (const side of [5, -5]) {
      w.things.use(id, { x: 0, y: 1, z: side });
      w.go(2, STILL, () => {
        const o = w.objects(leaf);
        o.updateWorldMatrix(true, false);
        // Points all round the edge of the leaf.
        for (let x = -0.65; x <= 0.65; x += 0.025) for (const t of [-0.03, 0.03]) {
          const p = o.localToWorld(new Vector3(x, 0, t));
          for (const post of posts) expect(Math.abs(p.x - post.position[0]) < 0.0499 && Math.abs(p.z) < 0.0499).toBe(false);
        }
      });
      expect(Math.abs(angleOf(w.objects(leaf)))).toBeCloseTo(110, 0);
      w.things.use(id, { x: 0, y: 1, z: side });
      w.go(2);
      expect(w.things.isOpen(id)).toBe(false);
    }
  });
  it('P9-02 waits for someone in the doorway instead of pushing them', () => {
    const { scene, id } = withDoor([hero(0, 3)], { player: { node: 'hero' } });
    const w = run(scene);
    w.go(1.5, () => (w.at('hero').z > -0.35 ? AHEAD : STILL));
    w.go(0.5);
    const from = w.at('hero');
    w.things.use(id, w.at('hero')); // Told to shut while someone stands there.
    w.go(3);
    expect(w.at('hero').distanceTo(from)).toBeLessThan(0.03);
    expect(w.things.isOpen(id)).toBe(true);
    w.go(1.5, AHEAD);
    w.go(2);
    expect(w.things.isOpen(id)).toBe(false);
  });
  it('P9-02 a shut door cannot be walked through, and a plain box can be a door', () => {
    const scene = bare([hero(0, 0.9), { id: 'slab', position: [0, 1, 0], scale: [1.4, 2, 0.1], shape: { type: 'box' }, kind: { is: 'door', hinge: 'right' } }], { player: { node: 'hero' } });
    const w = run(scene);
    w.go(0.1); w.things.use('slab', w.at('hero'));
    w.go(1);
    expect(w.things.isOpen('slab')).toBe(false);
    w.go(1, AHEAD);
    expect(w.at('hero').z).toBeGreaterThan(0.3);
    w.things.use('slab', w.at('hero'));
    w.go(1.5, AHEAD);
    expect(w.at('hero').z).toBeLessThan(-1);
  });
});

const withCar = (nodes: object[], extra: object = {}, at: [number, number, number] = [0, 0, 0]) => {
  const { scene, id } = addThing(bare(nodes, extra), 'car', at);
  return { scene, id, wheels: (scene.nodes.find((n) => n.id === id)!.kind as Extract<Kind, { is: 'car' }>).wheels };
};

describe('cars', () => {
  it('P9-03 stands as it was built, and parks', () => {
    const { scene, id } = withCar([]);
    const w = run(scene);
    w.go(2);
    expect(w.at(id).y).toBeCloseTo(0, 1);
    expect(w.at(id).distanceTo(new Vector3())).toBeLessThan(0.06);
    expect(w.physics.active).toBe(false);
  });
  it('P9-03 drives ahead at its top speed, with wheels that turn as far as it travels', () => {
    const { scene, id, wheels } = withCar([]);
    const w = run(scene);
    w.physics.getIn(id);
    w.go(1);
    const from = w.at(id);
    let turned = 0, last: Vector3 | null = null;
    w.go(5, AHEAD, () => {
      const spoke = new Vector3(0, 0, 1).applyQuaternion(w.objects(wheels[0]!).quaternion);
      if (last) turned += Math.atan2(new Vector3().crossVectors(last, spoke).x, last.dot(spoke));
      last = spoke;
    });
    const way = w.at(id).sub(from);
    expect(way.z).toBeGreaterThan(30);
    expect(Math.abs(way.x)).toBeLessThan(0.5);
    expect(turned * 0.36 / way.z).toBeGreaterThan(0.95);
    expect(turned * 0.36 / way.z).toBeLessThan(1.05);
    const car = w.physics.car(id)!;
    expect(car.speed).toBeGreaterThan(8.5);
    expect(car.speed).toBeLessThan(10.5);
  });
  it('P9-03 steers with its front wheels, brakes and reverses', () => {
    for (const right of [1, -1]) {
      const { scene, id, wheels } = withCar([]);
      const w = run(scene);
      w.physics.getIn(id);
      w.go(1.5, { ...AHEAD, right });
      const heading = w.facing(id); // To the right is towards -X, as it faces +Z.
      expect(Math.sign(heading)).toBe(-right);
      expect(Math.abs(heading)).toBeGreaterThan(0.3);
      const pointed = (i: number) => new Vector3(0, 1, 0).applyQuaternion(w.objects(wheels[i]!).quaternion); // Its axle.
      expect(Math.abs(pointed(0).z)).toBeGreaterThan(0.15);
      expect(Math.abs(pointed(2).z)).toBeLessThan(0.02);
      expect(new Vector3(0, 1, 0).applyQuaternion(w.objects(id).quaternion).y).toBeGreaterThan(0.95);
    }
    const { scene, id } = withCar([]);
    const w = run(scene);
    w.physics.getIn(id);
    w.go(2, AHEAD);
    const fast = w.at(id).z;
    w.go(1.2, BACK);
    expect(w.at(id).z - fast).toBeLessThan(12);
    w.go(2, BACK);
    expect(w.physics.car(id)!.speed).toBeLessThan(-2);
    expect(w.physics.car(id)!.speed).toBeGreaterThan(-4.6);
  });
  it('P9-03 the player gets in, collects things on the way, and gets out on the free side', () => {
    const wall = (x: number) => ({ id: 'wall', position: [x, 1, 0], scale: [0.2, 2, 300], shape: { type: 'box' }, body: 'solid' });
    const coin = { id: 'coin', position: [0, 0.6, 8], scale: [2, 1, 0.2], shape: { type: 'box' } };
    for (const [x, free] of [[1.3, -1], [-1.3, 1]] as const) {
      const { scene, id } = withCar([hero(-free * -2, 0), wall(x), coin], { player: { node: 'hero' }, interactions: [{ when: { event: 'touch', node: 'coin' }, do: [{ action: 'hide', node: 'coin' }] }] });
      const w = run(scene);
      w.go(0.5);
      w.physics.getIn(id);
      expect(w.objects('hero').visible).toBe(false);
      w.go(2, AHEAD);
      expect(w.touched.filter((x) => x !== 'floor')).toEqual(['coin']);
      w.go(3);
      w.physics.getOut();
      w.go(0.5);
      expect(w.objects('hero').visible).toBe(true);
      const beside = w.at('hero').sub(w.at(id));
      expect(Math.sign(beside.x)).toBe(free);
      expect(Math.abs(beside.x)).toBeLessThan(1.8);
      expect(w.at('hero').y).toBeCloseTo(0.5, 1);
    }
  });
  it('P9-03 a car that drives off the edge comes back to where it began', () => {
    const { scene, id } = withCar([], {}, [0, 0, 96]);
    const w = run(scene);
    w.physics.getIn(id);
    let furthest = 0;
    w.go(2.5, () => (furthest > 100 ? STILL : AHEAD), () => { furthest = Math.max(furthest, w.at(id).z); });
    expect(furthest).toBeGreaterThan(100);
    w.go(1.5);
    expect(w.at(id).z).toBeCloseTo(96, 0);
    expect(w.at(id).y).toBeCloseTo(0, 0);
  });
});

describe('changes while it runs', () => {
  const crate = { id: 'crate', position: [0, 3, 0], shape: { type: 'box' }, body: 'falling' };
  it('P9-09 what was falling goes on without a jump when something else is added', () => {
    const plain = run(bare([crate])), edited = run(bare([crate]));
    plain.go(0.3); edited.go(0.3);
    const { scene } = addThing(edited.scene, 'lamp', [5, 0, 0]);
    edited.change(scene);
    plain.go(0.2); edited.go(0.2);
    expect(edited.at('crate').distanceTo(plain.at('crate'))).toBeLessThan(0.02);
  });
  it('P9-09 a crate settles on the floor as it is after a change', () => {
    const table = { id: 'table', position: [0, 0.5, 0], scale: [3, 1, 3], shape: { type: 'box' }, body: 'solid' };
    const w = run(bare([crate, table]));
    w.go(2);
    expect(w.at('crate').y).toBeCloseTo(1.5, 1);
    w.change(updateNode(w.scene, 'table', { position: [0, 0.2, 0], scale: [3, 0.4, 3] }));
    w.go(2);
    expect(w.at('crate').y).toBeCloseTo(0.9, 1);
  });
  it('P9-09 a car being driven and an open door carry on', () => {
    const { scene, id } = withCar([]);
    const w = run(addThing(scene, 'door', [6, 0, 0]).scene);
    const door = w.scene.nodes.find((n) => n.kind?.is === 'door')!.id;
    w.things.use(door, { x: 6, y: 1, z: 4 });
    w.physics.getIn(id);
    w.go(1.5, AHEAD);
    const speed = w.physics.car(id)!.speed, z = w.at(id).z;
    w.change(addThing(w.scene, 'lamp', [-5, 0, 0]).scene);
    expect(w.physics.driving).toBe(id);
    w.go(0.1, AHEAD);
    expect(w.physics.car(id)!.speed).toBeGreaterThan(speed - 0.6);
    expect(w.at(id).z - z).toBeGreaterThan(speed * 0.1 * 0.8);
    expect(w.things.isOpen(door)).toBe(true);
    w.go(4, AHEAD);
    expect(w.physics.car(id)!.speed).toBeGreaterThan(8);
  });
  it('P9-11 deleting the floor, the car or the player never breaks play', () => {
    const { scene, id } = withCar([hero(-3, 0)], { player: { node: 'hero' } });
    const w = run(scene);
    w.go(0.5);
    w.physics.getIn(id);
    w.go(1, AHEAD);
    const last = w.at(id);
    w.change(removeNode(w.scene, id));
    w.go(0.5);
    expect(w.physics.driving).toBeNull();
    expect(w.objects('hero').visible).toBe(true);
    expect(w.at('hero').setY(0).distanceTo(last.setY(0))).toBeLessThan(0.5);
    expect(w.at('hero').y).toBeCloseTo(0.5, 1);
    w.change(removeNode(w.scene, 'floor'));
    w.go(0.5, AHEAD);
    expect(w.at('hero').y).toBeLessThan(-0.5);
    w.change(removeNode(w.scene, 'hero'));
    w.go(1, AHEAD);
    expect(w.physics.visitor).toBeNull();
  });
  it('P9-11 a parked car falls when the floor goes', () => {
    const { scene, id } = withCar([]);
    const w = run(scene);
    w.go(2);
    w.change(removeNode(w.scene, 'floor'));
    w.go(0.6);
    expect(w.at(id).y).toBeLessThan(-0.5);
  });
});
