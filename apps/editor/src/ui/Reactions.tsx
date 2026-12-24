import { useState } from 'react';
import { happensTo, isGame, setReaction, type Action, type Counter, type Reaction, type Scene, type SceneEvent, type SceneNode } from '@veyra/core';
import type { EditorState, EditorStore } from '../store.ts';
import { Field, NumberInput } from './fields.tsx';
import { ArrivalFields } from './JourneyPanel.tsx';
import { canScroll, keyName, NOTHING_TO_SCROLL } from './TimelinePanel.tsx';

const NODE_EVENTS = [
  { event: 'click', name: 'Clicked or tapped' }, { event: 'touch', name: 'The player touches it' }, { event: 'open', name: 'It opens' }, { event: 'break', name: 'It breaks' }, { event: 'hoverStart', name: 'Mouse moves over' }, { event: 'hoverEnd', name: 'Mouse leaves' },
] as const;

/** What happens when a visitor does something: to one object, or to the page when no node is given. */
export function Reactions({ store, state, node }: { store: EditorStore; state: EditorState; node?: SceneNode }) {
  const { scene } = state;
  const mine = scene.interactions
    .map((reaction, index) => ({ reaction, index }))
    .filter(({ reaction: { when } }) => (node ? 'node' in when && when.node === node.id : !('node' in when)));
  const save = (label: string, index: number, reaction: Reaction | null, key?: string) =>
    store.commit(label, setReaction(scene, index, reaction), key && `reaction.${index}.${key}`);
  const { player, counters } = scene;
  const add = (when: SceneEvent, steps?: Action[]) => {
    if (steps) return save('Add reaction', scene.interactions.length, { when, do: steps });
    const step = firstAction(store, state, node);
    if (when.event === 'scroll' && step?.action !== 'play') store.notify('Make an animation first, so there is something for scrolling to move.');
    else if (step) save('Add reaction', scene.interactions.length, { when, do: [step] });
    else store.notify('Make an animation or add an object first, so there is something to react with.');
  };
  return (
    <>
      <h2>{node ? 'Reactions' : 'What happens when'}</h2>
      {mine.map(({ reaction, index }) => (
        <div className="reaction" key={index}>
          <div className="when">
            {'node' in reaction.when ? (
              <select aria-label="When" value={reaction.when.event}
                onChange={(e) => save('Change reaction', index, { ...reaction, when: { event: e.target.value as 'click', node: node!.id } })}>
                {NODE_EVENTS.map((x) => <option key={x.event} value={x.event} disabled={(x.event === 'touch' && !player) || ((x.event === 'open' || x.event === 'break') && !happensTo(node!.kind, x.event))}>{x.name}</option>)}
              </select>
            ) : reaction.when.event === 'key' ? (
              <KeyPicker code={reaction.when.key} onPick={(key) => save('Change key', index, { ...reaction, when: { event: 'key', key } })} />
            ) : <strong>{PAGE_EVENTS[reaction.when.event]}</strong>}
            <button className="mini" aria-label="Remove reaction" title="Remove" onClick={() => save('Remove reaction', index, null)}>×</button>
          </div>
          <GameEvent {...{ store, counters }} when={reaction.when} onChange={(when, key) => save('Change reaction', index, { ...reaction, when }, key && `when.${key}`)} />
          {reaction.do.map((action, i) => (
            <ActionEditor key={i} {...{ store, state, action }}
              event={reaction.when.event}
              onChange={(next, key) => save('Change reaction', index, { ...reaction, do: reaction.do.map((a, j) => (j === i ? next : a)) }, key && `${i}.${key}`)}
              onRemove={reaction.do.length > 1 ? () => save('Remove step', index, { ...reaction, do: reaction.do.filter((_, j) => j !== i) }) : undefined} />
          ))}
          {reaction.when.event === 'scroll' && !canScroll(scene) && <p className="error">{NOTHING_TO_SCROLL}</p>}
          <button onClick={() => {
            const step = firstAction(store, state, node);
            if (step) save('Add step', index, { ...reaction, do: [...reaction.do, step] });
          }}>Add a step</button>
        </div>
      ))}
      <div className="row">
        {node ? <>
          <button onClick={() => add({ event: 'click', node: node.id })}>When it is clicked</button>
          {(['open', 'break'] as const).map((event) => happensTo(node.kind, event) && (
            <button key={event} onClick={() => add({ event, node: node.id }, counters[0] && [{ action: 'count', counter: counters[0].id, by: 1 }])}>When it {event}s</button>
          ))}
          {player && player.node !== node.id && <button className="on-touch" onClick={() => add({ event: 'touch', node: node.id }, [
            { action: 'hide', node: node.id }, counters[0] ? { action: 'count', counter: counters[0].id, by: 1 } : { action: 'end', result: 'win', message: 'You did it!' },
          ])}>When the player touches it</button>}
        </> : <>
          <button onClick={() => add({ event: 'load' })}>When the page opens</button>
          <button onClick={() => add({ event: 'key', key: 'Space' })}>When a key is pressed</button>
          <button onClick={() => add({ event: 'scroll' })}>When the page scrolls</button>
          {counters[0] && <button onClick={() => add({ event: 'counter', counter: counters[0]!.id, is: 'atLeast', value: toBeWon(scene, counters[0]!.id) }, [{ action: 'end', result: 'win', message: '' }])}>When a counter reaches a number</button>}
          {(isGame(scene) || counters[0]) && <button onClick={() => add({ event: 'timer', seconds: 60 }, [{ action: 'end', result: 'lose', message: 'Time ran out.' }])}>When time has passed</button>}
          {player && <button onClick={() => add({ event: 'fall' }, [{ action: 'end', result: 'lose', message: 'You fell off.' }])}>When the player falls off</button>}
        </>}
      </div>
    </>
  );
}

/** How far a counter gets when everything that adds to it has happened once, such as every coin being found. */
const toBeWon = (scene: Scene, counter: string) => scene.counters.find((c) => c.id === counter)!.start + (scene.interactions
  .flatMap((it) => it.do).reduce((sum, a) => sum + (a.action === 'count' && a.counter === counter ? Math.max(a.by, 0) : 0), 0) || 1);

const PAGE_EVENTS: Record<string, string> = {
  load: 'Page opens', scroll: 'Page scrolls', fall: 'The player falls off', timer: 'Time has passed', counter: 'A counter reaches a number',
};

/** The numbers of what a game can wait for. */
function GameEvent({ store, counters, when, onChange }: { store: EditorStore; counters: Counter[]; when: SceneEvent; onChange: (when: SceneEvent, key?: string) => void }) {
  const done = () => store.seal();
  if (when.event === 'timer') return <Field label="Seconds">{(id) => <NumberInput id={id} value={when.seconds} min={0.1} max={3600} step={5} onDone={done} onChange={(seconds) => onChange({ ...when, seconds }, 'seconds')} />}</Field>;
  if (when.event !== 'counter') return null;
  return (
    <>
      <CounterSelect label="Counter that reaches it" {...{ counters }} value={when.counter} onChange={(counter) => onChange({ ...when, counter })} />
      <div className="when">
        <select aria-label="Direction" value={when.is} onChange={(e) => onChange({ ...when, is: e.target.value as 'atLeast' })}>
          <option value="atLeast">goes up to</option><option value="atMost">goes down to</option>
        </select>
        <NumberInput label="Number to reach" value={when.value} step={1} onDone={done} onChange={(value) => onChange({ ...when, value }, 'value')} />
      </div>
    </>
  );
}

const CounterSelect = ({ label, counters, value, onChange }: { label: string; counters: Counter[]; value: string; onChange: (id: string) => void }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
    {counters.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}
  </select>
);

function firstAction(store: EditorStore, { scene }: EditorState, node?: SceneNode): Action | null {
  const timeline = scene.timelines.at(-1);
  if (timeline) return { action: 'play', timeline: timeline.id };
  const target = node ?? scene.nodes.find((n) => !n.light);
  if (!target) return null;
  const [clip] = store.clipsOf(target);
  return clip ? { action: 'playClip', node: target.id, clip, loop: false } : { action: 'hide', node: target.id };
}

function ActionEditor({ store, state, action, event, onChange, onRemove }: {
  store: EditorStore; state: EditorState; action: Action; event: SceneEvent['event']; onChange: (a: Action, key?: string) => void; onRemove?: () => void;
}) {
  const { timelines, nodes, cameras, counters } = state.scene;
  const things = nodes.filter((n) => !n.light);
  const withClips = things.filter((n) => store.clipsOf(n).length);
  const node = ('node' in action ? action.node : undefined) ?? things[0]?.id;
  const kinds: { value: Action['action']; name: string; make: (() => Action) | null }[] = [
    { value: 'play', name: 'Play animation', make: timelines.length ? () => ({ action: 'play', timeline: timelineOf(action) ?? timelines[0]!.id }) : null },
    { value: 'pause', name: 'Pause animation', make: timelines.length ? () => ({ action: 'pause', timeline: timelineOf(action) ?? timelines[0]!.id }) : null },
    { value: 'playClip', name: "Play a model's own clip", make: withClips.length ? () => {
      const owner = withClips.find((n) => n.id === node) ?? withClips[0]!;
      return { action: 'playClip', node: owner.id, clip: store.clipsOf(owner)[0]!, loop: false };
    } : null },
    { value: 'show', name: 'Show', make: node ? () => ({ action: 'show', node }) : null },
    { value: 'hide', name: 'Hide', make: node ? () => ({ action: 'hide', node }) : null },
    { value: 'view', name: 'Show a camera', make: cameras.length ? () => ({ action: 'view', camera: cameras[0]!.id, arrive: { seconds: 1, ease: 'inOut' } }) : null },
    { value: 'count', name: 'Change a counter', make: counters.length ? () => ({ action: 'count', counter: counters[0]!.id, by: 1 }) : null },
    // A game that ends as it opens could never be played.
    { value: 'end', name: 'End the game', make: event === 'load' ? null : () => ({ action: 'end', result: 'win', message: '' }) },
    // Browsers and visitors both object to a page that opens links by itself.
    { value: 'openLink', name: 'Open a link', make: event === 'load' ? null : () => ({ action: 'openLink', url: 'https://example.com/' }) },
  ];
  // Scrolling sets how far an animation has got, which only makes sense for playing one.
  const allowed = (k: (typeof kinds)[number]) => k.make && (event !== 'scroll' || k.value === 'play');
  return (
    <div className="action">
      <div className="when">
        <select aria-label="Do" value={action.action} onChange={(e) => onChange(kinds.find((k) => k.value === e.target.value)!.make!())}>
          {kinds.map((k) => <option key={k.value} value={k.value} disabled={!allowed(k) && k.value !== action.action}>{k.name}</option>)}
        </select>
        {onRemove && <button className="mini" aria-label="Remove step" title="Remove step" onClick={onRemove}>×</button>}
      </div>
      {'timeline' in action && (
        <select aria-label="Animation" value={action.timeline} onChange={(e) => onChange({ ...action, timeline: e.target.value })}>
          {timelines.map((t) => <option key={t.id} value={t.id}>{store.timelineName(t.id)}</option>)}
        </select>
      )}
      {(action.action === 'show' || action.action === 'hide') && (
        <select aria-label="Object" value={action.node} onChange={(e) => onChange({ ...action, node: e.target.value })}>
          {things.map((n) => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}
        </select>
      )}
      {action.action === 'view' && <>
        <select aria-label="Camera" value={action.camera ?? ''} onChange={(e) => {
          const { back, ...rest } = action;
          onChange({ ...rest, camera: e.target.value || null, ...(e.target.value && back ? { back } : {}) });
        }}>
          {cameras.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}
          <option value="">The usual view again</option>
        </select>
        <ArrivalFields name="Camera" arrive={action.arrive} onDone={() => store.seal()} onChange={(arrive, key) => onChange({ ...action, arrive }, key)} />
        {action.camera !== null && (
          <label className="check"><input type="checkbox" checked={action.back !== undefined} onChange={(e) => {
            const { back: _, ...rest } = action;
            onChange(e.target.checked ? { ...rest, back: 2 } : rest);
          }} />Go back after a while</label>
        )}
        {action.back !== undefined && <NumberInput label="Seconds before going back" value={action.back} min={0.1} max={600} step={0.5} onDone={() => store.seal()}
          onChange={(back) => onChange({ ...action, back }, 'back')} />}
      </>}
      {action.action === 'playClip' && <>
        <select aria-label="Clip" value={JSON.stringify([action.node, action.clip])} onChange={(e) => {
          const [owner, clip] = JSON.parse(e.target.value) as [string, string];
          onChange({ ...action, node: owner, clip });
        }}>
          {withClips.flatMap((n) => store.clipsOf(n).map((clip) => (
            <option key={`${n.id} ${clip}`} value={JSON.stringify([n.id, clip])}>{n.name || n.id}: {clip}</option>
          )))}
        </select>
        <label className="check"><input type="checkbox" checked={action.loop} onChange={(e) => onChange({ ...action, loop: e.target.checked })} />Loop</label>
      </>}
      {action.action === 'count' && (
        <div className="when">
          <CounterSelect label="Counter to change" {...{ counters }} value={action.counter} onChange={(counter) => onChange({ ...action, counter })} />
          <NumberInput label="Change by" value={action.by} step={1} onDone={() => store.seal()} onChange={(by) => onChange({ ...action, by }, 'by')} />
        </div>
      )}
      {action.action === 'end' && <>
        <select aria-label="Result" value={action.result} onChange={(e) => onChange({ ...action, result: e.target.value as 'win' })}>
          <option value="win">The player wins</option><option value="lose">The player loses</option>
        </select>
        <input aria-label="Message at the end" placeholder="Message at the end" maxLength={200} value={action.message} onBlur={() => store.seal()}
          onChange={(e) => onChange({ ...action, message: e.target.value }, 'message')} />
      </>}
      {action.action === 'openLink' && <LinkInput url={action.url} onChange={(url) => onChange({ ...action, url })} />}
    </div>
  );
}

const timelineOf = (a: Action) => ('timeline' in a ? a.timeline : undefined);

/** Saves only complete https addresses, the one kind a scene may open. */
function LinkInput({ url, onChange }: { url: string; onChange: (url: string) => void }) {
  const [draft, setDraft] = useState(url);
  const [bad, setBad] = useState(false);
  const save = () => {
    const text = draft.trim();
    const full = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
    const ok = text !== '' && URL.canParse(full) && new URL(full).protocol === 'https:';
    setBad(!ok);
    if (ok) { setDraft(full); if (full !== url) onChange(full); }
  };
  return (
    <>
      <input type="url" aria-label="Link address" aria-invalid={bad} value={draft} onChange={(e) => setDraft(e.target.value)}
        onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      {bad && <p className="error" role="alert">Use an address that starts with https://</p>}
    </>
  );
}

export function KeyPicker({ code, onPick }: { code: string; onPick: (code: string) => void }) {
  const [listening, setListening] = useState(false);
  return (
    <button className="key-picker" onClick={() => setListening(true)} onBlur={() => setListening(false)}
      onKeyDown={(e) => {
        if (!listening || e.key === 'Tab') return;
        e.preventDefault(); e.stopPropagation();
        setListening(false);
        if (e.key !== 'Escape' && e.code) onPick(e.code);
      }}
      onKeyUp={(e) => e.preventDefault()}>
      {listening ? 'Press a key' : `${keyName(code)} is pressed`}
    </button>
  );
}
