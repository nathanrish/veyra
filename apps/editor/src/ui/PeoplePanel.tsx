import { useState, useSyncExternalStore } from 'react';
import { LONGEST_NAME, MOST_GUESTS } from '@veyra/core/room';
import type { EditorState, EditorStore } from '../store.ts';
import { colourOf, Together } from '../together/session.ts';
import type { Viewport } from '../viewport.ts';
import { Field } from './fields.tsx';
import { Squares } from './Squares.tsx';

interface Props { store: EditorStore; state: EditorState; viewport: Viewport; together: Together | null; onOpen: (together: Together | null) => void; onHide: () => void }

const WHY: Partial<Record<string, string>> = {
  unavailable: 'The site did not answer, so nobody can come in. Building goes on as before.',
  refused: 'Letting people in needs you to be signed in here. Reload the page to sign in again.',
  closed: 'The room is closed. The old link no longer works.',
};

/** Lets friends into the scene while it is being built. */
export default function PeoplePanel({ store, state, viewport, together, onOpen, onHide }: Props) {
  return (
    <section className="people-panel" aria-label="People in this scene">
      <div className="title"><h2>Build while they play</h2><button className="mini" aria-label="Hide this" title="Hide this" onClick={onHide}>×</button></div>
      {together ? <Room {...{ store, state, together }} onAgain={() => onOpen(new Together(store, viewport))} /> : <>
        <p>Friends open your link and walk around in this scene while you go on building. They need no account.</p>
        <p className="quiet">Each of them gets a copy of this scene and its models. Your computer talks to theirs directly, so they can find out its network address. They cannot change anything.</p>
        <button className="primary" onClick={() => onOpen(new Together(store, viewport))}>Open the room</button>
      </>}
    </section>
  );
}

function Room({ store, state, together, onAgain }: { store: EditorStore; state: EditorState; together: Together; onAgain: () => void }) {
  const { stage, code, host, hidden, people } = useSyncExternalStore(together.subscribe, together.getState);
  const [copied, setCopied] = useState('');
  if (stage === 'opening') return <p role="status">Opening the room…</p>;
  if (stage !== 'open') return <><p role="status">{WHY[stage]}</p><button className="primary" onClick={onAgain}>Open a new room</button></>;
  const address = `${location.origin}/visit/#${code}`;
  return (
    <>
      <button className="primary" onClick={() => navigator.clipboard.writeText(address).then(() => setCopied(address), () => {})}>{copied === address ? 'Copied' : 'Copy the link'}</button>
      <details><summary>Show it to a phone</summary><Squares text={address} label="A code that opens this scene on a phone" /></details>
      {!state.running && <div className="note" role="note"><p>The scene stands still for your guests.</p><button onClick={() => { store.startPlay(); store.setHands('change'); }}>Let it run</button></div>}
      <h3>{people.length ? `${people.length} of at most ${MOST_GUESTS} guests` : 'Nobody is here yet'}</h3>
      {people.length > 0 && <ul className="guests">{people.map(({ guest, name, away }) => (
        <li key={guest}>
          <i style={{ background: colourOf(guest) }} /><span>{name}{away && <small>Lost the connection, may come back</small>}</span>
          <button aria-label={`Send away ${name}`} title="Their link stops working. The others stay." onClick={() => together.sendAway(guest)}>Send away</button>
        </li>
      ))}</ul>}
      <Field label="Guests see you as">{(id) => <input id={id} value={host} maxLength={LONGEST_NAME} onChange={(e) => together.setHost(e.target.value)} />}</Field>
      <label className="check"><input type="checkbox" checked={hidden} onChange={(e) => together.hideNames(e.target.checked)} />Hide the names of guests</label>
      <p className="quiet">Whoever has the link can come in. Keep this page open and in front, because it runs the scene for everyone.</p>
      <button className="danger" onClick={() => together.close()}>Close the room</button>
    </>
  );
}
