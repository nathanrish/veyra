import type { SceneNode } from '@veyra/core';
import type { EditorState, EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { ColorField, Field, NumberInput, VectorField } from './fields.tsx';

interface Props { store: EditorStore; state: EditorState; viewport: Viewport | null }

export function Inspector({ store, state, viewport }: Props) {
  const node = state.scene.nodes.find((n) => n.id === state.selection);
  return (
    <section className="panel inspector" aria-label="Properties">
      {node ? <NodePanel key={node.id} {...{ store, state, viewport, node }} /> : <ScenePanel {...{ store, state, viewport }} />}
    </section>
  );
}

function NodePanel({ store, viewport, node }: Props & { node: SceneNode }) {
  const name = store.nameOf(node.id);
  const done = () => store.seal();
  const change = (label: string, value: Partial<SceneNode>, key: string) => store.change(node.id, `${label} ${name}`, value, key);
  const { shape, light } = node;
  return (
    <>
      <Field label="Name">
        {(id) => <input id={id} value={node.name ?? ''} placeholder={node.id} maxLength={80} onBlur={done}
          onChange={(e) => change('Rename', { name: e.target.value }, 'name')} />}
      </Field>
      <VectorField label="Position" value={node.position} onDone={done} onChange={(v, a) => change('Move', { position: v }, `position${a}`)} />
      {!light && <>
        <VectorField label="Rotation" value={node.rotation} step={5} onDone={done} onChange={(v, a) => change('Turn', { rotation: v }, `rotation${a}`)} />
        <VectorField label="Scale" value={node.scale} onDone={done} onChange={(v, a) => change('Resize', { scale: v }, `scale${a}`)} />
      </>}
      {shape && <>
        <ColorField label="Colour" value={shape.color} onDone={done} onChange={(color) => change('Colour', { shape: { ...shape, color } }, 'color')} />
        <Field label="Opacity">
          {(id) => <NumberInput id={id} value={shape.opacity} min={0} max={1} step={0.05} onDone={done}
            onChange={(opacity) => change('Fade', { shape: { ...shape, opacity } }, 'opacity')} />}
        </Field>
      </>}
      {light && <>
        <ColorField label="Colour" value={light.color} onDone={done} onChange={(color) => change('Colour', { light: { ...light, color } }, 'color')} />
        <Field label="Strength">
          {(id) => <NumberInput id={id} value={light.intensity} min={0} max={50} onDone={done}
            onChange={(intensity) => change('Adjust', { light: { ...light, intensity } }, 'intensity')} />}
        </Field>
      </>}
      {!light && (
        <Field label="Inside">
          {(id) => (
            <select id={id} value={node.parent ?? ''} onChange={(e) => {
              const parent = e.target.value || null;
              store.change(node.id, `Regroup ${name}`, { parent, ...viewport?.placementInside(node.id, parent) });
            }}>
              <option value="">Nothing</option>
              {store.parentsFor(node.id).map((n) => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}
            </select>
          )}
        </Field>
      )}
      <Field label="Visible">
        {(id) => <input id={id} type="checkbox" checked={node.visible}
          onChange={(e) => store.change(node.id, `${e.target.checked ? 'Show' : 'Hide'} ${name}`, { visible: e.target.checked })} />}
      </Field>
      <div className="row">
        <button onClick={() => viewport?.focus(node.id)}>Zoom to</button>
        <button onClick={() => store.duplicate(node.id)}>Duplicate</button>
        <button className="danger" onClick={() => store.remove(node.id)}>Delete</button>
      </div>
    </>
  );
}

function ScenePanel({ store, state, viewport }: Props) {
  const { scene } = state;
  const { camera } = scene;
  const done = () => store.seal();
  const setCamera = (change: Partial<typeof camera>, key?: string) =>
    store.commit('Move camera', { ...scene, camera: { ...camera, ...change } }, key && `camera.${key}`);
  return (
    <>
      <h2>Scene</h2>
      <ColorField label="Background" value={scene.background} onDone={done}
        onChange={(background) => store.commit('Change background', { ...scene, background }, 'background')} />
      <h2>Visitor's camera</h2>
      <VectorField label="Position" value={camera.position} onDone={done} onChange={(position, a) => setCamera({ position }, `position${a}`)} />
      <VectorField label="Looks at" value={camera.target} onDone={done} onChange={(target, a) => setCamera({ target }, `target${a}`)} />
      <Field label="Field of view">
        {(id) => <NumberInput id={id} value={camera.fov} min={5} max={120} step={1} onDone={done} onChange={(fov) => setCamera({ fov }, 'fov')} />}
      </Field>
      <button onClick={() => { if (viewport) setCamera(viewport.currentCamera()); }}>Use the current view</button>
      <p className="quiet">Select an object to change it.</p>
    </>
  );
}
