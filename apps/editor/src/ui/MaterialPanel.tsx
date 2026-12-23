import type { SceneNode, Values } from '@veyra/core';
import { round, type EditorStore } from '../store.ts';
import { ColorField, ExactNumbers, Field, NumberInput } from './fields.tsx';

type Surface = Pick<NonNullable<SceneNode['shape']>, 'roughness' | 'metalness' | 'glow'>;
const MATERIALS: { name: string; surface: Surface }[] = [
  { name: 'Clay', surface: { roughness: 0.95, metalness: 0, glow: 0 } },
  { name: 'Plastic', surface: { roughness: 0.4, metalness: 0, glow: 0 } },
  { name: 'Lacquer', surface: { roughness: 0.08, metalness: 0, glow: 0 } },
  { name: 'Steel', surface: { roughness: 0.38, metalness: 1, glow: 0 } },
  { name: 'Chrome', surface: { roughness: 0.04, metalness: 1, glow: 0 } },
  { name: 'Neon', surface: { roughness: 0.5, metalness: 0, glow: 0.8 } },
];
const DIALS: { key: keyof Surface; name: string; verb: string; max: number }[] = [
  { key: 'roughness', name: 'Roughness', verb: 'Roughen', max: 1 },
  { key: 'metalness', name: 'Metal', verb: 'Change metal of', max: 1 },
  { key: 'glow', name: 'Glow', verb: 'Change glow of', max: 5 },
];

/** What the surface of a shape is like. While animating, only what can be animated is offered. */
export function MaterialPanel({ store, node, values, set }: {
  store: EditorStore; node: SceneNode; values: Values; set: (label: string, values: Values, key: string) => void;
}) {
  const shape = node.shape!;
  const name = store.nameOf(node.id);
  const done = () => store.seal();
  const surface = (label: string, change: Partial<Surface>, key?: string) => store.change(node.id, `${label} ${name}`, { shape: { ...shape, ...change } }, key);
  const animating = store.state.timelineId !== null;
  const opacity = (
    <Field label="Opacity">
      {(id) => <NumberInput id={id} value={round(values.opacity as number)} min={0} max={1} step={0.05} onDone={done}
        onChange={(to) => set('Fade', { opacity: to }, 'opacity')} />}
    </Field>
  );
  return (
    <>
      {!animating && (
        <div className="materials" role="group" aria-label="Material">
          {MATERIALS.map((m) => (
            <button key={m.name} aria-pressed={DIALS.every(({ key }) => m.surface[key] === shape[key])} onClick={() => surface(`${m.name} on`, m.surface)}>
              <i className={`ball ${m.name.toLowerCase()}`} style={{ '--c': shape.color } as React.CSSProperties} />{m.name}
            </button>
          ))}
        </div>
      )}
      <ColorField label="Colour" value={values.color as string} onDone={done} onChange={(color) => set('Colour', { color }, 'color')} />
      {animating ? opacity : (
        <ExactNumbers>
          {DIALS.map(({ key, name: label, verb, max }) => (
            <Field key={key} label={label}>
              {(id) => <NumberInput id={id} value={round(shape[key])} min={0} max={max} step={0.05} onDone={done} onChange={(v) => surface(verb, { [key]: v }, key)} />}
            </Field>
          ))}
          {opacity}
        </ExactNumbers>
      )}
    </>
  );
}
