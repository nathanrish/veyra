import { describe, expect, it } from 'vitest';
import {
  addCounter, duplicateNode, GameRules, History, isGame, parseScene, removeCounter, removeNode, roleOf, setRole, updateCounter, usesPhysics, type Scene,
} from '../src/index.ts';

const scene = (extra: object = {}): Scene => parseScene({
  formatVersion: 1, nodes: [{ id: 'hero' }, { id: 'coin' }, { id: 'sun', light: { type: 'sun' } }],
  counters: [{ id: 'points', name: 'Points', start: 1 }], ...extra,
});
const count = (counter: string, by: number) => ({ action: 'count', counter, by });
const reaches = (counter: string, is: string, value: number) => ({ event: 'counter', counter, is, value });
/** Rules with a log of the links they would open, standing in for everything else a reaction can do. */
function rules(s: Scene) {
  const log: string[] = [];
  const r: GameRules = new GameRules(s, (it) => it.do.forEach((a) => { if (!r.run(a) && a.action === 'openLink') log.push(a.url.slice(-1)); }));
  return { r, log, count: (counter: string, by: number) => r.run({ action: 'count', counter, by }) };
}
const link = (letter: string) => ({ action: 'openLink', url: `https://example.com/${letter}` });
const valid = (s: Scene) => expect(parseScene(JSON.parse(JSON.stringify(s)))).toEqual(s);

describe('rules', () => {
  it('P4-10 counters start where chosen and change by any amount', () => {
    const { r, count: add } = rules(scene());
    expect(r.value('points')).toBe(1);
    add('points', 2.5); add('points', -5);
    expect(r.value('points')).toBe(-1.5);
    r.reset();
    expect(r.value('points')).toBe(1);
  });
  it('P4-11 reaching a number counts once, on the way up or down', () => {
    const { log, count: add } = rules(scene({ interactions: [
      { when: reaches('points', 'atLeast', 3), do: [link('u')] }, { when: reaches('points', 'atMost', 0), do: [link('d')] },
    ] }));
    add('points', 1); expect(log).toEqual([]);
    add('points', 5); add('points', 1); expect(log).toEqual(['u']);
    add('points', -20); add('points', -1); expect(log).toEqual(['u', 'd']);
    add('points', 30); expect(log).toEqual(['u', 'd', 'u']);
  });
  it('P4-11 timers go off once, in any size of step', () => {
    const s = scene({ interactions: [{ when: { event: 'timer', seconds: 2 }, do: [link('t')] }, { when: { event: 'timer', seconds: 3 }, do: [{ action: 'end', result: 'lose' }] }] });
    const { r, log } = rules(s);
    r.advance(1.9); expect([log.length, r.waiting]).toEqual([0, true]);
    expect(r.secondsLeft).toBeCloseTo(1.1);
    r.advance(0.1); r.advance(0.1); expect(log).toEqual(['t']);
    r.advance(9); expect(r.ending?.result).toBe('lose');
    expect([r.secondsLeft, r.waiting]).toEqual([0, false]);
  });
  it('P4-12 after the end nothing else counts, and the first ending stands', () => {
    const { r, count: add } = rules(scene({ interactions: [
      { when: reaches('points', 'atLeast', 2), do: [{ action: 'end', result: 'win', message: 'Yes' }, count('points', 5)] },
      { when: reaches('points', 'atLeast', 2), do: [{ action: 'end', result: 'lose' }] },
    ] }));
    add('points', 1); add('points', 1);
    expect(r.ending).toEqual({ result: 'win', message: 'Yes' });
    expect(r.value('points')).toBe(2);
  });
  it('P4-14 counters that set each other off without end stop', () => {
    const counters = ['a', 'b', 'c'].map((id) => ({ id, name: id }));
    const flip = (from: string, to: string) => ({ when: reaches(from, 'atLeast', 1), do: [count(from, -1), count(to, 1), count(to, -1), count(to, 1)] });
    const { r, count: add } = rules(scene({ counters, interactions: [flip('a', 'b'), flip('b', 'c'), flip('c', 'a'), flip('a', 'c'), flip('b', 'a')] }));
    const before = performance.now();
    add('a', 1);
    expect(performance.now() - before).toBeLessThan(100);
    add('b', 1); // Still answers afterwards.
    expect(r.ending).toBeNull();
  });
});

describe('editing a game', () => {
  it('P4-01 gives objects a part, and only one is the player', () => {
    let s = setRole(scene(), 'coin', 'solid');
    s = setRole(s, 'hero', 'player');
    expect([roleOf(s, 'coin'), roleOf(s, 'hero'), isGame(s), usesPhysics(s)]).toEqual(['solid', 'player', true, true]);
    s = { ...s, player: { ...s.player!, speed: 9 } };
    s = setRole(s, 'coin', 'player');
    expect([roleOf(s, 'coin'), roleOf(s, 'hero'), s.player!.speed]).toEqual(['player', 'none', 9]);
    valid(s);
    s = setRole(s, 'coin', 'zone');
    expect([s.player, roleOf(s, 'coin'), isGame(s), usesPhysics(s)]).toEqual([undefined, 'zone', false, false]);
    valid(s);
    expect(() => parseScene({ ...scene(), player: { node: 'sun' } })).toThrow('a light cannot be the player');
    expect(() => parseScene({ ...scene(), player: { node: 'gone' } })).toThrow('missing node');
  });
  it('P4-17 a copy brings its own reactions', () => {
    const s = scene({ interactions: [{ when: { event: 'touch', node: 'coin' }, do: [{ action: 'hide', node: 'coin' }, count('points', 1), { action: 'show', node: 'hero' }] }] });
    const { scene: next, id } = duplicateNode(s, 'coin');
    expect(next.interactions[1]).toEqual({ when: { event: 'touch', node: id }, do: [{ action: 'hide', node: id }, count('points', 1), { action: 'show', node: 'hero' }] });
    valid(next);
  });
  it('P4-18 deleting a player, an object or a counter takes its rules along, and undo returns them', () => {
    const s = scene({ player: { node: 'hero' }, interactions: [
      { when: { event: 'touch', node: 'coin' }, do: [count('points', 1), { action: 'hide', node: 'coin' }] },
      { when: reaches('points', 'atLeast', 3), do: [{ action: 'end', result: 'win' }] },
      { when: { event: 'fall' }, do: [count('points', -1)] },
    ] });
    const history = new History(s);
    history.commit('a', removeNode(s, 'hero'));
    expect('player' in history.scene).toBe(false);
    valid(history.scene);
    history.commit('b', removeCounter(history.scene, 'points'));
    expect(history.scene.interactions).toEqual([{ when: { event: 'touch', node: 'coin' }, do: [{ action: 'hide', node: 'coin' }] }]);
    valid(history.scene);
    history.commit('c', removeNode(history.scene, 'coin'));
    expect(history.scene.interactions).toEqual([]);
    while (history.undo());
    expect(history.scene).toBe(s);
  });
  it('adds and changes counters with names of their own', () => {
    let s = addCounter(scene()).scene;
    s = updateCounter(s, 'counter-1', { start: 4 });
    expect(s.counters.map((c) => [c.name, c.start])).toEqual([['Points', 1], ['Points 2', 4]]);
    valid(s);
  });
});
