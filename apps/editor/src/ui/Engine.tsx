import { useEffect, useRef, useState } from 'react';
import { readManifest } from '../engine/download.ts';
import type { EditorState, EditorStore } from '../store.ts';

const list = (names: string[]): string => names.map((n) => `“${n}”`).join(', ');

/** Says what a detailed shape costs before anything is fetched or lost. */
export function AskForEngine({ store, asking }: { store: EditorStore; asking: NonNullable<EditorState['asking']> }) {
  const dialog = useRef<HTMLDialogElement>(null), answered = useRef(false);
  useEffect(() => dialog.current?.showModal(), []);
  const answer = (yes: boolean) => { if (!answered.current) { answered.current = true; void store.answer(yes); } };
  return (
    <dialog ref={dialog} className="ask" onClose={() => answer(false)} aria-labelledby="ask-title">
      <h2 id="ask-title">{asking.megabytes ? 'Get the engine for detailed shapes' : 'This changes an animation'}</h2>
      {asking.megabytes > 0 && <p>{store.nameOf(asking.node)} needs Blender's engine. It is {asking.megabytes} MB, is fetched once and then kept in this browser. You can go on working meanwhile. While it runs, it takes about 1 GB of memory.</p>}
      {asking.animations.length > 0 && <p role="note">The colour or opacity of {store.nameOf(asking.node)} changes in {list(asking.animations)}. A detailed shape cannot do that, so those tracks are removed. Undo brings them back.</p>}
      <div className="row">
        <button className="primary" onClick={() => answer(true)}>{asking.megabytes ? 'Get it' : 'Add detail'}</button>
        <button onClick={() => dialog.current?.close()}>Not now</button>
      </div>
    </dialog>
  );
}

/** Shows that the engine is being fetched or is at work. Work that ends at once shows nothing. */
export function EngineBanner({ store, state: { engine, working } }: { store: EditorStore; state: EditorState }) {
  const busy = working !== null;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 400);
    return () => clearTimeout(timer);
  }, [busy]);
  if (engine.is === 'fetching') {
    const percent = Math.floor((engine.done / engine.total) * 100);
    return (
      <div className="banner engine">
        <p>Getting the engine: {Math.round(engine.done / 1e6)} of {Math.ceil(engine.total / 1e6)} MB</p>
        <progress aria-label="Download of the engine" value={percent} max={100} />
        <button onClick={() => store.cancelEngine()}>Cancel</button>
      </div>
    );
  }
  if (engine.is === 'starting') return <div className="banner engine" role="status"><p>Starting the engine</p></div>;
  return slow && working ? <div className="banner engine" role="status"><p>{working}</p></div> : null;
}

/** What the studio is under, and where its source is. */
export function Licence() {
  const [source, setSource] = useState('');
  useEffect(() => { readManifest().then((m) => setSource(m.source), () => {}); }, []);
  return (
    <section className="licence">
      <h3>About</h3>
      <p>The studio is free software under the <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noreferrer">GNU General Public License, version 3</a>. <a href="https://github.com/nathanrish/veyra" target="_blank" rel="noreferrer">Its source is on GitHub</a>.
        {source && <> Detailed shapes use the engine of <a href="https://www.blender.org" target="_blank" rel="noreferrer">Blender</a>. This is <a href={source} target="_blank" rel="noreferrer">the exact source of the engine it runs</a>.</>}
        {' '}What you make with the studio is yours, and the pages that it publishes are under the MIT licence.</p>
    </section>
  );
}
