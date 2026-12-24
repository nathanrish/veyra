import { useRef } from 'react';
import { roomFor, type NewNode, type ReadyMade, type SceneNode } from '@veyra/core';
import { NEW_COLORS } from '../guide.ts';
import { messageOf, type EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Icon, type IconName } from './icons.tsx';

const SHAPES: { name: string; type: NonNullable<SceneNode['shape']>['type']; color: string }[] = [
  { name: 'Box', type: 'box', color: NEW_COLORS.box },
  { name: 'Ball', type: 'sphere', color: NEW_COLORS.sphere },
  { name: 'Cylinder', type: 'cylinder', color: NEW_COLORS.cylinder },
  { name: 'Plane', type: 'plane', color: NEW_COLORS.plane },
];

const THINGS: { name: string; is: ReadyMade; icon: IconName; hint: string }[] = [
  { name: 'Door', is: 'door', icon: 'door', hint: 'Add a door that opens' },
  { name: 'Car', is: 'car', icon: 'car', hint: 'Add a car to drive' },
  { name: 'Floor lamp', is: 'lamp', icon: 'floorLamp', hint: 'Add a lamp to turn on and off' },
];

const MORE_THINGS: typeof THINGS = [
  { name: 'Drawers', is: 'drawer', icon: 'drawer', hint: 'Add a chest with drawers that slide' },
  { name: 'Switch', is: 'switch', icon: 'switch', hint: 'Add a switch for lamps, fans and doors' },
  { name: 'Fan', is: 'fan', icon: 'fan', hint: 'Add a fan that spins' },
  { name: 'Bouncy ball', is: 'ball', icon: 'sphere', hint: 'Add a ball to kick' },
  { name: 'Curtain', is: 'cloth', icon: 'cloth', hint: 'Add cloth that moves out of the way' },
  { name: 'Window', is: 'glass', icon: 'glass', hint: 'Add glass that breaks when it is hit' },
];

/** Everything that can be put into a scene, in one place at the foot of the picture. */
export function AddBar({ store, viewport }: { store: EditorStore; viewport: Viewport | null }) {
  const picker = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null), more = useRef<HTMLDivElement>(null);
  const add = (node: NewNode, height: number) => {
    const [x, , z] = viewport?.dropPoint() ?? [0, 0, 0];
    store.add({ ...node, position: [x, height, z] });
  };
  const thing = ({ name, is, icon, hint }: typeof THINGS[number]) => (
    <button key={is} title={hint} onClick={() => {
      more.current?.hidePopover();
      const id = store.addThing(is, viewport?.dropPoint(roomFor(is)) ?? [0, 0, 0]);
      if (id) viewport?.reveal(id);
    }}><Icon name={icon} />{name}</button>
  );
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
      {THINGS.map(thing)}
      <button popoverTarget="more-things" title="More things that work by themselves" ref={opener}><Icon name="more" />More</button>
      <div id="more-things" className="more-things" popover="auto" role="group" aria-label="More things" ref={more} onToggle={(e) => {
        if (e.newState !== 'open') return;
        // Over its button, wherever the bar has been scrolled to, and never off the side.
        const from = opener.current!.getBoundingClientRect(), box = more.current!.getBoundingClientRect();
        more.current!.style.left = `${Math.max(8, Math.min(from.left + (from.width - box.width) / 2, innerWidth - box.width - 8))}px`;
        more.current!.style.top = `${from.top - box.height - 12}px`;
      }}>{MORE_THINGS.map(thing)}</div>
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
