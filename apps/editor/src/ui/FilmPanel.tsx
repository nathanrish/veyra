import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { secondsOf } from '@veyra/core';
import type { HostStage, Way } from '@veyra/phone';
import { encode } from 'uqr';
import { Filming, LONGEST, type FilmState } from '../filming/session.ts';
import type { EditorState, EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Field } from './fields.tsx';
import { Slider } from './Slider.tsx';

interface Props { store: EditorStore; state: EditorState; viewport: Viewport }

/** A phone becomes the camera. */
export default function FilmPanel({ store, state, viewport }: Props) {
  const [filming, setFilming] = useState<Filming | null>(null);
  useEffect(() => {
    const now = new Filming(store, viewport);
    setFilming(now);
    now.open();
    return () => now.close();
  }, [store, viewport]);
  return (
    <>
      <h2>Film with your phone</h2>
      {filming && <Film {...{ store, state, viewport, filming }} />}
      <button onClick={() => store.startFilming(false)}>Close</button>
    </>
  );
}

const TROUBLE: Partial<Record<HostStage, string>> = {
  late: 'The code has run out. It works for five minutes.',
  unreachable: 'The phone answered, but the two could not reach each other. Put both on the same Wi-Fi. A guest or company network may keep them apart.',
  refused: 'This only works in the studio on its own site, while you are signed in. Open the studio there again.',
  unavailable: 'The site did not answer. Check your connection and try again.',
};
const WAYS: Record<Way, string> = {
  walks: 'The phone knows where it is in the room. Walk around, and the camera walks too.',
  turns: 'This phone turns the camera, and its thumb stick moves it. Its browser cannot tell where it is in the room.',
  drags: 'This phone does not say how it is held. Drag its picture to turn the camera.',
};

function Film({ store, state: { scene }, viewport, filming }: Props & { filming: Filming }) {
  const film = useSyncExternalStore(filming.subscribe, filming.getState);
  const { stage, code, way, delay, placing, seconds, step, fov, along, takes } = film;
  const trouble = TROUBLE[stage], joined = stage === 'joined';
  return (
    <>
      {stage === 'opening' && <p className="quiet" role="status">Getting a code…</p>}
      {stage === 'code' && code && <Code code={code} />}
      {trouble && <><p className="error" role="alert">{trouble}</p><button className="primary" onClick={() => filming.anew()}>Show a new code</button></>}
      {stage === 'lost' && <p className="offer" role="status">The phone is gone for the moment. {film.filming ? 'What you filmed is safe, and it goes on' : 'It joins again by itself'} when the phone is back. Keep its page open.</p>}
      {joined && <p className="quiet" role="status">{way ? WAYS[way] : 'Your phone has joined. Press Start on it.'}{delay !== null && way ? ` It answers within ${delay} ms.` : ''}</p>}
      {(joined || stage === 'lost') && way && <>
        {placing ? <>
          <p className="offer">Turn the view to where the next shot begins.</p>
          <button className="primary" onClick={() => filming.place(false)}>Start from here</button>
        </> : film.filming ? <button className="primary" onClick={() => filming.stop()}>Stop filming</button> : <>
          <button className="primary record" disabled={!joined} onClick={() => filming.film()}>Film</button>
          <p className="quiet">The round button on the phone does the same.</p>
        </>}
        <Field label="One step is">
          {(id) => (
            <select id={id} value={step} onChange={(e) => filming.setStep(Number(e.target.value))}>
              {[[0.25, 'A quarter of a step'], [0.5, 'Half a step'], [1, 'One step'], [2, 'Two steps'], [5, 'Five steps'], [10, 'Ten steps']].map(([v, text]) => <option key={v} value={v}>{text}</option>)}
            </select>
          )}
        </Field>
        <Slider label="Zoom" value={fov} min={12} max={90} step={1} text={`${Math.round(fov)}°`} disabled={film.filming} onChange={(v) => filming.setZoom(v)} />
        {scene.timelines.length > 0 && <Field label="Goes along">
          {(id) => (
            <select id={id} value={along} disabled={film.filming} onChange={(e) => filming.setAlong(e.target.value)}>
              <option value="">Nothing</option>
              {scene.timelines.map((t) => <option key={t.id} value={t.id}>{store.timelineName(t.id)}</option>)}
            </select>
          )}
        </Field>}
        {!placing && !film.filming && <button onClick={() => filming.place(true)}>Start somewhere else</button>}
      </>}
      {takes.length > 0 && !film.filming && <Takes {...{ film, filming }} />}
      {film.filming && createPortal(<div className="banner filming"><p className="recording">Filming, {seconds} s of at most {LONGEST}</p></div>, viewport.around)}
    </>
  );
}

function Code({ code }: { code: string }) {
  const address = `${location.origin}/phone/#${code}`;
  const { data, size } = encode(address, { border: 2 });
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : []))).join('');
  const [copied, setCopied] = useState(false);
  return (
    <>
      <p>Point your phone's camera at this. A page opens there, with nothing to install.</p>
      <svg className="code" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="A code that opens the camera page on a phone" shapeRendering="crispEdges"><path fill="#fff" d={`M0 0h${size}v${size}H0z`} /><path d={path} /></svg>
      <button onClick={() => navigator.clipboard.writeText(address).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy the address'}</button>
      <p className="quiet">The code works once, for five minutes. Your phone gets the picture of this view and sends back how it moves. It cannot open or change the project. Put both on the same Wi-Fi.</p>
    </>
  );
}

function Takes({ film, filming }: { film: FilmState; filming: Filming }) {
  const { takes, at, from, to, playing, steady } = film, end = secondsOf(takes[at]!);
  const LEAST = 0.3, seconds = (v: number) => `${v.toFixed(1)} s`;
  return (
    <fieldset className="section takes">
      <legend>What you filmed</legend>
      {takes.length > 1 && <Field label="Take">
        {(id) => <select id={id} value={at} onChange={(e) => filming.choose(Number(e.target.value))}>{takes.map((t, i) => <option key={i} value={i}>{i + 1}, {seconds(secondsOf(t))}</option>)}</select>}
      </Field>}
      <button onClick={() => (playing ? filming.halt() : filming.play())}>{playing ? 'Stop watching' : 'Watch it'}</button>
      <Slider label="Steady" value={steady} min={0} max={1} step={0.05} text={`${Math.round(steady * 100)}%`} onChange={(v) => filming.setSteady(v)} />
      <Slider label="Starts at" value={from} min={0} max={end} step={0.05} text={seconds(from)} onChange={(v) => { const x = Math.min(v, to - LEAST); filming.trim(Math.max(0, x), to, x); }} />
      <Slider label="Ends at" value={to} min={0} max={end} step={0.05} text={seconds(to)} onChange={(v) => { const x = Math.max(v, from + LEAST); filming.trim(from, Math.min(end, x), x); }} />
      <button className="primary" onClick={() => filming.keep()}>Keep it in the journey</button>
      <button className="danger" onClick={() => filming.drop()}>Throw it away</button>
    </fieldset>
  );
}
