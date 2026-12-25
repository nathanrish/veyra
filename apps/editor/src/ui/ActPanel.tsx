import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { SceneNode } from '@veyra/core';
import { Acting, LONGEST, type ActState, type Again } from '../acting/session.ts';
import { ROLE_NAMES, type Role } from '../acting/skeleton.ts';
import type { EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Field } from './fields.tsx';

interface Props { store: EditorStore; viewport: Viewport; node: SceneNode }

/** In front of the webcam: a character does what the author does. */
export default function ActPanel({ store, viewport, node }: Props) {
  const [acting, setActing] = useState<Acting | null>(null);
  useEffect(() => {
    const now = new Acting(store, viewport, node.id);
    setActing(now);
    if (now.getState().stage === 'opening') void now.open();
    return () => now.close();
  }, [store, viewport, node.id]);
  return (
    <>
      <h2>Act for {store.nameOf(node.id)}</h2>
      {acting && <Act {...{ store, viewport, node, acting }} />}
      <button onClick={() => store.startActing(null)}>Close</button>
    </>
  );
}

function Act({ store, viewport, node, acting }: Props & { acting: Acting }) {
  const state = useSyncExternalStore(acting.subscribe, acting.getState);
  const { stage, seconds, advice, rate, why } = state;
  const name = store.nameOf(node.id), filming = stage === 'ready' || stage === 'placing' || stage === 'counting' || stage === 'recording';
  if (stage === 'nobody') return <p className="offer">Nothing in {name} can act. A character needs a head, two arms and two legs that move on their own, and this model is made of parts without joints.</p>;
  if (stage === 'joints') return <Joints {...{ acting, viewport, state, node, name }} />;
  return (
    <>
      {stage === 'opening' && <p className="quiet">Veyra asks for your webcam to see how you move. The picture stays on this computer: nothing of it is sent or saved.</p>}
      {stage === 'refused' && <><p className="error" role="alert">{why}</p><button className="primary" onClick={() => void acting.open()}>Try again</button></>}
      {(filming || stage === 'opening') && <Picture acting={acting} />}
      {filming && <>
        <p className={advice && stage !== 'recording' ? 'offer' : 'quiet'} role="status">{advice || 'All of you is in the picture.'}</p>
        <p className="quiet rate">{rate ? `Follows you ${rate} times a second. ` : ''}{rate && rate < 12 ? 'This computer is slow at that, so a recording is worked out afterwards.' : 'The picture stays on this computer.'}</p>
      </>}
      {stage === 'ready' && <>
        <Field label="Length">
          {(id) => (
            <select id={id} value={seconds} onChange={(e) => acting.setSeconds(Number(e.target.value))}>
              {[5, 10, 20, 30, LONGEST].map((s) => <option key={s} value={s}>{s} seconds</option>)}
            </select>
          )}
        </Field>
        <button className="primary record" onClick={() => acting.record()}>Record</button>
        <p className="quiet">You have time to walk back. The count starts once all of you is in the picture. Stand up straight for it.</p>
      </>}
      {(stage === 'placing' || stage === 'counting') && <button onClick={() => acting.stop()}>Not yet</button>}
      {stage === 'recording' && <button className="primary" onClick={() => acting.stop()}>Stop</button>}
      {stage === 'working' && <p role="status">Working out how you moved{state.count ? `: ${Math.round(state.count)}%` : '…'}</p>}
      {stage === 'review' && <Review {...{ acting, state, name }} />}
      {createPortal(<Large state={state} />, viewport.around)}
    </>
  );
}

/** What someone reads from the other end of the room. */
function Large({ state: { stage, count, advice, seconds, again } }: { state: ActState }) {
  const left = Math.max(0, Math.ceil((again ? again.to - again.from : seconds) - count));
  const text = stage === 'counting' ? String(count) : stage === 'recording' ? String(left) : stage === 'placing' ? advice || 'Good. Stay there.' : '';
  return text ? <p className="act-large" data-stage={stage} aria-live="assertive">{text}</p> : null;
}

const BONES = [[11, 12], [23, 24], [11, 23], [12, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]] as const;

/** The webcam's picture with the points that were found in it. */
function Picture({ acting }: { acting: Acting }) {
  const place = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { place.current!.prepend(acting.video); return () => acting.video.remove(); }, [acting]);
  useEffect(() => acting.subscribe(() => {
    const to = canvas.current?.getContext('2d'), { video, seen } = acting;
    if (!to || !video.videoWidth) return;
    const { width, height } = Object.assign(to.canvas, { width: 480, height: Math.round((480 * video.videoHeight) / video.videoWidth) });
    if (!seen) return;
    const at = (i: number) => [seen.image[i * 3]! * width, seen.image[i * 3 + 1]! * height] as const, sure = (i: number) => seen.image[i * 3 + 2]! > 0.4;
    to.strokeStyle = to.fillStyle = '#ffd45e';
    to.lineWidth = 4;
    for (const [a, b] of BONES) if (sure(a) && sure(b)) { to.beginPath(); to.moveTo(...at(a)); to.lineTo(...at(b)); to.stroke(); }
    for (const i of new Set(BONES.flat())) if (sure(i)) { to.beginPath(); to.arc(...at(i), 6, 0, 7); to.fill(); }
  }), [acting]);
  return <div ref={place} className="webcam" role="img" aria-label="You, as the webcam sees you, with the points that Veyra follows"><canvas ref={canvas} /></div>;
}

function Slider({ label, value, min, max, step = 0.05, unit = ' s', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  const text = unit === '%' ? `${Math.round(value * 100)}%` : `${value.toFixed(1)}${unit}`;
  // A label belongs to the first of these inside it.
  return <label className="look act-slider">{label}<input type="range" aria-valuetext={text} {...{ min, max, step, value }} onChange={(e) => onChange(Number(e.target.value))} /><output>{text}</output></label>;
}

function Review({ acting, state, name }: { acting: Acting; state: ActState; name: string }) {
  const edits = state.edits!, end = state.take!.poses.at(-1)!.t;
  const [again, setAgain] = useState<Again | null>(null);
  const LEAST = 0.3;
  return (
    <>
      <p className="quiet">This is how {name} does it. Change it until it is right, then keep it.</p>
      <Slider label="Starts at" value={edits.from} min={0} max={end} onChange={(v) => { acting.edit({ from: Math.min(v, edits.to - LEAST) }); acting.look(Math.min(v, edits.to - LEAST)); }} />
      <Slider label="Ends at" value={edits.to} min={0} max={end} onChange={(v) => { acting.edit({ to: Math.max(v, edits.from + LEAST) }); acting.look(Math.max(v, edits.from + LEAST)); }} />
      {!state.playing && <button onClick={() => acting.playOn()}>Play it</button>}
      <Field label="Speed">
        {(id) => (
          <select id={id} value={edits.speed} onChange={(e) => acting.edit({ speed: Number(e.target.value) })}>
            {[[0.5, 'Half as fast'], [0.75, 'A little slower'], [1, 'As you did it'], [1.25, 'A little faster'], [1.5, 'Faster'], [2, 'Twice as fast']].map(([v, text]) => <option key={v} value={v}>{text}</option>)}
          </select>
        )}
      </Field>
      <Slider label="Smooth" value={edits.smooth} min={0} max={1} unit="%" onChange={(smooth) => acting.edit({ smooth })} />
      <label className="check"><input type="checkbox" checked={edits.loop} onChange={(e) => acting.edit({ loop: e.target.checked })} />Goes on for ever, without a jump</label>
      <label className="check"><input type="checkbox" checked={edits.only === 'arms'} onChange={(e) => acting.edit({ only: e.target.checked ? 'arms' : 'all' })} />Only the arms</label>
      <label className="check"><input type="checkbox" checked={!edits.walks} disabled={edits.only === 'arms'} onChange={(e) => acting.edit({ walks: !e.target.checked })} />Stays in one place</label>
      <button className="primary" onClick={() => acting.keep()}>Keep it</button>
      <button onClick={() => acting.record()}>Do it all again</button>
      {!again ? <button onClick={() => setAgain({ from: edits.from, to: Math.min(edits.to, edits.from + 2), arms: false })}>Act one part again</button> : <div className="offer again">
        <Slider label="From" value={again.from} min={0} max={end} onChange={(from) => { const to = Math.max(again.to, from + 0.5); if (to <= end) { setAgain({ ...again, from, to }); acting.look(from); } }} />
        <Slider label="To" value={again.to} min={0} max={end} onChange={(to) => { const from = Math.min(again.from, to - 0.5); if (from >= 0) { setAgain({ ...again, from, to }); acting.look(to); } }} />
        <label className="check"><input type="checkbox" checked={again.arms} onChange={(e) => setAgain({ ...again, arms: e.target.checked })} />Change the arms alone</label>
        <button onClick={() => acting.record(again)}>Record this part</button>
        <button onClick={() => setAgain(null)}>Leave it as it is</button>
      </div>}
    </>
  );
}

/** A skeleton with names that say nothing: the author presses the joints that are missing. */
function Joints({ acting, viewport, state, node, name }: { acting: Acting; viewport: Viewport; state: ActState; node: SceneNode; name: string }) {
  const { missing } = state.found, asked = missing[0] as Role;
  const [dots, setDots] = useState<{ name: string; x: number; y: number }[]>([]);
  useEffect(() => {
    let frame = 0;
    const names: string[] = [];
    const model = viewport.atRest(node.id), boned: string[] = [];
    model.traverse((o) => { if (o === model || !o.name) return; names.push(o.name); if ((o as unknown as { isBone?: boolean }).isBone) boned.push(o.name); });
    const follow = () => {
      setDots(viewport.partsOnScreen(node.id, boned.length ? boned : names));
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [viewport, node.id]);
  return (
    <>
      <p>{name} has joints, but their names do not say which is which. {missing.length === 1 ? 'One is' : `${missing.length} are`} missing: {missing.map((r) => ROLE_NAMES[r].toLowerCase()).join(', ')}.</p>
      <p className="offer" role="status">Press where the {ROLE_NAMES[asked].toLowerCase()} begins. Left is the character's own left.</p>
      {createPortal(<div className="joints">{dots.map((d) => (
        <button key={d.name} style={{ left: d.x, top: d.y }} aria-label={`${ROLE_NAMES[asked]} is ${d.name}`} title={d.name} onClick={() => acting.point(asked, d.name)} />
      ))}</div>, viewport.around)}
    </>
  );
}
