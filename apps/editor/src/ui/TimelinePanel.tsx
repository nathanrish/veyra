import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react';
import {
  CAMERA, easeAt, lastKeyTime, moveKeys, removeKeys, removeRow, rowsOf, setEase, setReaction, updateTimeline, valuesAt,
  type Key, type Property, type Row, type Scene, type SceneEvent, type Timeline, type Values,
} from '@veyra/core';
import type { EditorState, EditorStore } from '../store.ts';
import { Field, NumberInput } from './fields.tsx';

const SNAP = 0.05;
const DRAG_START_PX = 3;
const TICK_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 300];
const GROUP_NAMES: Record<string, string> = {
  position: 'Position', rotation: 'Rotation', scale: 'Scale', color: 'Colour', opacity: 'Opacity', target: 'Looks at', fov: 'Field of view',
};
const EASES: { ease: Key['ease']; name: string }[] = [
  { ease: 'inOut', name: 'Smooth' }, { ease: 'linear', name: 'Steady' }, { ease: 'in', name: 'Speed up' },
  { ease: 'out', name: 'Slow down' }, { ease: 'hold', name: 'Jump at the next key' },
];
const snap = (t: number) => Math.round(t / SNAP) * SNAP;
const clock = (t: number) => `${t.toFixed(2)} s`;

export function TimelinePanel({ store, state }: { store: EditorStore; state: EditorState }) {
  const { timeline } = store;
  return (
    <section className={timeline ? 'timeline open' : 'timeline'} aria-label="Animations">
      <div className="bar animations">
        <h2>Animations</h2>
        {state.scene.timelines.map((t) => (
          <button key={t.id} aria-pressed={t === timeline} onClick={() => store.openTimeline(t.id)}>{store.timelineName(t.id)}</button>
        ))}
        <button onClick={() => store.newTimeline()}>New animation</button>
      </div>
      {timeline ? <OpenTimeline key={timeline.id} {...{ store, state, timeline }} />
        : <p className="starters quiet">An animation records how things move, turn, resize and change colour over time.</p>}
    </section>
  );
}

type Picked = { row: string; time: number } | null;
const rowId = (row: Row) => JSON.stringify([row.target.node, row.target.part ?? null, row.group]);

function OpenTimeline({ store, state, timeline }: { store: EditorStore; state: EditorState; timeline: Timeline }) {
  useSyncExternalStore(store.clock.subscribe, store.clock.snapshot);
  const [picked, setPicked] = useState<Picked>(null);
  const { time, playing } = store.clock;
  const rows = rowsOf(timeline);
  const pickedRow = picked && rows.find((r) => rowId(r) === picked.row);
  const ease = pickedRow ? easeAt(timeline, pickedRow, picked.time) : null;
  const change = (label: string, value: Partial<Timeline>, key?: string) =>
    store.commit(label, updateTimeline(state.scene, timeline.id, value), key && `${timeline.id}.${key}`);
  const removeKey = (row: Row, at: number) => {
    store.commit('Delete key', removeKeys(state.scene, timeline.id, row, at));
    setPicked(null);
  };
  const at = (t: number) => `${(Math.min(t, timeline.duration) / timeline.duration) * 100}%`;

  return (
    <>
      <div className="bar">
        <button className="primary play" onClick={() => store.togglePlay()}>{playing ? 'Pause' : 'Play'}</button>
        <output aria-label="Playhead">{clock(time)}</output>
        <input aria-label="Animation name" className="name" value={timeline.name ?? ''} placeholder={timeline.id} maxLength={60}
          onChange={(e) => change('Rename animation', { name: e.target.value }, 'name')} onBlur={() => store.seal()} />
        <Field label="Length">
          {(id) => <NumberInput id={id} value={timeline.duration} min={Math.max(0.1, lastKeyTime(timeline))} max={600} step={0.5}
            onDone={() => store.seal()} onChange={(duration) => change('Change length', { duration }, 'duration')} />}
        </Field>
        <label className="check"><input type="checkbox" checked={timeline.loop}
          onChange={(e) => change(e.target.checked ? 'Loop' : 'Stop looping', { loop: e.target.checked })} />Loop</label>
        {pickedRow && ease && <>
          <label className="check">After this key
            <select aria-label="Easing" value={ease} onChange={(e) => store.commit('Change easing',
              setEase(state.scene, timeline.id, pickedRow, picked.time, e.target.value as Key['ease']))}>
              {EASES.map((x) => <option key={x.ease} value={x.ease}>{x.name}</option>)}
            </select>
          </label>
          <button onClick={() => removeKey(pickedRow, picked.time)}>Delete key</button>
        </>}
        <span className="spacer" />
        <button className="danger" onClick={() => store.deleteTimeline(timeline.id)}>Delete animation</button>
      </div>
      <Starters {...{ store, state, timeline }} />
      <div className="lanes">
        <div className="lane-row ruler-row">
          <span />
          <Ruler store={store} timeline={timeline} at={at} />
        </div>
        {rows.map((row) => {
          const id = rowId(row);
          const name = `${targetName(store, row)} ${GROUP_NAMES[row.group]!.toLowerCase()}`;
          return (
            <div className="lane-row" key={id}>
              <span className="lane-name">
                <button className="link" title={name} onClick={() => {
                  if (row.target.node === CAMERA) return store.select(null);
                  store.select(row.target.node);
                  store.selectPart(row.target.part ?? null);
                }}>{name}</button>
                <button className="mini" aria-label={`Add a key to ${name}`} title="Add a key here" onClick={() => {
                  store.setValues(row.target, heldValues(store, timeline, row, time), name);
                  setPicked({ row: id, time: Math.round(time * 1000) / 1000 });
                }}>+</button>
                <button className="mini" aria-label={`Remove ${name}`} title="Remove this row"
                  onClick={() => store.commit(`Remove ${name}`, removeRow(state.scene, timeline.id, row))}>×</button>
              </span>
              <div className="lane">
                {/* Keys never pass each other, so their order identifies them while one is dragged. */}
                {row.times.map((t, i) => (
                  <KeyDot key={i} time={t} left={at(t)} picked={picked?.row === id && Math.abs(picked.time - t) < 0.005}
                    duration={timeline.duration}
                    onMove={(from, to) => {
                      const moved = moveKeys(store.state.scene, timeline.id, row, from, to);
                      store.commit('Move key', moved.scene, `${timeline.id}.${id}.${i}.move`);
                      return moved.time;
                    }}
                    onPick={(final) => { store.seal(); store.clock.pause(); store.clock.seek(final); setPicked({ row: id, time: final }); }}
                    onRemove={() => removeKey(row, t)} />
                ))}
                <i className="playhead" style={{ left: at(time) }} />
              </div>
            </div>
          );
        })}
        {!rows.length && (
          <p className="quiet hint">Drag the marker above to a moment. Then select something and move, turn, resize or recolour it, and Veyra records the change there.</p>
        )}
      </div>
    </>
  );
}

function targetName(store: EditorStore, { target }: Row): string {
  if (target.node === CAMERA) return 'Camera';
  return target.part ? `${store.nameOf(target.node)}: ${target.part}` : store.nameOf(target.node);
}

/** The values a row already shows at this moment, so a new key changes nothing until it is edited. */
function heldValues(store: EditorStore, timeline: Timeline, row: Row, time: number): Values {
  const all = valuesAt(timeline, row.target, time, store.restOf(row.target));
  const animated = timeline.tracks.filter((t) => t.node === row.target.node && t.part === row.target.part).map((t) => t.property);
  return Object.fromEntries(animated.filter((p) => p.split('.')[0] === row.group)
    .map((p) => [p, all[p === 'scale' ? 'scale.x' : p as Property]])) as Values;
}

/** Says what plays the animation, since one that nothing starts is an easy mistake to make. */
function Starters({ store, state, timeline }: { store: EditorStore; state: EditorState; timeline: Timeline }) {
  const starters = state.scene.interactions.filter((it) => it.do.some((a) => a.action === 'play' && a.timeline === timeline.id));
  const start = (when: SceneEvent, label: string) => store.commit(label,
    setReaction(state.scene, state.scene.interactions.length, { when, do: [{ action: 'play', timeline: timeline.id }] }));
  const node = state.scene.nodes.find((n) => n.id === state.selection && !n.light);
  if (starters.length) {
    const stuck = starters.some((s) => s.when.event === 'scroll') && !canScroll(state.scene);
    return (
      <p className="starters quiet">
        Plays when {starters.map((s) => describe(store, s.when)).join(', or when ')}.{stuck && ` ${NOTHING_TO_SCROLL}`}
      </p>
    );
  }
  return (
    <p className="starters">
      <span>Nothing plays this yet.</span>
      <button onClick={() => start({ event: 'load' }, 'Play when the page opens')}>Play when the page opens</button>
      <button onClick={() => start({ event: 'scroll' }, 'Play when the page scrolls')}>Play when the page scrolls</button>
      {node && <button onClick={() => start({ event: 'click', node: node.id }, 'Play on click')}>Play when {store.nameOf(node.id)} is clicked</button>}
    </p>
  );
}

/** One section fits on one screen, so it takes two before there is anything to scroll. */
export const canScroll = (scene: Scene) => scene.page.sections.length > 1;
export const NOTHING_TO_SCROLL = 'The page is too short to scroll: add at least two sections under Page.';

export function describe(store: EditorStore, when: SceneEvent): string {
  switch (when.event) {
    case 'load': return 'the page opens';
    case 'scroll': return 'the page scrolls';
    case 'click': return `${store.nameOf(when.node)} is clicked`;
    case 'hoverStart': return `the mouse is over ${store.nameOf(when.node)}`;
    case 'hoverEnd': return `the mouse leaves ${store.nameOf(when.node)}`;
    case 'key': return `${keyName(when.key)} is pressed`;
    case 'touch': return `the player touches ${store.nameOf(when.node)}`;
    case 'open': return `${store.nameOf(when.node)} opens`;
    case 'break': return `${store.nameOf(when.node)} breaks`;
    case 'fall': return 'the player falls off the world';
    case 'timer': return `${when.seconds} seconds have passed`;
    case 'counter': return `${store.state.scene.counters.find((c) => c.id === when.counter)?.name} reaches ${when.value}`;
  }
}
export const keyName = (code: string) => code.replace(/^(Key|Digit)/, '').replace(/^Arrow(.+)/, '$1 arrow');

function Ruler({ store, timeline, at }: { store: EditorStore; timeline: Timeline; at: (t: number) => string }) {
  const { duration } = timeline;
  const { time } = store.clock;
  const step = TICK_STEPS.find((s) => duration / s <= 8) ?? duration;
  const ticks = Array.from({ length: Math.floor(duration / step + 1e-6) + 1 }, (_, i) => i * step);
  const seek = (t: number) => { store.seal(); store.clock.pause(); store.clock.seek(Math.min(Math.max(t, 0), duration)); };
  const scrub = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    seek(snap(((e.clientX - box.left) / box.width) * duration));
  };
  return (
    <div className="lane ruler" role="slider" tabIndex={0} aria-label="Playhead" aria-valuemin={0} aria-valuemax={duration}
      aria-valuenow={Number(time.toFixed(2))} aria-valuetext={clock(time)}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrub(e); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e); }}
      onKeyDown={(e) => {
        const to = { ArrowLeft: time - SNAP, ArrowRight: time + SNAP, Home: 0, End: duration }[e.key];
        if (to !== undefined) { e.preventDefault(); seek(to); }
      }}>
      {ticks.map((t) => <span key={t} style={{ left: at(t) }}>{Number(t.toFixed(2))}</span>)}
      <i className="playhead head" style={{ left: at(time) }} />
    </div>
  );
}

function KeyDot({ time, left, picked, duration, onMove, onPick, onRemove }: {
  time: number; left: string; picked: boolean; duration: number;
  onMove: (from: number, to: number) => number; onPick: (time: number) => void; onRemove: () => void;
}) {
  const drag = useRef<{ x: number; start: number; now: number; moved: boolean } | null>(null);
  const nudge = (e: KeyboardEvent, by: number) => { e.preventDefault(); onPick(onMove(time, time + by)); };
  return (
    <button className="key" style={{ left }} aria-pressed={picked} aria-label={`Key at ${clock(time)}`} title={clock(time)}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, start: time, now: time, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || (!d.moved && Math.abs(e.clientX - d.x) < DRAG_START_PX)) return;
        d.moved = true;
        const width = e.currentTarget.parentElement!.clientWidth;
        d.now = onMove(d.now, snap(d.start + ((e.clientX - d.x) / width) * duration));
      }}
      onPointerUp={() => { const d = drag.current; drag.current = null; if (d) onPick(d.now); }}
      onPointerCancel={() => { drag.current = null; }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') nudge(e, -SNAP);
        else if (e.key === 'ArrowRight') nudge(e, SNAP);
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onRemove(); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(time); }
      }} />
  );
}
