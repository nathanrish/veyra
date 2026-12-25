import { isGame, MOST_STOPS, type Arrival, type Stop } from '@veyra/core';
import type { EditorState, EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Field, NumberInput } from './fields.tsx';
import { KeyPicker } from './Reactions.tsx';
import { canScroll, NOTHING_TO_SCROLL } from './TimelinePanel.tsx';

const PACES: { ease: Arrival['ease']; name: string }[] = [
  { ease: 'inOut', name: 'Smooth' }, { ease: 'linear', name: 'Steady' }, { ease: 'in', name: 'Speed up' }, { ease: 'out', name: 'Slow down' },
];

/** The order in which visitors see the cameras. */
export function JourneyPanel({ store, state, viewport, onPlay }: {
  store: EditorStore; state: EditorState; viewport: Viewport | null; onPlay: (stop: number) => void;
}) {
  const { scene } = state;
  const { cameras, journey } = scene;
  const game = isGame(scene);
  const edit = (i: number, change: Partial<Stop>, key?: string) =>
    store.setJourney('Change stop', journey.map((s, j) => (j === i ? { ...s, ...change } : s)), key && `${i}.${key}`);
  const swap = (i: number) => store.setJourney('Move stop', journey.map((s, j) => (j === i - 1 ? journey[i]! : j === i ? journey[i - 1]! : s)));
  return (
    <>
      <h2>Journey</h2>
      <p className="quiet">{game
        ? 'The opening of the game, shown once after Start. Then the camera goes to the player. Visitors can tap to hurry it along.'
        : 'The cameras in the order visitors see them.'}</p>
      {!cameras.length && <>
        <p>Add a camera first. It keeps the view you have now.</p>
        <button disabled={!viewport} onClick={() => store.addCamera(viewport!.currentView())}>Add camera</button>
      </>}
      {journey.map((stop, i) => {
        const last = i === journey.length - 1;
        return (
          <fieldset className="section stop" key={i}>
            <legend>Stop {i + 1}</legend>
            <div className="when">
              <select aria-label={`Stop ${i + 1} camera`} value={stop.camera} onChange={(e) => edit(i, { camera: e.target.value })}>
                {cameras.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}
              </select>
              <button className="mini" aria-label={`Move stop ${i + 1} up`} title="Move up" disabled={i === 0} onClick={() => swap(i)}>↑</button>
              <button className="mini" aria-label={`Move stop ${i + 1} down`} title="Move down" disabled={last} onClick={() => swap(i + 1)}>↓</button>
              <button className="mini" aria-label={`Remove stop ${i + 1}`} title="Remove"
                onClick={() => store.setJourney('Remove stop', journey.filter((_, j) => j !== i))}>×</button>
            </div>
            {i > 0 && <ArrivalFields name={`Stop ${i + 1}`} arrive={stop.arrive} scrolled={journey[i - 1]!.next.event === 'scroll'} onDone={() => store.seal()}
              onChange={(arrive, key) => edit(i, { arrive }, key)} />}
            {last && !game ? <p className="quiet">The view stays here.</p>
              : <NextFields {...{ store, state, stop, game }} name={`Stop ${i + 1}`} onChange={(next, key) => edit(i, { next }, key)} />}
            <button onClick={() => onPlay(i)}>Play from here</button>
          </fieldset>
        );
      })}
      {cameras.length > 0 && <button disabled={journey.length >= MOST_STOPS} onClick={() => store.addStop()}>Add a stop</button>}
      <button disabled={!viewport} title="Walk around with your phone, and the camera does the same" onClick={() => store.startFilming(true)}>Film with your phone</button>
    </>
  );
}

/** How the picture gets to a camera: a cut, or a move with a length and a pace. */
export function ArrivalFields({ name, arrive, scrolled, onChange, onDone }: {
  name: string; arrive: Arrival; scrolled?: boolean; onChange: (arrive: Arrival, key?: string) => void; onDone: () => void;
}) {
  const moves = arrive.seconds > 0;
  return (
    <>
      <Field label="Arrives by">
        {(id) => (
          <select id={id} aria-label={`${name} arrives by`} value={moves ? 'move' : 'cut'}
            onChange={(e) => onChange({ ...arrive, seconds: e.target.value === 'move' ? 1.5 : 0 })}>
            <option value="cut">A cut</option><option value="move">A move</option>
          </select>
        )}
      </Field>
      {moves && !scrolled && (
        <Field label="Move (s)">
          {(id) => <NumberInput id={id} label={`${name} move seconds`} value={arrive.seconds} min={0.1} max={60} onDone={onDone}
            onChange={(seconds) => onChange({ ...arrive, seconds }, 'arrive')} />}
        </Field>
      )}
      {moves && (
        <Field label="Pace">
          {(id) => (
            <select id={id} aria-label={`${name} pace`} value={arrive.ease} onChange={(e) => onChange({ ...arrive, ease: e.target.value as Arrival['ease'] })}>
              {PACES.map((p) => <option key={p.ease} value={p.ease}>{p.name}</option>)}
            </select>
          )}
        </Field>
      )}
    </>
  );
}

/** What leads on to the next stop. */
function NextFields({ store, state, stop: { next }, game, name, onChange }: {
  store: EditorStore; state: EditorState; stop: Stop; game: boolean; name: string; onChange: (next: Stop['next'], key?: string) => void;
}) {
  const { nodes, counters } = state.scene;
  const things = nodes.filter((n) => !n.light);
  const kinds: { event: Stop['next']['event']; name: string; make: (() => Stop['next']) | null }[] = [
    { event: 'after', name: 'After a time', make: () => ({ event: 'after', seconds: 2 }) },
    { event: 'tap', name: 'On any click', make: () => ({ event: 'tap' }) },
    { event: 'click', name: 'When something is clicked', make: things.length && !game ? () => ({ event: 'click', node: things[0]!.id }) : null },
    { event: 'key', name: 'When a key is pressed', make: () => ({ event: 'key', key: 'Space' }) },
    { event: 'scroll', name: 'As the page scrolls', make: game ? null : () => ({ event: 'scroll' }) },
    // Nothing is counted yet while a game is opening.
    { event: 'counter', name: 'When a counter gets there', make: counters.length && !game ? () => ({ event: 'counter', counter: counters[0]!.id, is: 'atLeast', value: 1 }) : null },
  ];
  return (
    <>
      <Field label="Goes on">
        {(id) => (
          <select id={id} aria-label={`${name} goes on`} value={next.event} onChange={(e) => onChange(kinds.find((k) => k.event === e.target.value)!.make!())}>
            {kinds.map((k) => <option key={k.event} value={k.event} disabled={!k.make && k.event !== next.event}>{k.name}</option>)}
          </select>
        )}
      </Field>
      {next.event === 'after' && (
        <Field label="Wait (s)">
          {(id) => <NumberInput id={id} label={`${name} waits seconds`} value={next.seconds} min={0} max={3600} step={0.5} onDone={() => store.seal()}
            onChange={(seconds) => onChange({ event: 'after', seconds }, 'next')} />}
        </Field>
      )}
      {next.event === 'click' && (
        <select aria-label={`${name} waits for a click on`} value={next.node} onChange={(e) => onChange({ event: 'click', node: e.target.value })}>
          {things.map((n) => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}
        </select>
      )}
      {next.event === 'key' && <KeyPicker code={next.key} onPick={(key) => onChange({ event: 'key', key })} />}
      {next.event === 'counter' && (
        <div className="when">
          <select aria-label={`${name} counter`} value={next.counter} onChange={(e) => onChange({ ...next, counter: e.target.value })}>
            {counters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <NumberInput label={`${name} counter value`} value={next.value} step={1} onDone={() => store.seal()} onChange={(value) => onChange({ ...next, value }, 'next')} />
        </div>
      )}
      {next.event === 'scroll' && !canScroll(state.scene) && <p className="error">{NOTHING_TO_SCROLL}</p>}
    </>
  );
}
