import { useState } from 'react';
import { thingOf, type SceneNode } from '@veyra/core';
import type { EditorState, EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { ComparePanel } from './ComparePanel.tsx';
import { HistoryPanel } from './HistoryPanel.tsx';
import { Icon, type IconName } from './icons.tsx';

/** Everything in the scene. The same in every mode, so nobody loses their place. */
export function SceneList({ store, state, viewport }: { store: EditorStore; state: EditorState; viewport: Viewport | null }) {
  const { panel, scene: { nodes, cameras, journey } } = state;
  const marked = state.results.some((r) => r.mark);
  const tabs = (
    <div className="tabs" role="group" aria-label="Show">
      <button aria-pressed={!state.history} onClick={() => store.showHistory(false)}>Scene</button>
      <button aria-pressed={state.history} title="Every step that made this scene. Change one, and the later ones follow." onClick={() => store.showHistory(true)}>History{marked && <span className="dot" title="Some steps do not fit any more" />}</button>
    </div>
  );
  if (state.history) return <section className="panel list" aria-label="History">{tabs}{state.compare ? <ComparePanel {...{ store, state, viewport }} compare={state.compare} /> : <HistoryPanel {...{ store, state }} />}</section>;
  return (
    <section className="panel list" aria-label="Scene">
      {tabs}
      <h2>Objects</h2>
      {nodes.length ? <Branch parent={null} {...{ store, state }} /> : <p className="quiet">Nothing here yet. Add something from the bar under the 3D view.</p>}
      <h2>Cameras</h2>
      {cameras.length > 0 && <ul className="tree" aria-label="Cameras">
        {cameras.map((c) => (
          <li key={c.id}>
            <button aria-pressed={panel !== null && panel !== 'journey' && panel.camera === c.id} onClick={() => store.openPanel({ camera: c.id })}>
              <Icon name="camera" />{c.name || c.id}
            </button>
          </li>
        ))}
      </ul>}
      <div className="tree">
        <button aria-pressed={panel === 'journey'} onClick={() => store.openPanel('journey')}>
          <Icon name="journey" />Journey{journey.length > 0 && `, ${journey.length} ${journey.length > 1 ? 'stops' : 'stop'}`}
        </button>
      </div>
    </section>
  );
}

function Branch({ parent, store, state }: { parent: string | null; store: EditorStore; state: EditorState }) {
  const nodes = state.scene.nodes.filter((n) => n.parent === parent);
  // A thing is one line until someone wants to see its parts.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const chosen = state.scene.nodes.find((n) => n.id === state.selection);
  const within = thingOf(state.scene, chosen?.parent ?? null)?.id;
  if (!nodes.length) return null;
  return (
    <ul className="tree">
      {nodes.map((n) => {
        const name = n.name || n.id;
        const verb = n.visible ? 'Hide' : 'Show';
        const open = !n.kind || opened.has(n.id) || within === n.id;
        return (
          <li key={n.id}>
            <div className={n.visible ? 'item' : 'item hidden-node'}>
              <button data-node={n.id} aria-pressed={state.selection === n.id} onClick={() => store.select(n.id)}>
                <Icon name={iconOf(n)} fill={n.shape?.color} />{name}
              </button>
              {n.kind && state.scene.nodes.some((c) => c.parent === n.id) && (
                <button className="mini parts" aria-expanded={open} aria-label={`Parts of ${name}`} title="Parts" onClick={() => {
                  if (open && within === n.id) store.select(n.id);
                  setOpened(new Set(open ? [...opened].filter((x) => x !== n.id) : [...opened, n.id]));
                }}><Icon name="more" /></button>
              )}
              <button className="mini" aria-label={`${verb} ${name}`} title={verb} onClick={() => store.change(n.id, `${verb} ${name}`, { visible: !n.visible })}>
                <Icon name={n.visible ? 'eye' : 'hidden'} />
              </button>
            </div>
            {open && <Branch parent={n.id} {...{ store, state }} />}
          </li>
        );
      })}
    </ul>
  );
}

const KIND_ICONS = { door: 'door', car: 'car', lamp: 'floorLamp', drawer: 'drawer', switch: 'switch', fan: 'fan', ball: 'sphere', cloth: 'cloth', glass: 'glass', character: 'character' } as const;
const iconOf = (node: SceneNode): IconName => (node.kind ? KIND_ICONS[node.kind.is] : node.asset ? 'box' : node.light ? (node.light.type === 'lamp' ? 'lamp' : 'light') : node.shape?.type ?? 'group');
