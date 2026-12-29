import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseScene, updateNode, type Scene } from '@veyra/core';
import { answerOf, geminiAnswer, openAnswer, refusal, type ScriptedTurn } from '../../../proof/scripted.mjs';
import { ABILITIES, act, NotDone, type Bench } from '../src/agent/actions.ts';
import { ABOUT, Agent } from '../src/agent/agent.ts';
import { ClaudeTalk } from '../src/agent/claude.ts';
import { inspect, measure, surfaceOf } from '../src/agent/measure.ts';
import { GeminiTalk } from '../src/agent/gemini.ts';
import { OpenTalk } from '../src/agent/open.ts';
import { Keeper, type Order, type Reply as Kept } from '../src/agent/keeper.ts';
import { keyIn } from '../src/agent/keys.ts';
import { plain } from '../src/agent/post.ts';
import { addressOf, SERVICES } from '../src/agent/services.ts';
import type { Said, Talk, Turn } from '../src/agent/talk.ts';
import { EditorStore } from '../src/store.ts';

Object.assign(globalThis, { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} });
let store: EditorStore;
beforeEach(async () => { store = await EditorStore.start(() => Promise.reject(new Error('no example'))); store.remove('node-4'); });
const named = (name: string) => store.state.scene.nodes.find((n) => n.name === name)!;
const bench = (): Bench => ({ store, photograph: () => [], made: new Set(), before: new Map(), fresh: new Map(), signal: new AbortController().signal });

/** A stool with a round seat and three legs. */
const STOOL: [string, unknown][] = [
  ['add_part', { name: 'Stool', type: 'group' }],
  ['add_part', { name: 'Seat', type: 'cylinder', inside: 'Stool', position: [0, 0.45, 0], scale: [0.36, 0.04, 0.36], color: '#a07040' }],
  ...[[0.1, 0.1], [-0.1, 0.1], [0, -0.13]].map(([x, z], i): [string, unknown] => ['add_part', { name: `Leg ${i + 1}`, type: 'box', inside: 'Stool', position: [x, 0.217, z], scale: [0.04, 0.434, 0.04] }]),
];
const build = async (on = bench()) => { for (const [name, input] of STOOL) await act(on, name, input); return on; };
/** A talk whose answers are written down. What was said to it is kept. */
class Scripted implements Talk {
  heard: Said[][] = [];
  constructor(private turns: (Partial<Turn> | ((signal: AbortSignal) => Promise<Turn>))[]) {}
  use(): void { /* Always the same. */ }
  async say(what: readonly Said[], signal: AbortSignal): Promise<Turn> {
    this.heard.push([...what]);
    const next = this.turns.shift() ?? {};
    return typeof next === 'function' ? next(signal) : { notes: [], calls: [], cost: 0, tokens: 0, end: next.calls?.length ? 'asks' : 'done', ...next };
  }
}
const calls = (list: [string, unknown][]) => list.map(([name, input], i) => ({ id: `c${i}`, name, input }));
const agentWith = (...turns: ConstructorParameters<typeof Scripted>[0]) => { const talk = new Scripted(turns); return { talk, agent: new Agent(store, talk, () => []) }; };
const last = (agent: Agent) => agent.getState().requests.at(-1)!;

describe('the actions', () => {
  it('P18-06 refuse what makes no sense, and leave the scene as it is', async () => {
    const on = await build(), { scene, steps } = store.state;
    const wrong: [string, unknown][] = [
      ...ABILITIES.filter((a) => !['look_at_scene', 'look_at_history'].includes(a.name)).map((a): [string, unknown] => [a.name, {}]),
      ...ABILITIES.map((a): [string, unknown] => [a.name, 'Seat']), ...ABILITIES.map((a): [string, unknown] => [a.name, { part: 7, code: 'import bpy' }]),
      ['run_python', { code: 'import bpy' }],
      ['add_part', { name: 'X', type: 'box', scale: [1, Infinity, 1] }], ['add_part', { name: 'X', type: 'box', position: [0, 1e9, 0] }], ['add_part', { name: 'X', type: 'box', scale: [0, 1, 1] }],
      ['add_part', { name: 'X', type: 'box', color: 'red' }], ['add_part', { name: 'X', type: 'group', color: '#ff0000' }], ['add_part', { name: 'X', type: 'box', inside: 'Nothing' }], ['add_part', { name: 'X', type: 'box', parent: 'Stool' }],
      ['change_part', { part: 'Seat' }], ['change_part', { part: 'node-99', color: '#ff0000' }], ['change_part', { part: 'Stool', inside: 'Seat' }], ['change_part', { part: 'Seat', brightness: 2 }],
      ['remove_part', { part: 'Table' }], ['edit_shape', { part: 'Stool', do: 'extrude', on: 'faces', where: 'top', amount: 1 }], ['edit_shape', { part: 'Seat', do: 'extrude', on: 'faces', where: 'top' }],
      ['edit_shape', { part: 'Seat', do: 'extrude', on: 'faces', where: 'last', amount: 0.1 }], ['edit_shape', { part: 'Seat', do: 'turn', on: 'faces', where: 'top', degrees: [10, 10, 0] }],
      ['make_it_work', { part: 'Stool', is: 'door' }], ['make_it_work', { part: 'Seat', is: 'ball', hinge: 'left' }],
      ['change_step', { step: 's1', amount: 2 }], ['change_step', { step: 's99', amount: 2 }], ['change_step', { step: steps[2]!.id, share: 0.5 }], ['take_back_steps', { count: 0 }],
    ];
    for (const [name, input] of wrong) await expect(act(on, name, input), `${name} ${JSON.stringify(input)}`).rejects.toBeInstanceOf(NotDone);
    expect(store.state.scene).toBe(scene);
    expect(store.state.steps).toBe(steps);
    // A name that two parts have is no name.
    await act(on, 'change_part', { part: 'Leg 2', name: 'Leg 1' });
    await expect(act(on, 'remove_part', { part: 'Leg 1' })).rejects.toThrow(/2 parts are called/);
  });

  it('P18-06 there is a described form for each action, and none of them takes code', () => {
    for (const { name, description, input } of ABILITIES) {
      expect(description.length, name).toBeGreaterThan(20);
      expect(input, name).toMatchObject({ type: 'object', additionalProperties: false });
      expect(Object.keys(input.properties as object).join(), name).not.toMatch(/code|script|python/);
    }
  });

  it('P18-05 work on the sides that words name, on what was made last, and on the nearest', async () => {
    const on = bench(), seat = () => surfaceOf(store.state.scene, named('Post'), () => undefined)!.box;
    await act(on, 'add_part', { name: 'Post', type: 'box', position: [0, 1, 0], scale: [0.2, 2, 0.2] });
    await act(on, 'edit_shape', { part: 'Post', do: 'inset', on: 'faces', where: 'top', amount: 0.05 });
    await act(on, 'edit_shape', { part: 'Post', do: 'extrude', on: 'faces', where: 'last', amount: 0.5 });
    expect(seat().max.y).toBeCloseTo(2.5);
    await act(on, 'edit_shape', { part: 'Post', do: 'resize', on: 'faces', where: 'top', times: [0.1, 1, 0.1] });
    const { corners } = surfaceOf(store.state.scene, named('Post'), () => undefined)!;
    expect(corners.filter((c) => c.y > 2.4).every((c) => Math.abs(c.x) < 0.006)).toBe(true);
    await act(on, 'add_part', { name: 'Board', type: 'box', position: [3, 0, 0] });
    const faces = () => named('Board').shape!.mesh?.faces.length;
    await act(on, 'edit_shape', { part: 'Board', do: 'bevel', on: 'edges', where: 'upright', near: [3.5, 0, 0.5], amount: 0.1 });
    expect(faces()).toBe(7);
    await act(on, 'edit_shape', { part: 'Board', do: 'bevel', on: 'edges', where: 'bottom', amount: 0.05 });
    expect(measure(surfaceOf(store.state.scene, named('Board'), () => undefined)!).open).toBe(0);
    expect(on.made.size).toBe(store.state.steps.length - 2);
  });

  it('P18-16 change an earlier step, and the later ones follow or stop it', async () => {
    const on = bench();
    await act(on, 'add_part', { name: 'Leg', type: 'box', position: [0, 0.5, 0], scale: [0.1, 1, 0.1] });
    const added = store.state.steps.at(-1)!.id;
    await act(on, 'edit_shape', { part: 'Leg', do: 'inset', on: 'faces', where: 'top', amount: 0.02 });
    const inset = store.state.steps.at(-1)!.id;
    await act(on, 'edit_shape', { part: 'Leg', do: 'extrude', on: 'faces', where: 'last', amount: 0.3 });
    const other = bench();
    await act(other, 'change_step', { step: added, scale: [0.1, 2, 0.1], position: [0, 1, 0] });
    expect(surfaceOf(store.state.scene, named('Leg'), () => undefined)!.box.max.y).toBeCloseTo(2.3);
    await act(other, 'change_part', { part: 'Leg', position: [1, 1, 0] });
    await act(other, 'change_step', { step: store.state.steps.at(-1)!.id, position: [2, 1, 0] });
    expect(named('Leg').position).toEqual([2, 1, 0]);
    // A pull goes on with the nearest face that is left, but without the leg there is nothing to pull.
    await act(other, 'change_step', { step: inset, on: false });
    expect(surfaceOf(store.state.scene, named('Leg'), () => undefined)!.box.max.y).toBeCloseTo(2.3);
    await act(other, 'change_step', { step: inset, on: true });
    const { scene } = store.state;
    await expect(act(other, 'change_step', { step: added, on: false })).rejects.toThrow(/would not fit any more/);
    expect(store.state.scene).toEqual(scene);
    expect(store.state.notice).toBeNull();
    expect((await act(other, 'look_at_history', { part: 'Leg' })).text).toMatch(new RegExp(`${inset} "Inset Leg"`));
  });
});

describe('measuring', () => {
  it('P18-07 finds what is wrong with a thing, and nothing on a sound one', async () => {
    const on = await build(), look = async () => (await act(on, 'check', { part: 'Stool' })).text;
    expect(await look()).toMatch(/measures 0\.36, 0\.47, 0\.36.*with 4 parts\.\nEvery part touches/s);
    await act(on, 'change_part', { part: 'Leg 1', position: [0.5, 0.217, 0.1] });
    expect(await look()).toMatch(/"Leg 1" does not touch the rest\. It is at least 0\.3 away/);
    await act(on, 'change_part', { part: 'Leg 1', position: [0, 0.45, 0], scale: [0.02, 0.02, 0.02] });
    expect(await look()).toMatch(/"Leg 1" lies wholly inside "Seat"/);
    await act(on, 'change_part', { part: 'Stool', position: [0, 0.2, 0] });
    expect(await look()).toMatch(/lowest point is 0\.2 above/);
    await act(on, 'add_part', { name: 'Crate', type: 'box', position: [2, 0.5, 0] });
    await act(on, 'edit_shape', { part: 'Crate', do: 'delete', on: 'faces', where: 'top' });
    expect((await act(on, 'check', { part: 'Crate' })).text).toMatch(/"Crate" has 4 open edges/);
  });

  it('P18-07 does not take overlapping boxes for a touch', () => {
    const scene = (turned: number): Scene => parseScene({ formatVersion: 1, nodes: [
      { id: 'g', name: 'Thing' }, { id: 'a', parent: 'g', name: 'Plank', rotation: [0, 0, 45], position: [0, 1, 0], scale: [2, 0.02, 0.2], shape: { type: 'box' } },
      { id: 'b', parent: 'g', name: 'Block', position: [turned, 0.4, 0], scale: [0.2, 0.2, 0.2], shape: { type: 'box' } },
    ] });
    expect(inspect(scene(0.5), 'g', () => undefined).loose).toHaveLength(1);
    expect(inspect(scene(-0.55), 'g', () => undefined).loose).toHaveLength(0);
    const ball = parseScene({ formatVersion: 1, nodes: [{ id: 'a', shape: { type: 'box' }, scale: [2, 3, 4], rotation: [10, 20, 30] }] });
    expect(measure(surfaceOf(ball, ball.nodes[0]!, () => undefined)!)).toMatchObject({ open: 0, volume: expect.closeTo(24) });
  });
});

describe('the loop', () => {
  it('P18-05 turns a request into named parts, a step for each action, and an end in words', async () => {
    const { agent, talk } = agentWith({ notes: ['A round seat on three legs.'], calls: calls(STOOL) }, { calls: calls([['check', { part: 'Stool' }]]) }, { notes: ['There is your stool.'] });
    const before = store.state.steps.length;
    await agent.ask('a stool');
    expect(last(agent)).toMatchObject({ state: 'done', steps: 5 });
    expect(store.state.steps.length).toBe(before + 5);
    expect(last(agent).lines.filter((l) => l.step).map((l) => l.text)).toEqual(['Add Stool', 'Add Seat', 'Add Leg 1', 'Add Leg 2', 'Add Leg 3']);
    expect(named('Seat').parent).toBe(named('Stool').id);
    expect(talk.heard[1]!.every((s) => 'answers' in s && !s.failed)).toBe(true);
    expect(talk.heard[2]![0]).toMatchObject({ text: expect.stringMatching(/Every part touches/) });
  });

  it('P18-04 stops at the limit, and goes on in the same talk when it is asked to', async () => {
    const { agent, talk } = agentWith({ calls: calls(STOOL.slice(0, 1)), cost: 0.3 }, { calls: calls(STOOL.slice(1, 2)), cost: 0.3 }, { notes: ['Done.'], cost: 0.1 });
    agent.most = { dollars: 0.5, tokens: 1 };
    await agent.ask('a stool');
    expect(last(agent)).toMatchObject({ state: 'stopped', why: expect.stringMatching(/about \$0\.60, which is your limit/) });
    expect(talk.heard).toHaveLength(2);
    await agent.ask('go on');
    // The result of what was done last is not lost, and comes before the new words.
    expect(talk.heard[2]).toMatchObject([{ answers: 'c0' }, { text: 'go on' }]);
    expect(agent.getState()).toMatchObject({ working: false, cost: expect.closeTo(0.7) });
  });

  it('P18-04 counts tokens where nobody names a price', async () => {
    const { agent } = agentWith({ calls: calls(STOOL.slice(0, 1)), cost: null, tokens: 40000 }, { calls: calls(STOOL.slice(1, 2)), cost: null, tokens: 20400 }, {});
    agent.most = { dollars: 0, tokens: 50000 };
    await agent.ask('a stool');
    expect(last(agent)).toMatchObject({ state: 'stopped', cost: null, tokens: 60400, why: expect.stringMatching(/used about 60,000 tokens, which is your limit/) });
  });

  it('P18-24 goes on with another service, which hears what was asked before and nothing that was owed', async () => {
    const { agent } = agentWith({ calls: calls(STOOL), cost: 9 }), other = new Scripted([{ notes: ['Wider now.'] }, {}]);
    await agent.ask('a stool');
    agent.goOnWith(other);
    await agent.ask('make it wider');
    expect(other.heard[0]).toHaveLength(1);
    expect((other.heard[0]![0] as { text: string }).text).toMatch(/You take over from another model\. .*"a stool"\. Look at the scene.*make it wider$/s);
    await agent.ask('and red');
    expect((other.heard[1]![0] as { text: string }).text).not.toMatch(/take over/);
    expect(agent.getState().requests).toHaveLength(3);
  });

  it('P18-09 stops while the model answers and between two actions, and every call still gets an answer', async () => {
    const { agent, talk } = agentWith((signal) => new Promise((_, fail) => signal.addEventListener('abort', () => fail(new DOMException('x', 'AbortError')))), { calls: calls(STOOL) }, { notes: ['ok'] });
    const { scene } = store.state, first = agent.ask('a stool');
    agent.stop();
    await first;
    expect([last(agent).state, store.state.scene]).toEqual(['stopped', scene]);
    const leave = store.subscribe(() => { if (store.state.scene.nodes.some((n) => n.name === 'Seat')) agent.stop(); });
    await agent.ask('a stool');
    leave();
    expect(last(agent).state).toBe('stopped');
    expect(store.state.scene.nodes.filter((n) => n.name?.startsWith('Leg'))).toEqual([]);
    await agent.ask('go on');
    expect(talk.heard[2]!.map((s) => ('answers' in s ? s.answers : s.text.split('\n').at(-1)))).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'go on']);
  });

  it('P18-15 tells the agent what was changed by hand since, and what is selected', async () => {
    const { agent, talk } = agentWith({ calls: calls(STOOL) }, {}, {});
    await agent.ask('a stool');
    store.commit('Move Leg 1', updateNode(store.state.scene, named('Leg 1').id, { position: [0.12, 0.217, 0.1] }));
    store.select(named('Seat').id);
    await agent.ask('make it higher');
    expect(talk.heard[2]).toEqual([{ text: `[Since your last answer the author did this by hand: "Move Leg 1". Selected now: "Seat" (${named('Seat').id}).]\n\nmake it higher` }]);
  });

  it('P18-17 takes back one request as one thing to undo, and keeps what was done by hand', async () => {
    const { agent } = agentWith({ calls: calls(STOOL) }, {}, { calls: calls([['add_part', { name: 'Cushion', type: 'cylinder', position: [0, 0.5, 0], scale: [0.3, 0.06, 0.3] }]]) }, {});
    await agent.ask('a stool');
    const added = store.state.steps.find((s) => s.label === 'Add Seat')!;
    store.commit('Change Seat', updateNode(store.state.scene, named('Seat').id, { shape: { ...named('Seat').shape!, color: '#ff0000' } }));
    await agent.ask('a cushion on it');
    store.commit('Move Floor', updateNode(store.state.scene, 'node-3', { position: [0, -0.1, 0] }));
    expect([agent.has(1), agent.has(2)]).toEqual([true, true]);
    agent.takeBack(2);
    expect([named('Cushion'), named('Seat').shape!.color, named('Floor').position[1], agent.has(2)]).toEqual([undefined, '#ff0000', -0.1, false]);
    store.undo();
    expect(named('Cushion')).toBeDefined();
    store.redo();
    // One that also changed a step of an earlier request puts it back.
    const { agent: other } = agentWith({ calls: calls([['change_step', { step: added.id, scale: [0.5, 0.04, 0.5] }]]) }, {});
    await other.ask('a wider seat');
    expect(named('Seat').scale[0]).toBe(0.5);
    other.takeBack(1);
    expect(named('Seat').scale[0]).toBe(0.36);
  });
});

describe('Claude', () => {
  const wire = (...answers: (ScriptedTurn | { status: number; body: string } | Error)[]) => {
    const sent: { headers: Headers; body: { messages: { role: string; content: unknown }[]; tools: unknown[]; system: string } }[] = [];
    const net = async (_: unknown, init?: RequestInit): Promise<Response> => {
      sent.push({ headers: new Headers(init!.headers), body: JSON.parse(init!.body as string) });
      const next = answers.shift()!;
      if (next instanceof Error) throw next;
      return 'status' in next ? new Response(next.body, { status: next.status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } })
        : new Response(answerOf(next, sent.length), { headers: { 'content-type': 'text/event-stream' } });
    };
    return { sent, talk: new ClaudeTalk('claude-opus-5-6', ABOUT, ABILITIES, net as typeof fetch) };
  };
  const signal = new AbortController().signal;

  it('P18-03 says in a sentence what is wrong, and the talk goes on afterwards', async () => {
    const { talk, sent } = wire(
      refusal(401, 'invalid x-api-key', 'authentication_error'), refusal(400, 'Your credit balance is too low to access the Anthropic API.'), refusal(429, 'slow down', 'rate_limit_error'), refusal(529, 'Overloaded', 'overloaded_error'),
      new TypeError('fetch failed'), new TypeError('fetch failed'), new TypeError('fetch failed'), { say: 'Here I am.' },
    );
    for (const words of [/does not accept this key/, /no credit left/, /limit of requests/, /too busy/, /could not be reached/]) await expect(talk.say([{ text: 'a stool' }], signal)).rejects.toThrow(words);
    expect(await talk.say([{ text: 'a stool' }], signal)).toMatchObject({ notes: ['Here I am.'], end: 'done' });
    expect(sent).toHaveLength(8);
  }, 20000);

  it('P18-11 never hands on an action from an answer that was cut short or refused', async () => {
    const add: [string, unknown] = ['add_part', { name: 'Seat', type: 'box' }];
    const { talk, sent } = wire({ calls: [add], stop: 'max_tokens' }, { calls: [add], stop: 'refusal' }, { calls: [add] }, { say: 'Done.' });
    expect(await talk.say([{ text: 'a' }], signal)).toMatchObject({ calls: [], end: 'too long' });
    expect(await talk.say([{ text: 'b' }], signal)).toMatchObject({ calls: [], end: 'refused' });
    const { calls: [call] } = await talk.say([{ text: 'c' }], signal);
    expect(call).toMatchObject({ name: 'add_part', input: add[1] });
    await talk.say([{ text: 'and this' }, { answers: call!.id, text: 'Added.', pictures: [{ of: 'From the front:', data: 'data:image/jpeg;base64,QUJD' }] }], signal);
    const { messages } = sent.at(-1)!.body;
    expect(messages.map((m) => m.role)).toEqual(['user', 'user', 'user', 'assistant', 'user']);
    expect(messages.at(-1)!.content).toMatchObject([{ type: 'tool_result', tool_use_id: call!.id, content: [{ text: 'Added.' }, {}, { type: 'image', source: { data: 'QUJD' } }] }, { type: 'text', text: 'and this' }]);
    // What was sent once is sent the same way again, or the maker's memory of it is worth nothing.
    expect(JSON.stringify(messages).startsWith(JSON.stringify(sent[2]!.body.messages).slice(0, -1))).toBe(true);
  });

  it('P18-04 counts what an answer costs', async () => {
    const { talk } = wire({ say: 'x', usage: { input_tokens: 1000, cache_creation_input_tokens: 2000, cache_read_input_tokens: 100000, output_tokens: 3000 } });
    expect((await talk.say([{ text: 'a' }], signal)).cost).toBeCloseTo(0.004 + 0.01 + 0.02 + 0.06);
  });

  it('P18-01 keys are only named where they are held, sent and typed', () => {
    for (const file of ['agent/agent.ts', 'agent/actions.ts', 'store.ts', 'projectFile.ts', 'storage.ts', 'publish/index.ts']) {
      let text = ''; try { text = readFileSync(`apps/editor/src/${file}`, 'utf8'); } catch { continue; }
      expect(text, file).not.toMatch(/holdKey|apiKey|keeper/);
    }
  });
});

type Reply = { json: string } | { status: number; body: string } | Error;
const never = new AbortController().signal;
/** A service without a library. Waits take no time, and are kept. */
function service(...replies: Reply[]) {
  const sent: { url: string; init: RequestInit; headers: Headers; body: Record<string, unknown> }[] = [], waits: number[] = [];
  const net = {
    fetch: (async (url: string, init: RequestInit) => {
      sent.push({ url, init, headers: new Headers(init.headers), body: JSON.parse(init.body as string) as Record<string, unknown> });
      const next = replies.shift()!;
      if (next instanceof Error) throw next;
      return 'json' in next ? new Response(next.json) : new Response(next.body, { status: next.status });
    }) as typeof fetch,
    pause: async (seconds: number) => { waits.push(seconds); },
  };
  return { net, sent, waits };
}
const PICTURE = { of: 'From the front:', data: 'data:image/jpeg;base64,QUJD' };
const ADD: [string, unknown] = ['add_part', { name: 'Seat', type: 'box' }], LOOK: [string, unknown] = ['take_pictures', { part: 'Seat' }];

describe('Gemini', () => {
  const wire = (...replies: (ScriptedTurn | Exclude<Reply, { json: string }>)[]) => {
    const on = service(...replies.map((r, i): Reply => (r instanceof Error || 'status' in r ? r : { json: geminiAnswer(r, i + 1) })));
    return { ...on, talk: new GeminiTalk(SERVICES.gemini.address, 'gemini-4-hydrogen', ABOUT, ABILITIES, on.net) };
  };
  const google = (status: number, message: string, ...details: unknown[]) => ({ status, body: JSON.stringify({ error: { code: status, message, details } }) });
  interface Content { role: string; parts: { text?: string; thoughtSignature?: string; functionCall?: { name: string; id: string }; functionResponse?: { name: string; id: string; response: object; parts?: unknown[] } }[] }
  /** What Google insists on: each answer with calls is followed by exactly their results, and calls of this request are signed. */
  const lawful = (contents: Content[]) => {
    const asked = contents.map((c) => c.role === 'user' && c.parts.some((p) => p.text)).lastIndexOf(true);
    contents.forEach((c, i) => {
      const made = c.parts.flatMap((p) => p.functionCall ?? []);
      if (!made.length) return;
      if (i > asked) expect(c.parts.find((p) => p.functionCall)!.thoughtSignature).toMatch(/^signed/);
      expect(contents[i + 1]!.parts.map((p) => [p.functionResponse?.name, p.functionResponse?.id])).toEqual(made.map((f) => [f.name, f.id]));
    });
  };

  it('P18-24 sends actions, results and pictures the way Google wants them, and signatures back as they came', async () => {
    const { talk, sent } = wire({ say: 'A seat.', calls: [ADD, LOOK] }, { calls: [ADD] }, { say: 'Done.' }, { say: 'Red.' });
    const first = await talk.say([{ text: 'a stool' }], never);
    expect(first).toMatchObject({ end: 'asks', notes: ['A seat.'], calls: [{ name: 'add_part', input: ADD[1] }, { name: 'take_pictures' }] });
    const second = await talk.say([{ answers: first.calls[0]!.id, text: 'No.', failed: true }, { answers: first.calls[1]!.id, text: 'Taken.', pictures: [PICTURE] }], never);
    expect(await talk.say([{ answers: second.calls[0]!.id, text: 'Added.' }], never)).toMatchObject({ end: 'done', notes: ['Done.'] });
    const contents = (i: number) => sent[i]!.body.contents as Content[];
    for (const i of [1, 2]) lawful(contents(i));
    expect(contents(1)[2]!.parts).toEqual([
      { functionResponse: { name: 'add_part', id: 'g1-0', response: { error: 'No.' } } },
      { functionResponse: { name: 'take_pictures', id: 'g1-1', response: { output: 'Taken.', pictures: [`1. ${PICTURE.of}`] }, parts: [{ inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } }] } },
    ]);
    expect(JSON.stringify(contents(2)).startsWith(JSON.stringify(contents(1)).slice(0, -1))).toBe(true);
    // Another model gets the same talk without what this one signed.
    talk.use(2, 'gemini-4-neon');
    await talk.say([{ text: 'red' }], never);
    expect(sent[3]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent');
    expect(JSON.stringify(contents(3))).not.toMatch(/signed/);
    lawful(contents(3));
  });

  it('P18-03 waits when a minute is full, and says so when the day is, the key is wrong or the line is cut', async () => {
    const quota = (id: string, wait?: string) => google(429, 'You exceeded your current quota, please check your plan and billing details.', { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: id }] }, ...(wait ? [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: wait }] : []));
    const cut = () => new TypeError('Failed to fetch');
    const { talk, waits } = wire(
      quota('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '34.2s'), { say: 'Here I am.' }, quota('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '11s'),
      google(400, 'API key not valid. Please pass a valid API key.', { reason: 'API_KEY_INVALID' }), google(404, 'not found'), google(503, 'overloaded'), google(503, 'overloaded'), google(503, 'overloaded'), cut(), cut(), cut(), { say: 'Back.' },
    );
    const told: string[] = [];
    expect(await talk.say([{ text: 'a' }], never, (why) => told.push(why))).toMatchObject({ notes: ['Here I am.'] });
    expect([waits, told]).toEqual([[35.2], ['Waiting 36 s, because Google allows no more requests right now']]);
    for (const words of [/used up what Google allows for gemini-4-hydrogen in a day/, /Google does not accept this key/, /no model “gemini-4-hydrogen”/, /too busy/, /could not be reached/]) await expect(talk.say([{ text: 'a' }], never)).rejects.toThrow(words);
    expect(await talk.say([{ text: 'a' }], never)).toMatchObject({ notes: ['Back.'] });
  });

  it('P18-11 never hands on an action from an answer that was cut short, refused or broken', async () => {
    const { talk, sent } = wire({ say: 'Well', calls: [ADD], stop: 'MAX_TOKENS' }, { calls: [ADD], stop: 'SAFETY' }, { calls: [ADD], stop: 'MALFORMED_FUNCTION_CALL' }, { calls: [ADD] }, ...[1, 2, 3].map(() => ({ stop: 'MALFORMED_FUNCTION_CALL' })), { say: 'Done.' });
    expect(await talk.say([{ text: 'a' }], never)).toMatchObject({ calls: [], end: 'too long' });
    expect(await talk.say([{ text: 'b' }], never)).toMatchObject({ calls: [], end: 'refused' });
    const { calls: [call] } = await talk.say([{ text: 'c' }], never);
    await expect(talk.say([{ answers: call!.id, text: 'Added.' }], never)).rejects.toThrow(/broke off/);
    expect(await talk.say([{ text: 'go on' }], never)).toMatchObject({ end: 'done' });
    lawful(sent.at(-1)!.body.contents as Content[]);
  });

  it('P18-24 asks again when nothing comes back, and takes it as the end when it stays that way', async () => {
    const { talk, sent } = wire({}, { calls: [ADD] }, {}, {}, {});
    const { calls: [call] } = await talk.say([{ text: 'a' }], never);
    expect(await talk.say([{ answers: call!.id, text: 'Added.' }], never)).toMatchObject({ end: 'done', notes: [] });
    expect(sent).toHaveLength(5);
  });

  it('P18-04 counts what an answer costs, with what was thought and what was read again', async () => {
    const usage = { promptTokenCount: 101000, cachedContentTokenCount: 100000, candidatesTokenCount: 1000, thoughtsTokenCount: 2000 };
    const { talk } = wire({ say: 'x', usage }, { say: 'x', usage });
    const turn = await talk.say([{ text: 'a' }], never);
    expect(turn.cost).toBeCloseTo(0.0015 + 0.0075 + 0.0225);
    talk.use(1, 'gemini-next');
    expect(await talk.say([{ text: 'a' }], never)).toMatchObject({ cost: null, tokens: 104000 });
  });
});

describe('a service in OpenAI’s format', () => {
  const wire = (...replies: (ScriptedTurn | Reply)[]) => {
    const on = service(...replies.map((r, i): Reply => (r instanceof Error || 'status' in r || 'json' in r ? r : { json: openAnswer(r, i + 1) })));
    return { ...on, talk: new OpenTalk('https://api.openai.com/v1', 'gpt-builder', ABOUT, ABILITIES, on.net) };
  };
  const said = (status: number, message: string, code?: string) => ({ status, body: JSON.stringify({ error: { message, code } }) });

  it('P18-24 sends each result to its call, pictures after them, and arguments that make no sense are asked for again', async () => {
    const broken = { json: openAnswer({ calls: [ADD] }).replace('\\"box\\"}', '\\"bo') };
    const { talk, sent } = wire(broken, { say: 'A seat.', calls: [ADD, LOOK] }, { say: 'Done.' });
    const { calls: made, end } = await talk.say([{ text: 'a stool' }], never);
    expect([end, made.map((c) => c.input)]).toEqual(['asks', [ADD[1], LOOK[1]]]);
    expect(sent).toHaveLength(2);
    await talk.say([{ answers: made[0]!.id, text: 'No.', failed: true }, { answers: made[1]!.id, text: 'Taken.', pictures: [PICTURE] }], never);
    const messages = sent[2]!.body.messages as { role: string; content: unknown; tool_call_id?: string }[];
    expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool', 'tool', 'user']);
    expect(messages.slice(3, 5)).toEqual([{ role: 'tool', tool_call_id: 'o2-0', content: 'This failed: No.' }, { role: 'tool', tool_call_id: 'o2-1', content: 'Taken.' }]);
    expect(messages[5]!.content).toContainEqual({ type: 'image_url', image_url: { url: PICTURE.data } });
    expect(messages[2]).not.toHaveProperty('refusal');
  });

  it('P18-25 does without pictures or thinking where the model cannot, and says when it cannot use tools', async () => {
    const { talk, sent } = wire(
      said(400, 'Function tools with reasoning_effort are not supported for this model in /v1/chat/completions. Set reasoning_effort to none.'), { calls: [LOOK] },
      said(400, 'This model does not support image input.'), { say: 'Done.' }, said(400, 'this model does not support tools'), said(404, 'model not found'),
    );
    const { calls: [look] } = await talk.say([{ text: 'a stool' }], never);
    expect(sent[1]!.body.reasoning_effort).toBe('none');
    expect(await talk.say([{ answers: look!.id, text: 'Taken.', pictures: [PICTURE] }], never)).toMatchObject({ end: 'done' });
    expect(JSON.stringify(sent[3]!.body)).toMatch(/cannot see pictures/);
    expect(JSON.stringify(sent[3]!.body)).not.toMatch(/image_url/);
    await expect(talk.say([{ text: 'b' }], never)).rejects.toThrow(/“gpt-builder” cannot use tools.*Choose another model/);
    await expect(talk.say([{ text: 'b' }], never)).rejects.toThrow(/has no model “gpt-builder”/);
  });

  it('P18-03 and P18-11 says what is wrong, waits where it helps, and drops actions of an answer that is not whole', async () => {
    const { talk, waits } = wire(said(401, 'Incorrect API key provided'), said(429, 'You exceeded your current quota', 'insufficient_quota'), said(429, 'slow down'), said(429, 'slow down'), { calls: [ADD], stop: 'length' }, { calls: [ADD], stop: 'content_filter' });
    await expect(talk.say([{ text: 'a' }], never)).rejects.toThrow(/api\.openai\.com does not accept this key/);
    await expect(talk.say([{ text: 'a' }], never)).rejects.toThrow(/no credit left/);
    expect(await talk.say([{ text: 'a' }], never)).toMatchObject({ calls: [], end: 'too long' });
    expect(waits).toEqual([5, 10]);
    expect(await talk.say([{ text: 'a' }], never)).toMatchObject({ calls: [], end: 'refused' });
  });

  it('P18-04 takes the cost from the service, or counts tokens', async () => {
    const { talk } = wire({ say: 'x', usage: { prompt_tokens: 1000, completion_tokens: 200, cost: 0.03 } }, { say: 'x', usage: { prompt_tokens: 1000, completion_tokens: 200 } });
    expect(await talk.say([{ text: 'a' }], never)).toMatchObject({ cost: 0.03, tokens: 1200 });
    expect(await talk.say([{ text: 'a' }], never)).toMatchObject({ cost: null, tokens: 1200 });
  });

  it('P18-26 an address has to keep the key safe on its way', () => {
    for (const wrong of ['', 'localhost', 'http://example.com/v1', 'ftp://example.com', 'https://me:secret@example.com/v1', 'javascript:alert(1)']) expect(addressOf(wrong), wrong).toHaveProperty('wrong');
    expect(addressOf(' https://api.example.com/v1/chat/completions/ ')).toEqual({ address: 'https://api.example.com/v1' });
    for (const here of ['http://localhost:11434/v1', 'http://127.0.0.1:1234/v1']) expect(addressOf(here)).toEqual({ address: here });
  });

  it('P18-24 describes every action in words that all services know', () => {
    const keywords = new Set<string>(), walk = (v: unknown, names = false): void => {
      if (Array.isArray(v)) v.forEach((x) => walk(x));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (!names) keywords.add(k); walk(x, k === 'properties' && !names); }
    };
    for (const { input } of ABILITIES) {
      const now = plain(input) as { properties: object; required?: string[] };
      expect(Object.keys(now.properties)).toEqual(Object.keys((input as { properties: object }).properties));
      expect(now.required).toEqual(input.required);
      walk(now);
    }
    expect([...keywords].sort()).toEqual(['additionalProperties', 'anyOf', 'description', 'enum', 'items', 'maxItems', 'maximum', 'minItems', 'minimum', 'properties', 'required', 'type']);
  });
});

describe('the keeper of keys', () => {
  const KEY = 'sk-secret-0123456789abcdef', at = 'https://api.example.com/v1';
  const keeper = (net: (url: string, init: RequestInit) => Promise<Response>) => {
    const said: Kept[] = [], sent: { url: string; init: RequestInit; headers: Headers }[] = [];
    const it = new Keeper((r) => said.push(r), (async (url: string, init: RequestInit) => { sent.push({ url, init, headers: new Headers(init.headers) }); return net(url, init); }) as typeof fetch);
    return { it, said, sent };
  };
  const ask = (url: string, headers: [string, string][] = [], id = 1): Order => ({ do: 'ask', id, url, method: 'POST', headers, body: '{}' });

  it('P18-27 sends a key only to the address and paths that it is for', async () => {
    const { it: keeps, said, sent } = keeper(async () => new Response('{}'));
    await keeps.take({ do: 'hold', address: at, form: 'open', key: KEY });
    for (const url of ['https://api.example.com.evil.net/v1/models', 'https://api.example.com/v1.evil/models', 'https://api.example.com/v1/files', 'https://api.example.com/v1/models/../../steal', 'https://evil.net/v1/models', 'https://api.example.com/models', `${at}/models?to=evil`]) await keeps.take(ask(url));
    expect(sent).toHaveLength(0);
    expect(said.every((r) => 'failed' in r)).toBe(true);
    await keeps.take(ask(`${at}/chat/completions`, [['content-type', 'application/json'], ['authorization', 'Bearer other'], ['x-forward-to', 'evil']]));
    expect([...sent[0]!.headers]).toEqual([['authorization', `Bearer ${KEY}`], ['content-type', 'application/json']]);
    expect(sent[0]!.init).toMatchObject({ redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    expect(`${sent[0]!.url} ${sent[0]!.init.body as string}`).not.toContain(KEY);
  });

  it('P18-27 puts each key where its service wants it', async () => {
    for (const [form, address, path, name] of [['claude', SERVICES.claude.address, '/v1/messages?beta=true', 'x-api-key'], ['gemini', SERVICES.gemini.address, '/models/gemini-4-hydrogen:generateContent', 'x-goog-api-key']] as const) {
      const { it: keeps, sent } = keeper(async () => new Response('{}'));
      await keeps.take({ do: 'hold', address, form, key: KEY });
      await keeps.take(ask(address + path));
      expect([...sent[0]!.headers]).toEqual([[name, KEY]]);
    }
  });

  it('P18-27 never says a key, also when the service repeats it or the request fails', async () => {
    let next: () => Promise<Response> = async () => new Response(`{"error":"${KEY} is wrong"}`, { status: 401, headers: { 'request-id': KEY, 'set-cookie': 'a=b' } });
    const { it: keeps, said } = keeper(() => next());
    await keeps.take({ do: 'hold', address: at, form: 'open', key: KEY });
    await keeps.take(ask(`${at}/models`));
    expect(said[0]).toMatchObject({ status: 401, body: '{"error":"(your key) is wrong"}' });
    next = async () => { throw new TypeError(`cannot send ${KEY}`); };
    await keeps.take(ask(`${at}/models`));
    expect(said[1]).toEqual({ id: 1, failed: true });
    await keeps.take({ do: 'forget', address: at });
    next = async () => new Response('{}');
    await keeps.take(ask(`${at}/models`));
    expect(said[2]).toEqual({ id: 1, failed: true });
    expect(JSON.stringify(said)).not.toContain(KEY);
  });

  it('P18-28 knows a key when it sees one', () => {
    for (const [text, whose] of [[`use sk-ant-${'a1'.repeat(20)}`, 'claude'], [`AIza${'b2'.repeat(18)}`, 'gemini'], [`sk-or-v1-${'c3'.repeat(20)}`, 'openrouter'], [`sk-${'d4'.repeat(20)}`, 'any'], ['a desk-organiser with sk-legs', null], ['a stool', null]] as const) expect(keyIn(text), text).toBe(whose);
  });
});
