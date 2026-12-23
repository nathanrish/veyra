import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import robot from '../../demo/public/assets/robot.glb?url';
import { SCENES } from './scenes.ts';
import { Table } from './table.ts';
import { MOST_ADDED, PALETTE, Toy } from './toy.ts';
import './style.css';

const pictures = import.meta.glob<string>('./pictures/*.jpg', { eager: true, import: 'default' });
const STEP = 0.25;
const store = (() => { try { return localStorage; } catch { return null; } })();

function App() {
  const [id, setId] = useState(() => SCENES.find((s) => s.id === location.hash.slice(1))?.id ?? SCENES[0]!.id);
  useEffect(() => {
    const follow = () => setId((now) => SCENES.find((s) => s.id === location.hash.slice(1))?.id ?? now);
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  }, []);
  const ready = SCENES.find((s) => s.id === id)!;
  return (
    <Toybox key={id} toy={useMemo(() => new Toy(ready, store), [ready])}>
      <ul className="gallery" aria-label="Scenes">
        {SCENES.map((s) => (
          <li key={s.id}>
            <button aria-pressed={s.id === id} onClick={() => { history.replaceState(null, '', `#${s.id}`); setId(s.id); }}>
              <img src={pictures[`./pictures/${s.id}.jpg`]} alt="" width="116" height="78" />{s.name}
            </button>
          </li>
        ))}
      </ul>
    </Toybox>
  );
}

function Toybox({ toy, children }: { toy: Toy; children: React.ReactNode }) {
  const scene = useSyncExternalStore(toy.subscribe, toy.getScene);
  const stage = useRef<HTMLElement>(null);
  const [table, setTable] = useState<Table | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState('');
  const thing = toy.node(picked);

  useEffect(() => {
    let closed = false;
    let opened: Table | undefined;
    Table.open(stage.current!, toy, robot, setPicked).then(
      (t) => { if (closed) t.dispose(); else { opened = t; setTable(t); (window as unknown as { veyraPlayground: unknown }).veyraPlayground = { toy, table: t }; } },
      (e) => { console.warn(e); if (!closed) setError('This 3D scene could not start in this browser.'); },
    );
    return () => { closed = true; opened?.dispose(); };
  }, [toy]);
  useEffect(() => { table?.select(thing ? picked : null); }, [table, picked, scene]);

  const add = (type: 'box' | 'sphere' | 'cylinder') => { toy.seal(); const id = toy.add(type); if (id) setPicked(id); };
  return (
    <div className="toybox">
      <header>
        <h1>Veyra</h1>
        <p className="quiet">{toy.ready.hint} Drag things to move them.</p>
        <button disabled={!toy.undoLabel} onClick={() => toy.undo()}>Undo</button>
        <button disabled={!toy.changed && speed === 1} onClick={() => { toy.startOver(); setSpeed(1); table?.setSpeed(1); table?.restart(); }}>Start over</button>
      </header>
      <main ref={stage} className="scene" aria-label={toy.ready.name}>
        {error && <p className="error" role="alert">{error}</p>}
      </main>
      <nav aria-label="Scenes">{children}</nav>
      <aside className="tweaks" aria-label="Change the scene">
        <section>
          <h2><label htmlFor="thing">Change a thing</label></h2>
          <select id="thing" value={thing ? picked! : ''} onChange={(e) => setPicked(e.target.value || null)}>
            <option value="">Pick here, or in the scene</option>
            {toy.things.map((n) => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}
          </select>
          {thing && <>
            {thing.shape && <Swatches label="Colour" value={thing.shape.color} onPick={(c) => toy.recolour(thing.id, c)} onDone={() => toy.seal()} />}
            {!toy.animates(thing.id, 'scale') && (
              <Slide label="Size" value={toy.sizeOf(thing.id)} min={0.3} max={3} onDone={() => toy.seal()} onChange={(v) => toy.resize(thing.id, v)} />
            )}
            {!toy.animates(thing.id, 'position') && !toy.ready.still.includes(thing.id) && <Nudge toy={toy} id={thing.id} />}
            {toy.canRemove(thing.id) && <button className="danger" onClick={() => { toy.remove(thing.id); setPicked(null); }}>Remove</button>}
          </>}
        </section>
        <section>
          <h2>Add</h2>
          <div className="row">
            <button disabled={toy.added >= MOST_ADDED} onClick={() => add('box')}>Box</button>
            <button disabled={toy.added >= MOST_ADDED} onClick={() => add('sphere')}>Ball</button>
            <button disabled={toy.added >= MOST_ADDED} onClick={() => add('cylinder')}>Cylinder</button>
          </div>
          {toy.added >= MOST_ADDED && <p className="quiet">That is all {MOST_ADDED}. Remove some to add more.</p>}
        </section>
        <section>
          <h2>Light and time</h2>
          <Slide label="Brightness" value={toy.brightness} min={0} max={2} onDone={() => toy.seal()} onChange={(v) => toy.brighten(v)} />
          <Slide label="Speed" value={speed} min={0} max={2} onChange={(v) => { setSpeed(v); table?.setSpeed(v); }} />
          <Swatches label="Sunlight" value={toy.sunColor} few onPick={(c) => toy.tint(c)} onDone={() => toy.seal()} />
          <Swatches label="Background" value={scene.background} few onPick={(c) => toy.background(c)} onDone={() => toy.seal()} />
          <button onClick={() => table?.restart()}>Play from the beginning</button>
        </section>
        <section>
          <h2>Make your own</h2>
          <p className="quiet">The studio has model import, a timeline and publishing. It opens once your account is approved.</p>
          <a className="button" href="/login/">Go to the studio</a>
          <p className="quiet">Your changes here stay in this browser.</p>
        </section>
      </aside>
    </div>
  );
}

function Swatches({ label, value, few, onPick, onDone }: { label: string; value: string; few?: boolean; onPick: (color: string) => void; onDone: () => void }) {
  return (
    <fieldset>
      <legend className={few ? 'quiet' : undefined}>{label}</legend>
      <div className="swatches">
        {!few && PALETTE.map(({ name, color }) => (
          <button key={color} aria-label={name} title={name} aria-pressed={value === color} style={{ background: color }} onClick={() => { onDone(); onPick(color); }} />
        ))}
        <input type="color" aria-label={few ? `${label} colour` : 'Another colour'} value={value} onChange={(e) => onPick(e.target.value)} onBlur={onDone} />
      </div>
    </fieldset>
  );
}

function Slide({ label, value, min, max, onChange, onDone }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void; onDone?: () => void }) {
  return (
    <label className="slide">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={0.05} value={value} onChange={(e) => onChange(e.target.valueAsNumber)} onPointerUp={onDone} onKeyUp={onDone} onBlur={onDone} />
      <output>{Math.round(value * 100)}%</output>
    </label>
  );
}

/** Does with buttons what dragging does, and height as well. */
function Nudge({ toy, id }: { toy: Toy; id: string }) {
  const by = (x: number, y: number, z: number) => () => {
    const [px, py, pz] = toy.node(id)!.position;
    toy.move(id, [px + x * STEP, py + y * STEP, pz + z * STEP]);
  };
  return (
    <div className="nudge" role="group" aria-label="Move it">
      <button onClick={by(-1, 0, 0)}>Left</button><button onClick={by(0, 0, -1)}>Back</button><button onClick={by(0, 1, 0)}>Up</button>
      <button onClick={by(1, 0, 0)}>Right</button><button onClick={by(0, 0, 1)}>Front</button><button onClick={by(0, -1, 0)}>Down</button>
    </div>
  );
}

createRoot(document.getElementById('app')!).render(<App />);
