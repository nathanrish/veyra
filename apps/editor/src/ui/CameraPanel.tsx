import { MOST_STOPS, secondsOf, type Shot } from '@veyra/core';
import { round, type EditorState, type EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Field, NumberInput, VectorField } from './fields.tsx';
import { Slider } from './Slider.tsx';

/** One of the scene's cameras. */
export function CameraPanel({ store, state, viewport, camera }: { store: EditorStore; state: EditorState; viewport: Viewport | null; camera: Shot }) {
  const { id, take } = camera;
  const { scene } = state;
  const done = () => store.seal();
  const change = (label: string, value: Partial<Shot>, key?: string) => store.changeCamera(id, label, value, key);
  const through = state.through === id;
  const stops = scene.journey.flatMap((s, i) => (s.camera === id ? [i + 1] : []));
  return (
    <>
      <Field label="Name">
        {(field) => <input id={field} value={camera.name ?? ''} placeholder={id} maxLength={80} onBlur={done}
          onChange={(e) => change('Rename', { name: e.target.value }, 'name')} />}
      </Field>
      <div className="row">
        <button aria-pressed={through} onClick={() => store.lookThrough(through ? null : id)}>Look through</button>
        <button disabled={through || !viewport || !!take} onClick={() => change('Move', viewport!.currentView())}>Use the current view</button>
      </div>
      <VectorField label="Position" value={camera.position.map(round) as Shot['position']} onDone={done}
        onChange={(position, axis) => change('Move', { position }, `position.${axis}`)} />
      {take && <>
        <p className="quiet">Filmed by hand, {secondsOf(take).toFixed(1)} seconds. Moving the camera moves the whole shot.</p>
        <Slider label="Steady" value={take.steady} min={0} max={1} step={0.05} text={`${Math.round(take.steady * 100)}%`} onDone={done} onChange={(steady) => change('Steady', { take: { ...take, steady } }, 'steady')} />
      </>}
      {!take && <Field label="Looks at">
        {(field) => (
          <select id={field} value={camera.lookAt ?? ''} onChange={(e) => change('Aim', { lookAt: e.target.value || undefined })}>
            <option value="">A fixed point</option>
            {scene.nodes.filter((n) => !n.light).map((n) => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}
          </select>
        )}
      </Field>}
      {take ? null : camera.lookAt ? <p className="quiet">Keeps {store.nameOf(camera.lookAt)} in the middle, wherever it goes.</p> : (
        <VectorField label="Point" value={camera.target.map(round) as Shot['target']} onDone={done}
          onChange={(target, axis) => change('Aim', { target }, `target.${axis}`)} />
      )}
      <Field label="Field of view">
        {(field) => <NumberInput id={field} value={round(camera.fov)} min={5} max={120} step={1} onDone={done} onChange={(fov) => change('Zoom', { fov }, 'fov')} />}
      </Field>
      <div className="row">
        <button disabled={scene.journey.length >= MOST_STOPS} onClick={() => store.addStop(id)}>Add to the journey</button>
        <button onClick={() => store.duplicateCamera(id)}>Duplicate</button>
        <button className="danger" onClick={() => store.removeCamera(id)}>Delete</button>
      </div>
      <p className="quiet">{stops.length ? `In the journey at stop ${stops.join(', ')}.` : 'Not in the journey yet.'}{take ? '' : ' Turn the view and press "Use the current view" to frame a new picture.'}</p>
    </>
  );
}
