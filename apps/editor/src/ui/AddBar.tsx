import { useRef } from 'react';
import type { NewNode, SceneNode } from '@veyra/core';
import { NEW_COLORS } from '../guide.ts';
import { messageOf, type EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Icon } from './icons.tsx';

const SHAPES: { name: string; type: NonNullable<SceneNode['shape']>['type']; color: string }[] = [
  { name: 'Box', type: 'box', color: NEW_COLORS.box },
  { name: 'Ball', type: 'sphere', color: NEW_COLORS.sphere },
  { name: 'Cylinder', type: 'cylinder', color: NEW_COLORS.cylinder },
  { name: 'Plane', type: 'plane', color: NEW_COLORS.plane },
];

/** Everything that can be put into a scene, in one place at the foot of the picture. */
export function AddBar({ store, viewport }: { store: EditorStore; viewport: Viewport | null }) {
  const picker = useRef<HTMLInputElement>(null);
  const add = (node: NewNode, height: number) => {
    const [x, , z] = viewport?.dropPoint() ?? [0, 0, 0];
    store.add({ ...node, position: [x, height, z] });
  };
  return (
    <div className="add" role="group" aria-label="Add">
      {SHAPES.map(({ name, type, color }) => (
        <button key={type} title={`Add a ${name.toLowerCase()}`} onClick={() => add(
          { name, shape: { type, color }, ...(type === 'plane' ? { rotation: [-90, 0, 0] } : {}) }, type === 'plane' ? 0.01 : 0.5)}>
          <Icon name={type} />{name}
        </button>
      ))}
      <button title="Add an empty group, to move several things as one" onClick={() => add({ name: 'Group' }, 0)}><Icon name="group" />Group</button>
      <i />
      <button title="Add sunlight" onClick={() => add({ name: 'Sun', light: { type: 'sun', intensity: 2 } }, 5)}><Icon name="light" />Light</button>
      <button title="Add a lamp, which lights what is near it" onClick={() => add({ name: 'Lamp', light: { type: 'lamp', color: '#ffd9a0', intensity: 8 } }, 2)}><Icon name="lamp" />Lamp</button>
      <button title="Add a camera where you are looking from now" disabled={!viewport} onClick={() => store.addCamera(viewport!.currentView())}><Icon name="camera" />Camera</button>
      <button title="Import a .glb file" onClick={() => picker.current?.click()}><Icon name="model" />Model</button>
      <input ref={picker} id="model-file" type="file" accept=".glb,model/gltf-binary" hidden onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = ''; // So the same file can be chosen again.
        if (file) store.importModel(file, viewport?.dropPoint() ?? [0, 0, 0]).catch((err) => store.notify(messageOf(err), true));
      }} />
    </div>
  );
}
