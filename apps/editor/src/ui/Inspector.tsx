import { lazy, Suspense, useSyncExternalStore } from 'react';
import { CAMERA, canPlay, flatten, thingOf, type Movement, type Property, type SceneNode, type Target, type Values } from '@veyra/core';
import { round, type EditorState, type EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { CameraPanel } from './CameraPanel.tsx';
import { ColorField, ExactNumbers, Field, NumberInput, VectorField } from './fields.tsx';
import { CountersPanel, KindPanel, RolePanel } from './GamePanel.tsx';
import { JourneyPanel } from './JourneyPanel.tsx';
import { DetailMaterial, MaterialPanel } from './MaterialPanel.tsx';
import { PagePanel } from './PagePanel.tsx';
import { ShapePanel } from './ShapePanel.tsx';
import { Reactions } from './Reactions.tsx';

/** Fetched when someone acts or films, since few visits need them. */
const ActPanel = lazy(() => import('./ActPanel.tsx'));
const FilmPanel = lazy(() => import('./FilmPanel.tsx'));
const StylePanel = lazy(() => import('./StylePanel.tsx'));

interface Props { store: EditorStore; state: EditorState; viewport: Viewport | null }

export function Inspector({ store, state, viewport, onPlay }: Props & { onPlay: (stop: number) => void }) {
  // While animating, the fields show the values at the playhead.
  useSyncExternalStore(store.clock.subscribe, store.clock.snapshot);
  const { scene, selection, panel } = state;
  const node = scene.nodes.find((n) => n.id === selection);
  const camera = panel && panel !== 'journey' ? scene.cameras.find((c) => c.id === panel.camera) : undefined;
  return (
    <section className="panel inspector" aria-label="Properties">
      {state.filming && viewport ? <Suspense><FilmPanel {...{ store, state, viewport }} /></Suspense>
        : state.styling ? <Suspense><StylePanel {...{ store, state }} styling={state.styling} /></Suspense>
        : store.shaped ? <ShapePanel key={store.shaped.id} {...{ store, node: store.shaped, shaping: state.shaping! }} />
        : node && viewport && state.acting === node.id ? <Suspense><ActPanel key={node.id} {...{ store, viewport, node }} /></Suspense>
        : node ? <NodePanel key={node.id} {...{ store, state, viewport, node }} />
        : camera ? <CameraPanel key={camera.id} {...{ store, state, viewport, camera }} />
          : panel === 'journey' ? <JourneyPanel {...{ store, state, viewport, onPlay }} />
            : <ScenePanel {...{ store, state, viewport }} />}
    </section>
  );
}

/** The X, Y and Z of one property, shown and changed at the playhead while animating. */
function Vector({ store, target, group, label, verb, name, step }: {
  store: EditorStore; target: Target; group: 'position' | 'rotation' | 'scale' | 'target'; label: string; verb: string; name: string; step?: number;
}) {
  const values = store.valuesOf(target);
  const at = (axis: string) => round(values[`${group}.${axis}` as Property] as number);
  return (
    <VectorField label={label} step={step} value={[at('x'), at('y'), at('z')]} onDone={() => store.seal()} onChange={(v, axis) => {
      const property = `${group}.${axis.toLowerCase()}` as Property;
      store.setValues(target, { [property]: v['XYZ'.indexOf(axis)] }, `${verb} ${name}`, property);
    }} />
  );
}

function NodePanel({ store, state, viewport, node }: Props & { node: SceneNode }) {
  const { mode } = state;
  const animating = state.timelineId !== null;
  const name = store.nameOf(node.id);
  const done = () => store.seal();
  const change = (label: string, value: Partial<SceneNode>, key: string) => store.change(node.id, `${label} ${name}`, value, key);
  const { shape, light } = node;
  const thing = node.kind ? null : thingOf(state.scene, node.parent);
  const parts = animating ? store.partsOf(node) : [];
  const target: Target = state.part ? { node: node.id, part: state.part } : { node: node.id };
  const placing = { store, target, name: state.part ?? name };
  const values = store.valuesOf(target);
  const look = store.lookOf(node);
  const set = (label: string, v: Values, key: string) => store.setValues(target, v, `${label} ${name}`, key);
  return (
    <>
      {mode === 'shape' ? (
        <Field label="Name">
          {(id) => <input id={id} value={node.name ?? ''} placeholder={node.id} maxLength={80} onBlur={done}
            onChange={(e) => change('Rename', { name: e.target.value }, 'name')} />}
        </Field>
      ) : <h2>{name}</h2>}
      {thing && mode !== 'animate' && <button onClick={() => store.select(thing.id)}>Select the whole {thing.name || thing.kind!.is}</button>}
      {mode === 'shape' && (node.kind || store.isOneModel(node.id)) && <KindPanel {...{ store, scene: state.scene, node }} />}
      {parts.length > 0 && (
        <Field label="Part">
          {(id) => (
            <select id={id} value={state.part ?? ''} onChange={(e) => store.selectPart(e.target.value || null)}>
              <option value="">Whole model</option>
              {parts.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
        </Field>
      )}
      {mode === 'animate' && !light && (
        <div className="row moves" role="group" aria-label="Ready-made movement">
          {MOVEMENTS.map((m) => <button key={m.movement} title={m.hint} onClick={() => store.addMovement(node.id, m.movement, m.name)}>{m.name}</button>)}
          {store.isOneModel(node.id) && <button className="act-it" title="Do a move in front of your webcam, and it does the same" onClick={() => store.startActing(node.id)}>Act it</button>}
        </div>
      )}
      {(mode === 'shape' || animating) && <ExactNumbers>
        <Vector {...placing} group="position" label="Position" verb="Move" />
        {!light && <>
          <Vector {...placing} group="rotation" label="Rotation" verb="Turn" step={5} />
          <Vector {...placing} group="scale" label="Scale" verb="Resize" />
        </>}
      </ExactNumbers>}
      {(mode === 'look' || animating) && shape && <MaterialPanel {...{ store, node, values, set }} />}
      {mode === 'look' && look && <DetailMaterial {...{ store, node, look }} />}
      {mode === 'look' && light && <>
        <ColorField label="Colour" value={light.color} onDone={done} onChange={(color) => change('Colour', { light: { ...light, color } }, 'color')} />
        {light.ground && <ColorField label="From below" value={light.ground} onDone={done} onChange={(ground) => change('Colour', { light: { ...light, ground } }, 'ground')} />}
        <Field label="Strength">
          {(id) => <NumberInput id={id} value={light.intensity} min={0} max={50} onDone={done}
            onChange={(intensity) => change('Adjust', { light: { ...light, intensity } }, 'intensity')} />}
        </Field>
      </>}
      {mode === 'look' && !shape && !light && !look && <p className="quiet">{store.isDetailed(node) ? 'This shape is still being worked out.' : node.asset ? `A model brings its own materials.${node.finish ? ' Your style has changed how rough they are.' : ''}` : 'A group has no surface. Select something inside it.'}</p>}
      {mode === 'look' && !light && <button onClick={() => store.startStyling(node.id)}>Use my style on this</button>}
      {mode === 'animate' && <p className="quiet">{animating
        ? `Changes here are recorded into ${store.timelineName(state.timelineId!)} at the playhead.`
        : 'Press a movement above, or start a new animation below to record your own.'}</p>}
      {mode === 'shape' && <>
        {(!light || light.type === 'lamp') && (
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
        {(shape || store.isDetailed(node)) && <button className="primary" onClick={() => store.startShaping()}>Edit shape</button>}
        {shape && <button title="Works on this shape with Blender's engine: hundreds of thousands of faces, smoothing and simplifying" disabled={store.state.working !== null} onClick={() => void store.addDetail(node.id)}>Add detail</button>}
        <div className="row">
          <button onClick={() => viewport?.focus(node.id)}>Zoom to</button>
          <button onClick={() => store.duplicate(node.id)}>Duplicate</button>
          <button className="danger" onClick={() => store.remove(node.id)}>Delete</button>
        </div>
      </>}
      {mode === 'play' && (light ? <p className="quiet">Visitors cannot press a light. Select an object to make it react.</p> : <><KindPanel {...{ store, scene: state.scene, node }} />{canPlay(node.kind) && <RolePanel {...{ store, state, node }} />}<Reactions {...{ store, state, node }} /></>)}
    </>
  );
}

const MOVEMENTS: { movement: Movement; name: string; hint: string }[] = [
  { movement: 'spin', name: 'Spin', hint: 'Turns round and round' }, { movement: 'bob', name: 'Bob', hint: 'Floats up and down' }, { movement: 'pulse', name: 'Pulse', hint: 'Grows and shrinks' },
];
const SHORTCUTS_AT_FIRST: [string, string][] = [['Drag', 'Turn the view'], ['Right drag', 'Slide the view'], ['Scroll', 'Zoom'], ['?', 'All shortcuts']];

function ScenePanel({ store, state, viewport }: Props) {
  const { scene, mode } = state;
  const animating = state.timelineId !== null;
  const done = () => store.seal();
  const target: Target = { node: CAMERA };
  const camera = { store, target, name: 'camera', verb: 'Move' };
  if (mode === 'shape') {
    return (
      <>
        <h2>Nothing selected</h2>
        <p className="quiet">Press something in the 3D view to change it, or add a shape from the bar below it.</p>
        <Keys list={SHORTCUTS_AT_FIRST} />
      </>
    );
  }
  if (mode === 'play') return <><CountersPanel {...{ store, state }} /><Reactions {...{ store, state }} /><PagePanel {...{ store, state }} /></>;
  return (
    <>
      <p className="quiet">{animating ? 'Select something to record how it moves. To record a camera move, turn the view and press Use the current view.'
        : mode === 'animate' ? 'Select something, then make it spin, bob or pulse with one press. Or start a new animation below and record your own.'
          : 'Select a shape to give it a material, or a light to change it.'}</p>
      {mode === 'look' && <button className="my-style" title="Learn how your scenes look, and give this one the same look" onClick={() => store.startStyling(null)}>Your style</button>}
      {!animating && <>
        <h2>Surroundings</h2>
        <ColorField label="Background" value={scene.background} onDone={done}
          onChange={(background) => store.commit('Change background', { ...scene, background }, 'background')} />
      </>}
      <h2>Visitor's camera</h2>
      {mode === 'animate' && !animating && <FilmButton {...{ store, viewport }} />}
      {scene.journey.length > 0 && <p>{animating
        ? 'Visitors will not see a move recorded here, because the journey decides what they see.'
        : 'The journey decides what visitors see, so this camera is used only by a game, once its opening is over.'}</p>}
      <ExactNumbers>
        <Vector {...camera} group="position" label="Position" />
        <Vector {...camera} group="target" label="Looks at" />
        <Field label="Field of view">
          {(id) => <NumberInput id={id} value={round(store.valuesOf(target).fov as number)} min={5} max={120} step={1} onDone={done}
            onChange={(fov) => store.setValues(target, { fov }, 'Zoom camera', 'fov')} />}
        </Field>
      </ExactNumbers>
      <button disabled={state.through !== null} onClick={() => {
        if (!viewport) return;
        const { position, target: at } = viewport.currentView();
        store.setValues(target, flatten({ position, target: at }), 'Move camera');
      }}>Use the current view</button>
    </>
  );
}

/** Opens the way to film with a phone. */
export function FilmButton({ store, viewport }: { store: EditorStore; viewport: Viewport | null }) {
  return <button disabled={!viewport} title="Walk around with your phone, and the camera does the same" onClick={() => store.startFilming(true)}>Film with your phone</button>;
}

export function Keys({ list }: { list: [string, string][] }) {
  return <dl className="keys">{list.map(([key, does]) => <div key={key}><dt>{key}</dt><dd>{does}</dd></div>)}</dl>;
}
