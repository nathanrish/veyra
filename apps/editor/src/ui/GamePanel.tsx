import { roleOf, WIDEST_DOOR, type KindName, type Role, type SceneNode } from '@veyra/core';
import { hasGround, type EditorState, type EditorStore } from '../store.ts';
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
  const nothingSolid = role === 'player' && !hasGround(scene);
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
      {nothingSolid && <p className="error">Nothing is solid yet, so the player will fall. Select the ground and make it solid.</p>}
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
];

/** What a thing is, and the few things there are to say about one of those. */
export function KindPanel({ store, node }: { store: EditorStore; node: SceneNode }) {
  const { kind } = node;
  const done = () => store.seal();
  return (
    <>
      <Field label="What it is">
        {(id) => (
          <select id={id} className="kind" value={kind?.is ?? ''} onChange={(e) => store.setKind(node.id, (e.target.value || null) as KindName | null)}>
            <option value="">Just an object</option>
            {KINDS.map((k) => <option key={k.is} value={k.is}>{k.name}</option>)}
          </select>
        )}
      </Field>
      {kind && <p className="quiet">{KINDS.find((k) => k.is === kind.is)!.hint}</p>}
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
    </>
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
