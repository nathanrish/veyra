import { useState } from 'react';
import type { SceneNode } from '@veyra/core';
import { cornersOf, meshOf, middleIn, partsIn, type Mode, type Operation, type Shaping, type Vec3 } from '../shaping.ts';
import { round, type EditorStore } from '../store.ts';
import { ColorField, Field, NumberInput, VectorField } from './fields.tsx';

const MODES: { mode: Mode; name: string; one: string }[] = [
  { mode: 'face', name: 'Faces', one: 'face' }, { mode: 'edge', name: 'Edges', one: 'edge' }, { mode: 'corner', name: 'Corners', one: 'corner' },
];
const AXES = ['X', 'Y', 'Z'] as const;

/** Changes the shape of one object: choose parts of it, then move them or carry out an operation. */
export function ShapePanel({ store, node, shaping }: { store: EditorStore; node: SceneNode; shaping: Shaping }) {
  const [amount, setAmount] = useState(0.2);
  const [turn, setTurn] = useState(15);
  const [axis, setAxis] = useState(1);
  const [size, setSize] = useState(80);
  const mesh = meshOf(node);
  const { chosen, mode, several } = shaping;
  const { one, name: many } = MODES.find((m) => m.mode === mode)!;
  const done = () => store.seal();
  const middle = chosen.length ? middleIn(mesh, node.scale, shaping) : null;
  const faces = mode === 'face' && chosen.length > 0;
  const operation = (label: string, name: string, what: Operation, ready: boolean) => (
    <button disabled={!ready} onClick={() => store.operate(label, what, amount)}>{name}</button>
  );
  return (
    <>
      <div className="when"><h2>Shape of {store.nameOf(node.id)}</h2><button className="primary" onClick={() => store.stopShaping()}>Done</button></div>
      <div className="row" role="group" aria-label="Choose">
        {MODES.map((m) => <button key={m.mode} aria-pressed={mode === m.mode} onClick={() => store.setShapeMode(m.mode)}>{m.name}</button>)}
      </div>
      <p role="status">{chosen.length ? `${chosen.length} of ${partsIn(mesh, mode).length} ${many.toLowerCase()} chosen` : `Press ${one === 'edge' ? 'near an edge' : `a ${one}`} to choose it.`}</p>
      <div className="row">
        <button onClick={() => store.stepPart(-1)}>Previous</button>
        <button onClick={() => store.stepPart(1)}>Next</button>
        <button onClick={() => store.chooseAllParts()}>All</button>
        <button disabled={!chosen.length} onClick={() => store.choosePart(null, false)}>None</button>
      </div>
      <label className="check"><input type="checkbox" checked={several} onChange={(e) => store.chooseSeveral(e.target.checked)} />Choose several (or hold Shift)</label>

      <h2>Change</h2>
      <Field label="Amount">
        {(id) => <NumberInput id={id} value={amount} min={0.01} max={100} step={0.05} onDone={done} onChange={setAmount} />}
      </Field>
      <div className="row">
        {operation('Extrude', 'Extrude', 'extrude', faces)}
        <button disabled={!faces} onClick={() => store.operate('Push in', 'extrude', -amount)}>Push in</button>
        {operation('Inset', 'Inset', 'inset', faces)}
        {operation('Bevel', 'Bevel', 'bevel', true)}
        {operation('Round', 'Round', 'round', true)}
      </div>
      <div className="row">
        {operation('Delete faces of', 'Delete faces', 'delete', faces)}
        {operation('Fill holes in', 'Fill holes', 'fill', true)}
      </div>
      <p className="quiet">{faces ? 'Bevel and Round work on the edges of the chosen faces.' : chosen.length ? 'Extrude and Inset work on faces.' : 'Bevel and Round work on every edge while nothing is chosen.'}</p>

      {faces && <>
        <h2>Colour</h2>
        <ColorField label={chosen.length > 1 ? 'These faces' : 'This face'} value={mesh.paint?.[Number(chosen[0])] ?? node.shape!.color} onDone={done} onChange={(color) => store.paintParts(color)} />
        <button disabled={!chosen.some((f) => mesh.paint?.[Number(f)])} onClick={() => store.paintParts(null)}>Same as the whole shape</button>
      </>}

      {middle && <>
        <h2>Move</h2>
        <VectorField label="Middle" value={middle.map(round) as Vec3} onDone={done} onChange={(v, which) => {
          const i = AXES.indexOf(which as 'X');
          store.moveParts('Move part of', (c) => c.map((value, j) => (j === i ? value + v[i]! - middle[i]! : value)) as Vec3, `middle.${which}`);
        }} />
        {cornersOf(mesh, shaping).size > 1 && <>
          <div className="when">
            <NumberInput label="Degrees" value={turn} step={5} min={-360} max={360} onDone={done} onChange={setTurn} />
            <select aria-label="Turn around" value={axis} onChange={(e) => setAxis(Number(e.target.value))}>
              {AXES.map((a, i) => <option key={a} value={i}>around {a}</option>)}
            </select>
            <button onClick={() => store.moveParts('Turn part of', turned(middle, axis, turn))}>Turn</button>
          </div>
          <div className="when">
            <NumberInput label="Percent" value={size} step={5} min={1} max={1000} onDone={done} onChange={setSize} />
            <span>percent</span>
            <button onClick={() => store.moveParts('Resize part of', (c) => c.map((v, i) => middle[i]! + ((v - middle[i]!) * size) / 100) as Vec3)}>Resize</button>
          </div>
        </>}
      </>}
    </>
  );
}

function turned(middle: Vec3, axis: number, degrees: number): (corner: Vec3) => Vec3 {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const [a, b] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number];
  return (corner) => {
    const at = [...corner] as Vec3;
    const [x, y] = [corner[a]! - middle[a]!, corner[b]! - middle[b]!];
    at[a] = middle[a]! + x * cos - y * sin;
    at[b] = middle[b]! + x * sin + y * cos;
    return at;
  };
}
