import { useState } from 'react';
import { setReaction, type Action, type Reaction, type SceneEvent, type SceneNode } from '@veyra/core';
import type { EditorState, EditorStore } from '../store.ts';
import { NumberInput } from './fields.tsx';
import { ArrivalFields } from './JourneyPanel.tsx';
import { canScroll, keyName, NOTHING_TO_SCROLL } from './TimelinePanel.tsx';

const NODE_EVENTS = [
  { event: 'click', name: 'Clicked or tapped' }, { event: 'hoverStart', name: 'Mouse moves over' }, { event: 'hoverEnd', name: 'Mouse leaves' },
] as const;

/** What happens when a visitor does something: to one object, or to the page when no node is given. */
export function Reactions({ store, state, node }: { store: EditorStore; state: EditorState; node?: SceneNode }) {
  const { scene } = state;
  const mine = scene.interactions
    .map((reaction, index) => ({ reaction, index }))
    .filter(({ reaction: { when } }) => (node ? 'node' in when && when.node === node.id : !('node' in when)));
  const save = (label: string, index: number, reaction: Reaction | null, key?: string) =>
    store.commit(label, setReaction(scene, index, reaction), key && `reaction.${index}.${key}`);
  const add = (when: SceneEvent) => {
    const step = firstAction(store, state, node);
    if (when.event === 'scroll' && step?.action !== 'play') store.notify('Make an animation first, so there is something for scrolling to move.');
    else if (step) save('Add reaction', scene.interactions.length, { when, do: [step] });
    else store.notify('Make an animation or add an object first, so there is something to react with.');
  };
  return (
    <>
      <h2>{node ? 'Reactions' : 'Page reactions'}</h2>
      {mine.map(({ reaction, index }) => (
        <div className="reaction" key={index}>
          <div className="when">
            {'node' in reaction.when ? (
              <select aria-label="When" value={reaction.when.event}
                onChange={(e) => save('Change reaction', index, { ...reaction, when: { event: e.target.value as 'click', node: node!.id } })}>
                {NODE_EVENTS.map((x) => <option key={x.event} value={x.event}>{x.name}</option>)}
              </select>
            ) : reaction.when.event === 'key' ? (
              <KeyPicker code={reaction.when.key} onPick={(key) => save('Change key', index, { ...reaction, when: { event: 'key', key } })} />
            ) : <strong>{reaction.when.event === 'load' ? 'Page opens' : 'Page scrolls'}</strong>}
            <button className="mini" aria-label="Remove reaction" title="Remove" onClick={() => save('Remove reaction', index, null)}>×</button>
          </div>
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
        {node ? <button onClick={() => add({ event: 'click', node: node.id })}>Add a reaction</button> : <>
          <button onClick={() => add({ event: 'load' })}>When the page opens</button>
          <button onClick={() => add({ event: 'key', key: 'Space' })}>When a key is pressed</button>
          <button onClick={() => add({ event: 'scroll' })}>When the page scrolls</button>
        </>}
      </div>
    </>
  );
}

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
  const { timelines, nodes, cameras } = state.scene;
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
