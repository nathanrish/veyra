import { useEffect, useRef, useState } from 'react';
import type { Step } from '@veyra/core/recipe';
import { detailOf, fieldsOf, isAbout, withField } from '../history.ts';
import type { EditorState, EditorStore } from '../store.ts';
import { ColorField, Field, NumberInput } from './fields.tsx';

/** Every step that made the scene. Choosing one shows the scene as it was then, and opens its values. */
export function HistoryPanel({ store, state }: { store: EditorStore; state: EditorState }) {
  const { steps, results, look, selection } = state;
  const [only, setOnly] = useState(false);
  const last = steps.length - 1, at = look ?? last;
  const filtered = only && selection !== null;
  const marks = results.filter((r) => r.mark).length;
  const list = useRef<HTMLOListElement>(null);
  // The step being changed stays in sight, or else the newest one, or the one being looked at.
  useEffect(() => { (list.current?.querySelector('[aria-expanded=true]') ?? list.current?.querySelector('[aria-current]'))?.parentElement!.scrollIntoView({ block: 'nearest' }); }, [at, steps.length]);
  return (
    <>
      <Versions {...{ store, state }} />
      <h2>Steps</h2>
      <div className="look">
        <label htmlFor="look-back">Look back</label>
        <input id="look-back" type="range" min={0} max={last} value={at} disabled={!last} aria-valuetext={`Step ${at + 1} of ${steps.length}, ${steps[at]!.label}`}
          onChange={(e) => { const i = Number(e.target.value); store.lookAt(i === last ? null : i); store.openStep(steps[i]!.id); }} />
        <output>{at + 1} of {steps.length}</output>
      </div>
      {selection && <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Only steps about {store.nameOf(selection)}</label>}
      {marks > 0 && <p className="error" role="status">{marks === 1 ? 'One step does' : `${marks} steps do`} not fit any more.</p>}
      <ol className="steps" aria-label="Steps" ref={list}>
        {steps.map((step, i) => (filtered && !isAbout(step, selection) ? null : (
          <li key={step.id} value={i + 1} className={[step.off && 'off', results[i]!.mark && 'marked', i > at && 'later'].filter(Boolean).join(' ')}>
            <button aria-current={i === at ? 'step' : undefined} aria-expanded={state.step === step.id} onClick={() => {
              if (state.step === step.id && i === at) return store.openStep(null);
              store.lookAt(i === last ? null : i);
              store.openStep(step.id);
            }}>
              <span>{i + 1}</span><strong>{step.label}</strong> <small>{step.off ? 'Off' : results[i]!.mark ? 'Does not fit' : detailOf(step)}</small>
            </button>
            {state.step === step.id && <StepSettings key={step.id} {...{ store, state, step, index: i }} />}
          </li>
        )))}
      </ol>
      {look !== null && <button className="primary" onClick={() => store.lookAt(null)}>Back to now</button>}
    </>
  );
}

/** The versions of the scene. One of them is open, and any other can be put beside it. */
function Versions({ store, state: { versions, version, look } }: { store: EditorStore; state: EditorState }) {
  const several = versions.length > 1;
  return (
    <div className="versions" role="group" aria-label="Versions">
      {several && <>
        <ul className="tree">
          {versions.map(({ id, name, steps }) => (
            <li key={id} className="item">
              <button aria-pressed={id === version} onClick={() => { if (id !== version) store.openVersion(id); }}>{name || 'Unnamed'}<small>{steps} {steps === 1 ? 'step' : 'steps'}</small></button>
              {id !== version && <button className="compare" aria-label={`Compare with ${name || 'Unnamed'}`} onClick={() => store.compareWith(id)}>Compare</button>}
            </li>
          ))}
        </ul>
        <Field label="Name">{(field) => <input id={field} value={versions.find((v) => v.id === version)!.name} maxLength={60} onBlur={() => store.seal()} onChange={(e) => store.renameVersion(version, e.target.value)} />}</Field>
      </>}
      <div className="row">
        <button title="Try something without losing what you have. This version stays as it is." onClick={() => store.startVersion()}>{look === null ? 'New version' : `New version from step ${look + 1}`}</button>
        {several && <button className="danger" onClick={() => store.deleteVersion(version)}>Delete version</button>}
      </div>
    </div>
  );
}

function StepSettings({ store, state: { results, steps }, step, index }: { store: EditorStore; state: EditorState; step: Step; index: number }) {
  const [folding, setFolding] = useState(false);
  const { op, id, label } = step, mark = results[index]!.mark;
  const change = (at: (string | number)[], value: unknown) => store.changeStep(id, `Change “${label}”`, { op: withField(op, at, value) }, at.join('.'));
  const done = () => store.seal();
  const fold = index > 0 && (folding
    ? <div className="folding" role="group" aria-label="Fold steps">
      <p>Steps 1 to {index + 1} become one. The scene stays the same, but you cannot change or undo them any more.</p>
      <div className="row"><button className="danger" onClick={() => store.foldSteps(id)}>Fold {index + 1} steps</button><button onClick={() => setFolding(false)}>Keep them</button></div>
    </div>
    : <button onClick={() => setFolding(true)}>Fold steps 1 to {index + 1}…</button>);
  if (op.do === 'start') return <div className="step"><p className="quiet">The scene this history begins with. Change something now to add a step right after it.</p></div>;
  return (
    <div className="step">
      {mark && <div className="mark" role="note">
        <p>{mark.text} This step is left out until it fits.</p>
        {op.do === 'shape' && index > 0 && results[index - 1]!.scene.nodes.some((n) => n.id === op.node && n.shape) && mark.why !== 'misfit' &&
          <button className="primary" onClick={() => store.mendStep(id)}>Choose another part</button>}
      </div>}
      {fieldsOf(op).map(({ at, label: name, value }) => {
        const key = at.join('.');
        if (typeof value === 'number') {
          return <Field key={key} label={name}>{(field) => <span className="number">
            <NumberInput id={field} value={value} step={0.1} onDone={done} onChange={(n) => change(at, n)} />
            <Slide value={value} label={`Drag ${name}`} onChange={(n) => change(at, n)} onDone={done} />
          </span>}</Field>;
        }
        if (typeof value === 'boolean') return <label key={key} className="check"><input type="checkbox" checked={value} onChange={(e) => { change(at, e.target.checked); done(); }} />{name}</label>;
        if (/^#[0-9a-f]{6}$/i.test(value)) return <ColorField key={key} label={name} value={value} onDone={done} onChange={(c) => change(at, c)} />;
        return <Field key={key} label={name}>{(field) => <input id={field} value={value} maxLength={120} onBlur={done} onChange={(e) => change(at, e.target.value)} />}</Field>;
      })}
      <div className="row">
        <button onClick={() => store.turnStep(id, !!step.off)}>{step.off ? 'Turn on' : 'Turn off'}</button>
        <button className="danger" onClick={() => store.deleteStep(id)}>Delete step</button>
      </div>
      <div className="row">
        <button disabled={index < 2} onClick={() => store.moveStep(id, -1)}>Earlier</button>
        <button disabled={index === steps.length - 1} onClick={() => store.moveStep(id, 1)}>Later</button>
        <button title="Shows the scene as this step found it. What you change there becomes a step before this one." onClick={() => store.lookAt(index - 1)}>Add before</button>
      </div>
      {fold}
    </div>
  );
}

/** A slider around the value it had when it was taken hold of, for trying values without typing. */
function Slide({ value, label, onChange, onDone }: { value: number; label: string; onChange: (value: number) => void; onDone: () => void }) {
  const [around, setAround] = useState(value);
  const reach = Math.max(Math.abs(around) * 2, 1);
  const release = () => { setAround(value); onDone(); };
  return <input type="range" aria-label={label} min={round(around - reach)} max={round(around + reach)} step={reach / 100} value={value}
    onChange={(e) => onChange(round(Number(e.target.value)))} onPointerUp={release} onBlur={release} />;
}
const round = (n: number) => Math.round(n * 1000) / 1000;
