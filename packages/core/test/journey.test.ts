import { describe, expect, it } from 'vitest';
import {
  addCamera, between, Director, Journey, parseScene, removeCamera, removeCounter, removeNode, updateCamera, usesOfCamera,
  History, type Pose, type Scene, type Stop,
} from '../src/index.ts';

const pose = (position: Pose['position'], target: Pose['target'] = [0, 0, 0], fov = 40): Pose => ({ position, target, fov });
const minus = (a: Pose['position'], b: Pose['position']) => a.map((v, i) => v - b[i]!) as [number, number, number];
const looking = ({ position, target }: Pose) => { const d = minus(target, position); const l = Math.hypot(...d); return d.map((v) => v / l); };
const angle = (a: number[], b: number[]) => Math.acos(Math.min(1, a.reduce((s, v, i) => s + v * b[i]!, 0)));
const close = (a: readonly number[], b: readonly number[], digits = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));

const PLACES: Record<string, Pose> = {
  a: pose([0, 1, 5]), b: pose([5, 1, 0]), c: pose([0, 1, -5]), d: pose([0, 4, 5], [0, 4, 0]),
};

/** A journey over the places above, moved by hand. */
function set(stops: Stop[], options: { calm?: boolean; game?: boolean; first?: number; places?: Record<string, Pose> } = {}) {
  const places = options.places ?? PLACES;
  let counter = 0, ended = false;
  const director = new Director(() => pose([9, 9, 9]), options.calm ?? false);
  const journey = new Journey({
    stops, director, look: (id) => places[id]!, calm: options.calm ?? false, value: () => counter,
    ...(options.game ? { onEnd: () => { ended = true; } } : {}),
  }, options.first);
  const run = (seconds: number) => {
    for (let t = 0; t < Math.round(seconds * 100); t++) { director.advance(0.01); journey.advance(0.01); director.pose(); }
    return director.pose();
  };
  run(0);
  return { journey, director, run, at: () => director.pose().position, count: (v: number) => { counter = v; }, ended: () => ended };
}
const stop = (camera: string, next: Stop['next'], seconds = 1, ease: 'linear' | 'inOut' = 'linear'): Stop => ({ camera, arrive: { seconds, ease }, next });
const after = (seconds: number): Stop['next'] => ({ event: 'after', seconds });
const scroll: Stop['next'] = { event: 'scroll' }, tap: Stop['next'] = { event: 'tap' };

describe('moving between cameras', () => {
  const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  it('P6-17 a move between any two cameras never jumps, tips over or leaves its ends', () => {
    const next = random(7);
    const place = () => pose([next() * 20 - 10, next() * 12 - 3, next() * 20 - 10], [next() * 6 - 3, next() * 3, next() * 6 - 3], 20 + next() * 60);
    const facingAway: [Pose, Pose][] = [
      [pose([0, 1, 5]), pose([0, 1, -5])], // Opposite sides of one thing.
      [pose([0, 1, 0], [0, 1, 5]), pose([0, 1, 0], [0, 1, -5])], // Turning round on the spot.
      [pose([0, 1, 2], [0, 1, 9]), pose([0, 1, -2], [0, 1, -9])], // Back to back.
      [pose([0, 8, 0]), pose([0, 1, 5])], [pose([0, 8, 0]), pose([0, -8, 0])], // Straight down, and to straight up.
    ];
    for (const [a, b] of [...facingAway, ...Array.from({ length: 300 }, () => [place(), place()] as [Pose, Pose])]) {
      const steps = 400;
      const length = Math.hypot(...minus(a.position, b.position)) + Math.hypot(...minus(a.position, a.target)) + Math.hypot(...minus(b.position, b.target));
      let before = between(a, b, 0);
      expect(before).toEqual(a);
      for (let i = 1; i <= steps; i++) {
        const now = between(a, b, i / steps);
        expect(Math.hypot(...minus(now.position, before.position))).toBeLessThan((length * 8) / steps);
        expect(angle(looking(now), looking(before))).toBeLessThan((Math.PI * 2.2) / steps + 1e-4);
        expect(now.fov).toBeGreaterThanOrEqual(Math.min(a.fov, b.fov) - 1e-9);
        before = now;
      }
      expect(before).toEqual(b);
    }
  });

  it('P6-17 circles what both cameras look at, and turns on the spot when they share one', () => {
    const round = between(PLACES.a!, PLACES.c!, 0.5);
    expect(Math.hypot(...round.position)).toBeCloseTo(Math.hypot(0, 1, 5));
    close(round.target, [0, 0, 0]);
    const spot = between(pose([1, 1, 0], [1, 1, 5]), pose([1, 1, 0], [1, 1, -5]), 0.5);
    close(spot.position, [1, 1, 0]);
  });

  it('P6-17 a target that moves during the way does not send the camera back round', () => {
    let x = -0.01;
    const { run } = set([stop('a', after(0)), stop('b', tap)], {
      places: { a: pose([0, 0, 5]), get b() { return pose([0, 0, -5], [x, 0, 0]); } },
    });
    let before = run(0.01).position;
    for (let i = 0; i < 100; i++) {
      x = i % 2 ? 0.01 : -0.01; // Which way is shorter changes every time.
      const now = run(0.01).position;
      expect(Math.hypot(...minus(now, before))).toBeLessThan(0.3);
      before = now;
    }
    close(before, [0, 0, -5]);
  });
});

describe('the journey', () => {
  it('P6-15 arrives by a cut or a move, with its length and pace, and stays at the last stop', () => {
    const { run, journey } = set([stop('a', after(1)), stop('b', after(0.5), 2), stop('c', after(1), 0)]);
    close(run(0.98).position, [0, 1, 5]);
    close(run(1.02).position, between(PLACES.a!, PLACES.b!, 0.5).position, 1);
    close(run(1.01).position, [5, 1, 0]);
    expect(journey.at).toBe(1);
    close(run(0.51).position, [0, 1, -5]); // The cut.
    close(run(5).position, [0, 1, -5]);
    expect(journey.next).toBeNull();
    const eased = set([stop('a', after(0)), stop('b', tap, 1, 'inOut')]);
    const early = eased.run(0.1).position;
    expect(early[0]).toBeLessThan(0.1);
  });

  it('P6-16 waits for a time, a tap, a thing, a key or a counter, and nothing else', () => {
    const { journey, count, run } = set([
      stop('a', tap), stop('b', { event: 'click', node: 'door' }), stop('a', { event: 'key', key: 'KeyN' }),
      stop('c', { event: 'counter', counter: 'coins', is: 'atLeast', value: 3 }), stop('a', tap),
    ]);
    run(9);
    journey.trigger({ event: 'key', key: 'KeyN' });
    expect(journey.at).toBe(0);
    journey.trigger({ event: 'tap' });
    journey.trigger({ event: 'tap' });
    journey.trigger({ event: 'click', node: 'wall' });
    expect(journey.at).toBe(1);
    journey.trigger({ event: 'click', node: 'door' });
    expect(journey.at).toBe(2); // The same camera as the first stop.
    journey.trigger({ event: 'key', key: 'KeyN' });
    run(3);
    expect(journey.at).toBe(3);
    count(3);
    run(0.01);
    expect(journey.at).toBe(4);
  });

  it('P6-16 the page carries the picture along, back as well as forth', () => {
    const { journey, at } = set([stop('a', scroll), stop('b', scroll), stop('c', tap)]);
    journey.scroll(0.25);
    close(at(), between(PLACES.a!, PLACES.b!, 0.5).position);
    journey.scroll(0.5);
    close(at(), [5, 1, 0]);
    journey.scroll(1);
    expect(journey.at).toBe(2);
    close(at(), [0, 1, -5]);
    journey.scroll(0.25);
    close(at(), between(PLACES.a!, PLACES.b!, 0.5).position);
    journey.scroll(0);
    close(at(), [0, 1, 5]);
  });

  it('P6-16 a tap in the middle of a move sets off from where the picture is', () => {
    const { journey, run, at } = set([stop('a', after(0)), stop('b', tap, 2), stop('c', tap, 2)]);
    const before = run(1).position;
    journey.trigger({ event: 'tap' });
    close(at(), before, 4);
  });

  it('P6-18 can begin at any stop, with the page where that stop belongs', () => {
    const stops = [stop('a', scroll), stop('b', scroll), stop('c', tap)];
    const { journey, at } = set(stops, { first: 1 });
    close(at(), [5, 1, 0]);
    expect(journey.pageAt(1)).toBe(0.5);
    journey.scroll(0.5);
    expect(journey.at).toBe(1);
  });

  it('P6-18 the opening of a game goes on after its last stop, and can be hurried along', () => {
    const waited = set([stop('a', after(1)), stop('b', after(1))], { game: true });
    waited.run(2.9);
    expect(waited.ended()).toBe(false);
    waited.run(0.2);
    expect(waited.ended()).toBe(true);
    const hurried = set([stop('a', after(9)), stop('b', { event: 'key', key: 'KeyN' })], { game: true });
    hurried.journey.skip();
    hurried.journey.skip();
    hurried.journey.skip();
    expect(hurried.ended()).toBe(true);
  });

  it('P6-20 with reduced motion every move is a cut, from the page too', () => {
    const timed = set([stop('a', after(1)), stop('b', tap, 5)], { calm: true });
    close(timed.run(1.01).position, [5, 1, 0]);
    const paged = set([stop('a', scroll), stop('b', tap, 5)], { calm: true });
    paged.journey.scroll(0.45);
    close(paged.at(), [0, 1, 5]);
    paged.journey.scroll(0.55);
    close(paged.at(), [5, 1, 0]);
  });
});

describe('a camera shown by a rule', () => {
  it('P6-19 takes over, and goes back by itself when asked to', () => {
    const { director, run, at } = set([stop('a', tap)]);
    director.show(() => PLACES.c!, { seconds: 1, ease: 'linear' }, 2);
    close(run(1.01).position, [0, 1, -5]);
    close(run(1.9).position, [0, 1, -5]);
    close(run(1.2).position, [0, 1, 5], 1);
    expect(director.active).toBe(false);
    director.show(() => PLACES.b!, { seconds: 0, ease: 'linear' });
    close(run(20).position, [5, 1, 0]);
    director.showHome({ seconds: 0, ease: 'linear' });
    close(at(), [0, 1, 5]);
  });
});

describe('cameras in a scene', () => {
  const view = { position: [1, 2, 3] as [number, number, number], target: [0, 0, 0] as [number, number, number], fov: 50 };
  const scene = (): Scene => parseScene({
    formatVersion: 1,
    nodes: [{ id: 'door', shape: { type: 'box' } }, { id: 'coin', shape: { type: 'box' } }],
    counters: [{ id: 'coins', name: 'Coins' }],
    cameras: [{ id: 'camera-1', name: 'Wide', ...view, lookAt: 'door' }, { id: 'camera-2', name: 'Close', ...view }],
    journey: [
      { camera: 'camera-1', next: { event: 'click', node: 'door' } }, { camera: 'camera-2', next: { event: 'after', seconds: 1 } },
      { camera: 'camera-1', next: { event: 'counter', counter: 'coins', is: 'atLeast', value: 1 } },
    ],
    interactions: [{ when: { event: 'click', node: 'coin' }, do: [{ action: 'view', camera: 'camera-1', back: 2 }, { action: 'hide', node: 'coin' }] }],
  });
  const valid = (s: Scene) => expect(parseScene(JSON.parse(JSON.stringify(s)))).toEqual(s);

  it('P6-13 cameras get names and ids of their own', () => {
    const { scene: next, id } = addCamera(scene(), view);
    expect(next.cameras.at(-1)).toMatchObject({ id: 'camera-3', name: 'Camera 1', fov: 50 });
    valid(updateCamera(next, id, { lookAt: 'coin' }));
    expect('lookAt' in updateCamera(next, 'camera-1', { lookAt: undefined }).cameras[0]!).toBe(false);
  });

  it('P6-21 deleting a camera takes its stops and steps along, says which, and undo brings all of it back', () => {
    const before = scene();
    expect(usesOfCamera(before, 'camera-1')).toEqual({ stops: [1, 3], steps: 1 });
    const history = new History(before);
    history.commit('Delete Wide', removeCamera(before, 'camera-1'));
    valid(history.scene);
    expect(history.scene.journey.map((s) => s.camera)).toEqual(['camera-2']);
    expect(history.scene.interactions[0]!.do).toEqual([{ action: 'hide', node: 'coin' }]);
    history.undo();
    expect(history.scene).toBe(before);
  });

  it('P6-14 P6-16 deleting what a camera looks at or a stop waits for keeps the journey whole', () => {
    const noDoor = removeNode(scene(), 'door');
    valid(noDoor);
    expect('lookAt' in noDoor.cameras[0]!).toBe(false);
    expect(noDoor.journey[0]!.next).toEqual({ event: 'tap' });
    const noCounter = removeCounter(scene(), 'coins');
    valid(noCounter);
    expect(noCounter.journey).toHaveLength(3);
  });

  it('P6-16 a stop or rule cannot refer to something that is not there', () => {
    const broken = (change: object) => () => parseScene({ ...scene(), ...change });
    expect(broken({ journey: [{ camera: 'nope', next: tap }] })).toThrow('stop 1: missing camera "nope"');
    expect(broken({ journey: [{ camera: 'camera-1', next: { event: 'click', node: 'nope' } }] })).toThrow('missing node');
    expect(broken({ cameras: [] })).toThrow('interaction 1: missing camera "camera-1"');
    expect(broken({ cameras: [{ id: 'camera', ...view }] })).toThrow('reserved');
  });

  it('P6-23 scenes from before cameras open as they were', () => {
    const old = parseScene({ formatVersion: 1, nodes: [] });
    expect([old.cameras, old.journey]).toEqual([[], []]);
  });
});
