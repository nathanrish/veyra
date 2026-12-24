import { beforeAll, describe, expect, it } from 'vitest';
import { Box3, Mesh, Object3D, Quaternion, Vector3 } from 'three';
import { addThing, join, nearestToJoin, parseScene, removeNode, updateNode, type Kind, type Scene } from '@veyra/core';
import type { Cloth } from '../src/cloth.ts';
import { shatter } from '../src/glass.ts';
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
  const opened: string[] = [], touched: string[] = [], broke: string[] = [];
  return {
    get things() { return things; }, get physics() { return physics; }, get scene() { return scene; }, objects: (id: string) => objects.get(id)!, opened, touched, broke, stage,
    go(seconds: number, controls: Controls | (() => Controls) = STILL, each?: () => void) {
      for (let i = 0; i < Math.round(seconds / STEP); i++) {
        opened.push(...things.step(STEP, physics.company));
        const now = physics.step(typeof controls === 'function' ? controls() : controls);
        touched.push(...now.touched);
        broke.push(...now.broke);
        things.follow(STEP, physics.company);
        things.draw();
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
      things = new works.Things(scene, stage, { before: things });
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

const has = <Is extends Kind['is']>(scene: Scene, is: Is) => { const n = scene.nodes.find((x) => x.kind?.is === is)!; return { id: n.id, kind: n.kind as Extract<Kind, { is: Is }>, node: n }; };
const withKind = (scene: Scene, id: string, change: object): Scene => updateNode(scene, id, { kind: { ...scene.nodes.find((n) => n.id === id)!.kind!, ...change } as Kind });
const FROM = { x: 0, y: 1, z: 5 };

describe('drawers', () => {
  it('P9-20 slide out as far as they may and no further, one after another, and shut together', () => {
    const { scene, id } = addThing(bare([]), 'drawer', [0, 0, 0]);
    const w = run(scene), { drawers } = has(scene, 'drawer').kind;
    const out = (d: string) => w.at(d).z;
    const shut = drawers.map(out);
    let furthest = 0;
    expect(w.things.use(id, FROM, [drawers[1]!, id])).toEqual([id]); // The one that is pressed.
    w.go(2, STILL, () => { furthest = Math.max(furthest, out(drawers[1]!)); });
    expect(furthest - shut[1]!).toBeGreaterThan(0.25);
    expect(furthest).toBeCloseTo(out(drawers[1]!), 6);
    expect([out(drawers[0]!), out(drawers[2]!)]).toEqual([shut[0], shut[2]]);
    w.things.use(id, FROM);
    w.things.use(id, FROM);
    w.go(2);
    drawers.forEach((d, i) => expect(out(d) - shut[i]!).toBeCloseTo(furthest - shut[1]!, 5));
    w.things.use(id, FROM);
    w.go(2);
    drawers.forEach((d, i) => expect(out(d)).toBeCloseTo(shut[i]!, 6));
    expect([w.things.isOpen(id), w.things.active]).toEqual([false, false]);
  });
  it('P9-20 wait for whoever stands in front of them', () => {
    const { scene, id } = addThing(bare([hero(0, 0.75)], { player: { node: 'hero' } }), 'drawer', [0, 0, 0]);
    const w = run(scene), [top] = has(scene, 'drawer').kind.drawers;
    const { z } = w.at('hero');
    w.things.use(id, FROM);
    w.go(2);
    expect(w.at('hero').z).toBeCloseTo(z, 3);
    expect(w.at(top!).z).toBeLessThan(0.75 - 0.35);
    w.go(1, BACK);
    w.go(2);
    expect(w.at(top!).z).toBeGreaterThan(0.5);
  });
});

describe('fans and switches', () => {
  it('P9-20 a fan spins about its own middle, and runs down when it is turned off', () => {
    const { scene, id } = addThing(bare([]), 'fan', [0, 0, 0]);
    const w = run(withKind(scene, id, { speed: 1 })), blades = has(scene, 'fan').kind.blades!;
    const at = w.at(blades);
    const turned = () => { const v = new Vector3(1, 0, 0).applyQuaternion(w.objects(blades).quaternion); return Math.atan2(v.y, v.x); };
    let sum = 0, last = turned();
    const count = () => { const now = turned(), by = now - last; sum += Math.atan2(Math.sin(by), Math.cos(by)); last = now; };
    w.go(3, STILL, count);
    expect(sum / (2 * Math.PI)).toBeCloseTo(3, 1);
    expect(w.at(blades).distanceTo(at)).toBeLessThan(1e-3);
    w.things.use(id, FROM);
    w.go(3);
    last = turned(); sum = 0;
    w.go(1, STILL, count);
    expect([sum, w.things.isOn(id), w.things.active]).toEqual([0, false, false]);
  });
  it('P9-20 a switch works everything that it is joined to, and goes on without what is deleted', () => {
    let scene = addThing(bare([]), 'lamp', [2, 0, 0]).scene;
    scene = addThing(scene, 'fan', [-2, 0, 0]).scene;
    scene = addThing(scene, 'door', [0, 0, -3]).scene;
    const { scene: all, id } = addThing(scene, 'switch', [0, 0, 0]);
    const [lamp, fan, door] = [has(all, 'lamp').id, has(all, 'fan').id, has(all, 'door').id];
    expect(nearestToJoin(all, id)!.id).toBe(lamp);
    const w = run(join(all, id, [lamp, fan]));
    const lit = () => [lamp, fan].map((x) => w.things.isOn(x));
    expect(lit()).toEqual([true, true]);
    w.things.use(id, FROM);
    expect(lit()).toEqual([false, false]);
    w.things.use(lamp, FROM); // By hand. The switch shows it, and turns the rest off rather than on.
    expect(w.things.isOn(id)).toBe(true);
    w.things.use(id, FROM);
    expect(lit()).toEqual([false, false]);
    w.change(removeNode(w.scene, lamp));
    expect(has(w.scene, 'switch').kind.works).toEqual([fan]);
    w.things.use(id, FROM);
    expect(w.things.isOn(fan)).toBe(true);

    const d = run(join(all, id, [door]));
    expect(d.things.offers().map((o) => o.id)).not.toContain(door);
    expect(d.things.use(id, FROM)).toEqual([door]);
    d.go(2);
    expect(d.things.isOpen(door)).toBe(true);
  });
  it('P9-20 a door with a switch waits for it', () => {
    const { scene } = withDoor([hero(0, 3)], { player: { node: 'hero' } });
    const { scene: all, id } = addThing(scene, 'switch', [3, 0, 0]);
    const door = has(all, 'door').id;
    const w = run(join(all, id, [door]));
    w.go(2, AHEAD);
    expect(w.at('hero').z).toBeGreaterThan(0.3);
    w.things.use(id, w.at('hero'));
    w.go(2);
    w.go(1.5, AHEAD);
    expect(w.at('hero').z).toBeLessThan(-0.3);
  });
});

describe('balls', () => {
  it('P9-20 bounce as much as they are told, and come to rest', () => {
    const highest = (bounce: number) => {
      const { scene, id } = addThing(bare([]), 'ball', [0, 2, 0]);
      const w = run(withKind(scene, id, { bounce }));
      let top = 0, down = false;
      w.go(1.4, STILL, () => { const { y } = w.at(id); down ||= y < 0.25; if (down) top = Math.max(top, y); });
      return top;
    };
    expect(highest(0)).toBeLessThan(0.3);
    expect(highest(0.5)).toBeGreaterThan(0.5);
    expect(highest(0.9)).toBeGreaterThan(highest(0.5) + 0.6);
  });
  it('P9-20 roll when kicked: they turn as far as they go', () => {
    const { scene, id } = addThing(bare([]), 'ball', [0, 0, 0]);
    const w = run(scene);
    w.go(0.5);
    expect(w.physics.kick(id, { x: 0, y: 0, z: 1 })).toBe(true);
    w.go(1.5);
    let way = 0, angle = 0, before = { at: w.at(id), turn: w.objects(id).quaternion.clone() };
    w.go(0.5, STILL, () => { const now = { at: w.at(id), turn: w.objects(id).quaternion.clone() }; way += now.at.distanceTo(before.at); angle += now.turn.angleTo(before.turn); before = now; });
    expect(before.at.z).toBeLessThan(-3);
    expect((angle * 0.22) / way).toBeGreaterThan(0.85);
    expect((angle * 0.22) / way).toBeLessThan(1.15);
  });
});

describe('cloth', () => {
  const curtain = (nodes: object[], extra: object = {}) => { const { scene, id } = addThing(bare(nodes, extra), 'cloth', [0, 0, 0]); return { scene, id, sheet: has(scene, 'cloth').kind.sheet! }; };
  it('P9-21 hangs still until someone walks through it, stays out of them, and comes to rest again', () => {
    const { scene, id, sheet } = curtain([hero(0, 2.5)], { player: { node: 'hero' } });
    const w = run(scene), cloth = w.things.get(id) as Cloth;
    const first = cloth.points.map((p) => p.clone());
    w.go(0.3);
    expect(cloth.active).toBe(false);
    expect(cloth.points).toEqual(first);
    const { radius, high, low } = w.physics.visitor!, half = (high - low) / 2 - radius;
    let deepest = 0, bent = 0;
    const measure = () => {
      const { x, z } = w.physics.visitor!, middle = w.at('hero').y;
      cloth.points.forEach((p, i) => {
        expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
        const y = Math.min(Math.max(p.y, middle - half), middle + half);
        deepest = Math.max(deepest, radius - Math.hypot(p.x - x, p.y - y, p.z - z));
        bent = Math.max(bent, p.distanceTo(first[i]!));
      });
    };
    w.go(1.2, AHEAD, measure);
    expect(w.at('hero').z).toBeLessThan(-0.8);
    expect(bent).toBeGreaterThan(0.2);
    expect(deepest).toBeLessThan(0.02);
    w.go(5, STILL, measure);
    expect(cloth.active).toBe(false);
    cloth.points.forEach((p, i) => { expect(p.distanceTo(first[i]!)).toBeLessThan(0.12); });
    // What is drawn is where the net is.
    const box = new Box3().setFromObject(w.objects(sheet), true);
    expect(box.max.y).toBeCloseTo(2.25, 1);
    expect(box.min.y).toBeGreaterThan(0);
  });
  it('P9-21 gives its shape back when play ends, and carries on while its author changes something else', () => {
    const { scene, id, sheet } = curtain([]);
    const wind = withKind(scene, id, { wind: 0.6 });
    const w = run(wind), before = scene.nodes.find((n) => n.id === sheet)!;
    w.go(1);
    const points = (w.things.get(id) as Cloth).points.map((p) => p.clone());
    w.change(updateNode(w.scene, 'floor', { position: [0, -1, 0] }));
    expect((w.things.get(id) as Cloth).points).toEqual(points);
    const bent = (w.objects(sheet) as Mesh).geometry;
    w.things.leave();
    expect((w.objects(sheet) as Mesh).geometry).not.toBe(bent);
    const fresh = createObject(before) as Mesh;
    expect((w.objects(sheet) as Mesh).geometry.getAttribute('position').array).toEqual(fresh.geometry.getAttribute('position').array);
  });
  it('P9-21 a plain box hangs too, and one that lies flat falls from its edge', () => {
    const plain = (rotation: number[], scale: number[]) => { const s = bare([{ id: 'rag', position: [0, 3, 0], rotation, scale, shape: { type: 'plane' }, kind: { is: 'cloth' } }]); const w = run(s); w.go(6); return new Box3().setFromObject(w.objects('rag'), true); };
    const upright = plain([0, 0, 0], [1, 1, 1]), flat = plain([-90, 0, 0], [1, 1, 1]);
    expect(upright.max.y).toBeCloseTo(3.5, 2);
    expect(flat.max.y).toBeCloseTo(3, 1);
    expect(flat.min.y).toBeLessThan(2.2);
  });
});

describe('glass', () => {
  const shot = (speed: number, strength = 5) => {
    const { scene } = addThing(bare([]), 'glass', [0, 0, 0]);
    const { scene: all, id: ball } = addThing(scene, 'ball', [0, 0.8, 2]);
    const glass = has(all, 'glass').id;
    const w = run(withKind(all, glass, { strength }));
    w.go(STEP);
    throwAt(w.physics, ball, speed);
    return { w, glass, ball, pane: has(all, 'glass').kind.pane! };
  };
  /** Straight at the pane, along -Z. */
  const throwAt = (physics: Physics, id: string, speed: number) => physics.throw(id, { x: 0, y: 0.5, z: -speed });
  it('P9-22 a slow ball leaves it whole, and a fast one breaks it and flies on', () => {
    const slow = shot(3);
    slow.w.go(2);
    expect([slow.w.broke, slow.w.objects(slow.pane).visible]).toEqual([[], true]);
    expect(slow.w.at(slow.ball).z).toBeGreaterThan(0);
    const fast = shot(12);
    fast.w.go(1);
    expect([fast.w.broke, fast.w.objects(fast.pane).visible]).toEqual([[fast.glass], false]);
    expect(fast.w.at(fast.ball).z).toBeLessThan(-1);
    fast.w.go(8);
    expect(fast.w.physics.glass(fast.glass)!.active).toBe(false); // The splinters have come to rest.
  });
  it('P9-22 the pieces fill the outline exactly, wherever it is hit', () => {
    const area = (ring: readonly (readonly [number, number])[]) => Math.abs(ring.reduce((sum, [x, y], i) => { const [a, b] = ring[(i + 1) % ring.length]!; return sum + x * b - a * y; }, 0)) / 2;
    const outline: [number, number][] = [[-0.6, -0.9], [0.6, -0.9], [0.6, 0.9], [0, 1.2], [-0.6, 0.9]];
    for (const hit of [[0, 0], [0.55, -0.85], [-0.6, 0.3], [3, 3]] as [number, number][]) {
      const pieces = shatter(outline, hit, 26);
      expect(pieces.length).toBeGreaterThan(hit[0] === 3 ? 1 : 12);
      expect(pieces.reduce((sum, p) => sum + area(p), 0)).toBeCloseTo(area(outline), 9);
      expect(shatter(outline, hit, 26)).toEqual(pieces);
    }
  });
  it('P9-22 the player walks through the splinters, and playing again makes it whole', () => {
    const { scene } = addThing(bare([hero(0, 3)], { player: { node: 'hero' } }), 'glass', [0, 0, 0]);
    const { scene: all, id: ball } = addThing(scene, 'ball', [0, 0.8, 1]);
    const w = run(all), { pane } = has(all, 'glass').kind;
    w.go(STEP);
    throwAt(w.physics, ball, 12);
    w.go(1);
    expect(w.objects(pane!).visible).toBe(false);
    const count = () => { let n = 0; w.objects('floor').parent!.traverse((o) => { if (o instanceof Mesh && !o.userData.veyraId) n++; }); return n; };
    expect(count()).toBeGreaterThan(12);
    w.change(updateNode(w.scene, 'floor', { position: [0, -0.01, 0] })); // Its author changes something: it stays broken.
    expect([w.objects(pane!).visible, count() > 12]).toEqual([false, true]);
    w.physics.dispose();
    expect(count()).toBe(0);
    w.objects(pane!).visible = true;
    const again = new Physics(all, w.stage, { works });
    again.step(STILL);
    expect(again.step(STILL).broke).toEqual([]);
    again.dispose();
  });
  it('P9-22 a car driven at it breaks it, and a parked one does not', () => {
    const { scene: all, id: car } = addThing(bare([{ id: 'sheet', position: [0, 1.5, 8], scale: [4, 3, 0.02], shape: { type: 'box' }, kind: { is: 'glass' } }]), 'car', [0, 0, 0]);
    const w = run(all);
    w.go(1);
    expect(w.broke).toEqual([]);
    w.physics.getIn(car);
    w.go(2.5, AHEAD);
    expect(w.broke).toHaveLength(1);
    expect(w.physics.car(car)!.position.z).toBeGreaterThan(8);
  });
});
