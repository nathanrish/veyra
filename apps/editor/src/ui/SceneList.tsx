import { useRef } from 'react';
import type { NewNode, SceneNode } from '@veyra/core';
import { messageOf, type EditorState, type EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';

const SHAPES: { name: string; type: NonNullable<SceneNode['shape']>['type']; color: string }[] = [
  { name: 'Box', type: 'box', color: '#2447e8' },
  { name: 'Ball', type: 'sphere', color: '#f0412e' },
  { name: 'Cylinder', type: 'cylinder', color: '#ffc62e' },
  { name: 'Plane', type: 'plane', color: '#ffffff' },
];

export function SceneList({ store, state, viewport }: { store: EditorStore; state: EditorState; viewport: Viewport | null }) {
  const picker = useRef<HTMLInputElement>(null);
  const add = (node: NewNode, height: number) => {
    const [x, , z] = viewport?.dropPoint() ?? [0, 0, 0];
    store.add({ ...node, position: [x, height, z] });
  };
  return (
    <section className="panel list" aria-label="Scene">
      <h2>Add</h2>
      <div className="add">
        {SHAPES.map(({ name, type, color }) => (
          <button key={type} onClick={() => add({ name, shape: { type, color }, ...(type === 'plane' ? { rotation: [-90, 0, 0] } : {}) }, type === 'plane' ? 0.01 : 0.5)}>{name}</button>
        ))}
        <button onClick={() => add({ name: 'Sun', light: { type: 'sun', intensity: 2 } }, 5)}>Light</button>
        <button onClick={() => add({ name: 'Group' }, 0)}>Group</button>
        <button className="wide" onClick={() => picker.current?.click()}>Import a model (.glb)</button>
        <input ref={picker} id="model-file" type="file" accept=".glb,model/gltf-binary" hidden onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // So the same file can be chosen again.
          if (file) store.importModel(file, viewport?.dropPoint() ?? [0, 0, 0]).catch((err) => store.notify(messageOf(err), true));
        }} />
      </div>
      <h2>Objects</h2>
      {state.scene.nodes.length ? <Branch parent={null} {...{ store, state }} /> : <p className="quiet">Nothing here yet. Add a shape or import a model.</p>}
      {!state.timelineId && <Cameras {...{ store, state, viewport }} />}
    </section>
  );
}

function Cameras({ store, state: { scene: { cameras, journey }, panel }, viewport }: { store: EditorStore; state: EditorState; viewport: Viewport | null }) {
  return (
    <>
      <h2>Cameras</h2>
      {cameras.length > 0 && (
        <ul className="tree" aria-label="Cameras">
          {cameras.map((c) => (
            <li key={c.id}>
              <button aria-pressed={panel !== null && panel !== 'journey' && panel.camera === c.id} onClick={() => store.openPanel({ camera: c.id })}>
                <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.25"><path d="M2 4.5h8v7H2zM10 7l4-2.2v6.4L10 9z" /></svg>
                {c.name || c.id}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="add">
        <button className="wide" disabled={!viewport} onClick={() => store.addCamera(viewport!.currentView())}>Add camera</button>
        <button className="wide" aria-pressed={panel === 'journey'} onClick={() => store.openPanel('journey')}>
          Journey{journey.length > 0 && `, ${journey.length} ${journey.length > 1 ? 'stops' : 'stop'}`}
        </button>
      </div>
    </>
  );
}

function Branch({ parent, store, state }: { parent: string | null; store: EditorStore; state: EditorState }) {
  const nodes = state.scene.nodes.filter((n) => n.parent === parent);
  if (!nodes.length) return null;
  return (
    <ul className="tree">
      {nodes.map((n) => (
        <li key={n.id}>
          <button className={n.visible ? '' : 'hidden-node'} aria-pressed={state.selection === n.id} onClick={() => store.select(n.id)}>
            <Glyph node={n} />{n.name || n.id}
          </button>
          <Branch parent={n.id} {...{ store, state }} />
        </li>
      ))}
    </ul>
  );
}

function Glyph({ node }: { node: SceneNode }) {
  const kind = node.asset ? 'model' : node.light ? 'light' : node.shape?.type ?? 'group';
  const fill = node.shape?.color ?? node.light?.color ?? 'none';
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill={fill} stroke="currentColor" strokeWidth="1.25">
      {kind === 'box' && <rect x="3" y="3" width="10" height="10" />}
      {(kind === 'sphere' || kind === 'light') && <circle cx="8" cy="8" r={kind === 'light' ? 3 : 5} />}
      {kind === 'light' && <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6 13 13M13 3l-1.4 1.4M4.4 11.6 3 13" />}
      {kind === 'cylinder' && <path d="M3.5 4.5v7c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8v-7M3.5 4.5c0-1 2-1.8 4.5-1.8s4.5.8 4.5 1.8-2 1.8-4.5 1.8-4.5-.8-4.5-1.8z" />}
      {kind === 'plane' && <path d="M4.5 5h10l-3 6h-10z" />}
      {kind === 'model' && <path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5zM2.5 5 8 8.2 13.5 5M8 8.2v6" />}
      {kind === 'group' && <path d="M2 4h4l1.5 1.5H14V13H2z" />}
    </svg>
  );
}
