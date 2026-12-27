import { useState } from 'react';
import type { SceneNode } from '@veyra/core';
import type { Mode, Operation, Shaping, Vec3 } from '../shaping.ts';
import { round, type EditorStore } from '../store.ts';
import { ColorField, Field, NumberInput, VectorField } from './fields.tsx';
import { DetailMaterial } from './MaterialPanel.tsx';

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
  const [share, setShare] = useState(50);
  const { chosen, mode, several } = shaping;
  const { editable, detail } = store;
  const { one, name: many } = MODES.find((m) => m.mode === mode)!;
  const done = () => store.seal();
  const middle = editable && chosen.length ? editable.middle(shaping, node.scale) : null;
  const faces = mode === 'face' && chosen.length > 0;
  const operation = (label: string, name: string, what: Operation, ready: boolean) => (
    <button disabled={!ready} onClick={() => store.operate(label, what, amount)}>{name}</button>
  );
  return (
    <>
      <div className="when"><h2>{store.state.mending ? 'Choose another part' : `Shape of ${store.nameOf(node.id)}`}</h2><button className="primary" onClick={() => store.stopShaping()}>{store.state.mending ? 'Cancel' : 'Done'}</button></div>
      {!editable && <p role="status">{store.state.working ? 'Getting the parts of this shape.' : 'The parts of this shape are not here.'}</p>}
      {editable && <>
      <div className="row" role="group" aria-label="Choose">
        {MODES.map((m) => <button key={m.mode} aria-pressed={mode === m.mode} onClick={() => store.setShapeMode(m.mode)}>{m.name}</button>)}
      </div>
      <p role="status">{chosen.length ? `${chosen.length.toLocaleString()} of ${editable.count(mode).toLocaleString()} ${many.toLowerCase()} chosen` : `Press ${one === 'edge' ? 'near an edge' : `a ${one}`} to choose it.`}</p>
      <div className="row">
        <button onClick={() => store.stepPart(-1)}>Previous</button>
        <button onClick={() => store.stepPart(1)}>Next</button>
        <button onClick={() => store.chooseAllParts()}>All</button>
        <button disabled={!chosen.length} onClick={() => store.choosePart(null, false)}>None</button>
      </div>
      <label className="check"><input type="checkbox" checked={several} onChange={(e) => store.chooseSeveral(e.target.checked)} />Choose several (or hold Shift)</label>
      {store.state.mending && <button className="primary" disabled={!chosen.length} onClick={() => store.mended()}>Use the chosen {chosen.length > 1 ? 'parts' : 'part'}</button>}

      {!store.state.mending && <>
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

      {faces && detail && <><h2>{chosen.length > 1 ? 'Surface of these faces' : 'Surface of this face'}</h2><DetailMaterial {...{ store, node }} look={detail.lookOf(Number(chosen[0]))} /></>}
      {faces && node.shape && <>
        <h2>Colour</h2>
        <ColorField label={chosen.length > 1 ? 'These faces' : 'This face'} value={editable.colorOf(chosen[0]!) ?? node.shape.color} onDone={done} onChange={(color) => store.paintParts(color)} />
        <button disabled={!chosen.some((f) => editable.colorOf(f))} onClick={() => store.paintParts(null)}>Same as the whole shape</button>
      </>}

      {middle && <>
        <h2>Move</h2>
        <VectorField label="Middle" value={middle.map(round) as Vec3} onDone={done} onChange={(v, which) => {
          const i = AXES.indexOf(which as 'X');
          store.placeParts(i as 0 | 1 | 2, v[i]!);
        }} />
        {editable.corners(shaping) > 1 && <>
          <div className="when">
            <NumberInput label="Degrees" value={turn} step={5} min={-360} max={360} onDone={done} onChange={setTurn} />
            <select aria-label="Turn around" value={axis} onChange={(e) => setAxis(Number(e.target.value))}>
              {AXES.map((a, i) => <option key={a} value={i}>around {a}</option>)}
            </select>
            <button onClick={() => store.moveParts('Turn part of', { turn: { around: AXES.map((_, i) => Number(i === axis)) as Vec3, degrees: turn } })}>Turn</button>
          </div>
          <div className="when">
            <NumberInput label="Percent" value={size} step={5} min={1} max={1000} onDone={done} onChange={setSize} />
            <span>percent</span>
            <button onClick={() => store.moveParts('Resize part of', { size: { by: [size / 100, size / 100, size / 100] } })}>Resize</button>
          </div>
        </>}
      </>}

      {detail && <>
        <h2>Whole shape</h2>
        <p className="quiet">{detail.triangles.toLocaleString()} triangles.</p>
        <div className="row">
          <button title="Four faces in place of each one, and rounder" onClick={() => store.rework('Smooth', { do: 'smooth' })}>Smooth</button>
          <button title="Four faces in place of each one, in the same form" onClick={() => store.rework('Divide', { do: 'divide' })}>Divide</button>
        </div>
        <div className="when">
          <NumberInput label="Keep percent" value={share} step={5} min={1} max={99} onDone={done} onChange={setShare} />
          <span>percent of the faces</span>
          <button title="Fewer faces in nearly the same form" onClick={() => store.rework('Simplify', { do: 'simplify', share: share / 100 })}>Simplify</button>
        </div>
      </>}
      </>}
      </>}
    </>
  );
}
