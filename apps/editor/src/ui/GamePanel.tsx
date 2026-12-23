import { roleOf, type Role, type SceneNode } from '@veyra/core';
import type { EditorState, EditorStore } from '../store.ts';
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
  const nothingSolid = role === 'player' && !scene.nodes.some((n) => n.body === 'solid');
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
