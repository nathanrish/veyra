import type { Section } from '@veyra/core';
import type { EditorState, EditorStore } from '../store.ts';
import { Field } from './fields.tsx';

const SIDES: { side: Section['side']; name: string }[] = [
  { side: 'left', name: 'Left' }, { side: 'center', name: 'Middle' }, { side: 'right', name: 'Right' },
];

/** The text of the published page. */
export function PagePanel({ store, state }: { store: EditorStore; state: EditorState }) {
  const { scene } = state;
  const { sections, description } = scene.page;
  const save = (label: string, next: Section[], key?: string) =>
    store.commit(label, { ...scene, page: { ...scene.page, sections: next } }, key && `page.${key}`);
  const edit = (i: number, value: Partial<Section>, key?: string) =>
    save('Edit section', sections.map((s, j) => (j === i ? { ...s, ...value } : s)), key && `${i}.${key}`);
  const swap = (i: number) => save('Move section', sections.map((s, j) => (j === i - 1 ? sections[i]! : j === i ? sections[i - 1]! : s)));
  const done = () => store.seal();
  return (
    <>
      <h2>Page</h2>
      <Field label="Description">
        {(id) => <textarea id={id} rows={2} maxLength={300} value={description} placeholder="Shown by search engines" onBlur={done}
          onChange={(e) => store.commit('Edit description', { ...scene, page: { ...scene.page, description: e.target.value } }, 'page.description')} />}
      </Field>
      {sections.map((section, i) => (
        <fieldset className="section" key={i}>
          <legend>Section {i + 1}</legend>
          <input aria-label={`Section ${i + 1} heading`} placeholder="Heading" maxLength={120} value={section.heading} onBlur={done}
            onChange={(e) => edit(i, { heading: e.target.value }, 'heading')} />
          <textarea aria-label={`Section ${i + 1} text`} placeholder="Text" rows={3} maxLength={2000} value={section.text} onBlur={done}
            onChange={(e) => edit(i, { text: e.target.value }, 'text')} />
          <div className="when">
            <select aria-label={`Section ${i + 1} side`} value={section.side} onChange={(e) => edit(i, { side: e.target.value as Section['side'] })}>
              {SIDES.map((s) => <option key={s.side} value={s.side}>{s.name}</option>)}
            </select>
            <button className="mini" aria-label={`Move section ${i + 1} up`} title="Move up" disabled={i === 0} onClick={() => swap(i)}>↑</button>
            <button className="mini" aria-label={`Move section ${i + 1} down`} title="Move down" disabled={i === sections.length - 1} onClick={() => swap(i + 1)}>↓</button>
            <button className="mini" aria-label={`Remove section ${i + 1}`} title="Remove"
              onClick={() => save('Remove section', sections.filter((_, j) => j !== i))}>×</button>
          </div>
        </fieldset>
      ))}
      <button disabled={sections.length >= 20} onClick={() => save('Add section', [...sections, { heading: '', text: '', side: 'left' }])}>Add a section</button>
      <p className="quiet">Each section fills one screen. Visitors scroll through them while the scene stays in place.</p>
    </>
  );
}
