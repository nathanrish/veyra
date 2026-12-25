import { canJoin, MOST_JOINED, roleOf, WIDEST_DOOR, type KindName, type Kind, type Role, type Scene, type SceneNode } from '@veyra/core';
import { useEffect } from 'react';
import { aKind, canBeSeveral, hasGround, type EditorState, type EditorStore } from '../store.ts';
import { canTry } from '../turning.ts';
import { Field, NumberInput } from './fields.tsx';

const ROLES: { role: Role; name: string; hint: string }[] = [
  { role: 'none', name: 'None', hint: 'The player passes through it.' },
  { role: 'player', name: 'The player', hint: 'Visitors move it with the arrow keys and Space, or with a stick on a phone.' },
  { role: 'solid', name: 'Solid', hint: 'The player can stand on it and cannot pass through it.' },
  { role: 'falling', name: 'Falls and rolls', hint: 'It drops, rests on solid things, and can be pushed.' },
  { role: 'zone', name: 'Notices the player', hint: 'The player passes through it, and it can react.' },
];

/** What one object is for in a game. */
export function RolePanel({ store, state: { scene }, node }: { store: EditorStore; state: EditorState; node: SceneNode }) {
  const role = roleOf(scene, node.id);
  const { player } = scene;
  const done = () => store.seal();
  const nothingSolid = role === 'player' && !hasGround(scene, node.id);
  return (
    <>
      <Field label="In a game">
        {(id) => (
          <select id={id} className="role" value={role} onChange={(e) => store.setRole(node.id, e.target.value as Role)}>
            {ROLES.map((r) => <option key={r.role} value={r.role}>{r.name}</option>)}
          </select>
        )}
      </Field>
      <p className="quiet">{ROLES.find((r) => r.role === role)!.hint}</p>
      {nothingSolid && <p className="error">Nothing solid is under the player, so it will fall. Select the ground and make it solid.</p>}
      {role === 'player' && player && <>
        <Field label="Speed">
          {(id) => <NumberInput id={id} value={player.speed} min={0.1} max={20} step={0.5} onDone={done} onChange={(speed) => store.changePlayer({ speed }, 'speed')} />}
        </Field>
        <Field label="Jump height">
          {(id) => <NumberInput id={id} value={player.jump} min={0} max={10} onDone={done} onChange={(jump) => store.changePlayer({ jump }, 'jump')} />}
        </Field>
        <Field label="Camera">
          {(id) => (
            <select id={id} value={player.camera} onChange={(e) => store.changePlayer({ camera: e.target.value as 'follow' })}>
              <option value="follow">Follows the player</option><option value="fixed">Stays where it is</option>
            </select>
          )}
        </Field>
      </>}
    </>
  );
}

const KINDS: { is: KindName; name: string; hint: string }[] = [
  { is: 'door', name: 'A door', hint: 'It opens for whoever walks up to it or presses it, away from them, and shuts behind them.' },
  { is: 'car', name: 'A car', hint: 'Press it to get in. The arrow keys or the stick drive it.' },
  { is: 'lamp', name: 'A lamp', hint: 'Press it to turn it on or off.' },
  { is: 'drawer', name: 'Drawers', hint: 'Press one to slide it out, and again to shut it.' },
  { is: 'switch', name: 'A switch', hint: 'Press it to turn everything it works on or off.' },
  { is: 'fan', name: 'A fan', hint: 'It spins. Press it to turn it on or off.' },
  { is: 'ball', name: 'A ball', hint: 'It bounces and rolls. Walk into it, or press it to kick it.' },
  { is: 'cloth', name: 'Cloth', hint: 'It hangs from its top edge and moves out of the way of whoever walks through it.' },
  { is: 'glass', name: 'Glass', hint: 'It breaks when a ball, a car or something falling hits it hard enough. Playing again makes it whole.' },
  { is: 'character', name: 'A character', hint: 'A model with a skeleton. When it is the player, it walks with the clips that came with it.' },
];

/** What moves in a model that is one of these, or where its light is. */
export const MOVES: Partial<Record<KindName, string>> = { door: 'leaf', drawer: 'drawers', car: 'wheels', fan: 'blades', switch: 'lever', lamp: 'bulb', cloth: 'cloth', glass: 'pane' };

/** What Veyra made of an imported model, and how to put that right. */
function ModelPanel({ store, node, is }: { store: EditorStore; node: SceneNode; is: KindName | null }) {
  useEffect(() => store.lookIntoModel(node), [store, node]);
  const found = store.importedFrom(node), pressing = store.state.pressing === node.id;
  const offer = is ? undefined : found?.guesses[0], moves = is && MOVES[is];
  return (
    <>
      {is && found?.now?.is === is && <p className="quiet">{found.now.why}</p>}
      {offer && !pressing && <div className="offer">
        <p>This {offer.sure ? 'is' : 'could be'} {aKind(offer.is)}. {offer.why}</p>
        <button onClick={() => store.setKind(node.id, offer.is)}>Make it {aKind(offer.is)}</button>
      </div>}
      {is === 'character' && <button title="Do a move in front of your webcam, and it does the same" onClick={() => store.startActing(node.id)}>Act a move for it</button>}
      {moves && !pressing && <button onClick={() => store.startPressing(node.id)}>Choose the {moves}</button>}
      {pressing && <p className="offer">{is && canBeSeveral(is) ? `Press the ${moves} in the picture. Press more to add them, or one of them again to take it away.` : `Press ${is && is !== 'car' ? `the ${moves}` : 'a wheel'} in the picture.`}</p>}
    </>
  );
}

/** What a thing is, and the few things there are to say about one of those. */
export function KindPanel({ store, scene, node }: { store: EditorStore; scene: Scene; node: SceneNode }) {
  const { kind } = node, model = store.isOneModel(node.id), is = kind?.is ?? (model ? store.kindOfModel(node) : null);
  const done = () => store.seal();
  const number = (label: string, key: string, value: number, min: number, max: number, step: number) => (
    <Field label={label}>
      {(id) => <NumberInput id={id} value={value} {...{ min, max, step }} onDone={done} onChange={(v) => store.changeKind(node.id, { [key]: v } as Partial<Kind>, key)} />}
    </Field>
  );
  return (
    <>
      <Field label="What it is">
        {(id) => (
          <select id={id} className="kind" value={is ?? ''} onChange={(e) => store.setKind(node.id, (e.target.value || null) as KindName | null)}>
            <option value="">{model ? 'Just a model' : 'Just an object'}</option>
            {KINDS.map((k) => <option key={k.is} value={k.is}>{k.name}</option>)}
          </select>
        )}
      </Field>
      {is && <p className="quiet">{KINDS.find((k) => k.is === is)!.hint}</p>}
      {model && <ModelPanel {...{ store, node, is }} />}
      {is && !store.state.running && canTry(scene, node.id) && <button aria-pressed={store.state.trying === node.id} onClick={() => store.tryOut(store.state.trying ? null : node.id)}>Try it</button>}
      {kind?.is === 'door' && <>
        <Field label="Hinges">
          {(id) => (
            <select id={id} value={kind.hinge} onChange={(e) => store.changeKind(node.id, { hinge: e.target.value as 'left' })}>
              <option value="left">On the left</option><option value="right">On the right</option>
            </select>
          )}
        </Field>
        <Field label="Opens to">
          {(id) => <NumberInput id={id} value={kind.widest} min={10} max={WIDEST_DOOR} step={5} onDone={done} onChange={(widest) => store.changeKind(node.id, { widest }, 'widest')} />}
        </Field>
      </>}
      {kind?.is === 'car' && <Field label="Top speed">
        {(id) => <NumberInput id={id} value={kind.topSpeed} min={1} max={40} step={1} onDone={done} onChange={(topSpeed) => store.changeKind(node.id, { topSpeed }, 'topSpeed')} />}
      </Field>}
      {kind?.is === 'lamp' && <label className="check"><input type="checkbox" checked={kind.on} onChange={(e) => store.changeKind(node.id, { on: e.target.checked })} />On at the start</label>}
      {kind?.is === 'drawer' && <>
        <Field label="Open towards">
          {(id) => (
            <select id={id} value={kind.front} onChange={(e) => store.changeKind(node.id, { front: e.target.value as 'front' })}>
              <option value="front">The front</option><option value="back">The back</option><option value="left">The left</option><option value="right">The right</option>
            </select>
          )}
        </Field>
        {number('How far out', 'reach', kind.reach, 0.1, 1, 0.05)}
      </>}
      {kind?.is === 'switch' && <SwitchPanel {...{ store, scene, node, kind }} />}
      {kind?.is === 'fan' && <>
        {number('Turns a second', 'speed', kind.speed, 0.1, 10, 0.5)}
        <Field label="Spins around">
          {(id) => (
            <select id={id} value={kind.axle} onChange={(e) => store.changeKind(node.id, { axle: e.target.value as 'y' })}>
              <option value="y">A line going up</option><option value="z">A line to the front</option><option value="x">A line to the side</option>
            </select>
          )}
        </Field>
        <label className="check"><input type="checkbox" checked={kind.on} onChange={(e) => store.changeKind(node.id, { on: e.target.checked })} />On at the start</label>
      </>}
      {kind?.is === 'ball' && number('Bounce', 'bounce', kind.bounce, 0, 1, 0.1)}
      {kind?.is === 'cloth' && number('Wind', 'wind', kind.wind, 0, 1, 0.1)}
      {kind?.is === 'glass' && number('Breaks at speed', 'strength', kind.strength, 0.5, 40, 1)}
    </>
  );
}

/** What a switch turns on and off. */
function SwitchPanel({ store, scene, node, kind }: { store: EditorStore; scene: Scene; node: SceneNode; kind: Extract<Kind, { is: 'switch' }> }) {
  const all = scene.nodes.filter(canJoin);
  if (!all.length) return <p className="quiet">Add a lamp, a fan or a door, then choose here what the switch works.</p>;
  return (
    <fieldset className="joined">
      <legend>What it works</legend>
      {all.map((n) => {
        const joined = kind.works.includes(n.id);
        return (
          <label className="check" key={n.id}>
            <input type="checkbox" checked={joined} disabled={!joined && kind.works.length >= MOST_JOINED}
              onChange={() => store.changeKind(node.id, { works: joined ? kind.works.filter((x) => x !== n.id) : [...kind.works, n.id] })} />{store.nameOf(n.id)}
          </label>
        );
      })}
      {all.some((n) => n.kind!.is === 'door' && kind.works.includes(n.id)) && <p className="quiet">A door with a switch no longer opens by itself.</p>}
    </fieldset>
  );
}

const MOST_COUNTERS = 10;

/** Points, lives and whatever else a game counts. */
export function CountersPanel({ store, state: { scene } }: { store: EditorStore; state: EditorState }) {
  const { counters, player } = scene;
  const done = () => store.seal();
  return (
    <>
      <h2>Game</h2>
      <p className="quiet">{player ? `Visitors play as ${store.nameOf(player.node)}.` : 'To make this a game, select an object and choose The player.'}</p>
      {counters.map((c, i) => {
        const which = `Counter ${i + 1}`;
        return (
          <div className="reaction" key={c.id}>
            <div className="when">
              <input aria-label={`${which} name`} value={c.name} maxLength={40} onBlur={done} onChange={(e) => store.changeCounter(c.id, { name: e.target.value }, 'name')} />
              <button className="mini" aria-label={`Remove ${which.toLowerCase()}`} title="Remove" onClick={() => store.removeCounter(c.id)}>×</button>
            </div>
            <Field label="Starts at">
              {(id) => <NumberInput id={id} value={c.start} step={1} onDone={done} onChange={(start) => store.changeCounter(c.id, { start }, 'start')} />}
            </Field>
            <label className="check"><input type="checkbox" checked={c.show} onChange={(e) => store.changeCounter(c.id, { show: e.target.checked })} />Show it on screen</label>
          </div>
        );
      })}
      <button disabled={counters.length >= MOST_COUNTERS} onClick={() => store.addCounter()}>Add a counter</button>
    </>
  );
}
