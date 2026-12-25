import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { withDescendants } from '@veyra/core';
import { FEWEST_SCENES, HABITS, inWords, MOST_COLOURS, nameOfColour, parseStyle, type Habit, type HabitName, type Light, type Style } from '@veyra/core/style';
import { saveFile } from '../host.ts';
import type { ProjectSummary } from '../storage.ts';
import { messageOf, round, type EditorState, type EditorStore } from '../store.ts';
import { ColorField, Field } from './fields.tsx';
import { Slider } from './Slider.tsx';

const TITLES: Record<HabitName, string> = {
  colours: 'Colours', vividness: 'Strength of colour', background: 'Background', surface: 'Surfaces', light: 'Light', edges: 'Edges', lens: 'Lens', pace: 'Pace',
};
/** What a habit starts from when the author sets one that their scenes do not have. */
const FIRST: { [K in HabitName]: NonNullable<Style['habits'][K]['value']> } = {
  colours: ['#d9b98a', '#a8503a', '#25313f'], vividness: 0.1, background: '#f1e6d2', surface: 0.6, edges: 0.06, lens: 36, pace: 1.5,
  light: { around: 35, up: 45, color: '#ffffff', strength: 2.4, sky: '#ffffff', ground: null, skyStrength: 1.6 },
};
const MOST_BYTES = 100_000;
const percent = (v: number): string => `${Math.round(v * 100)}%`;

/** What the author's scenes have in common, and giving that look to this one. */
export default function StylePanel({ store, state, styling }: { store: EditorStore; state: EditorState; styling: NonNullable<EditorState['styling']> }) {
  const { styles, open, fresh } = useSyncExternalStore(store.styles.subscribe, store.styles.getState);
  const [learning, setLearning] = useState<'new' | 'again' | null>(null);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const opened = async (file: File) => {
    setError('');
    try {
      if (file.size > MOST_BYTES) throw new Error('This is not a Veyra style.');
      let data: unknown;
      try { data = JSON.parse(await file.text()); } catch { throw new Error('This is not a Veyra style.'); }
      store.styles.add(parseStyle(data));
      setLearning(null);
    } catch (e) { setError(messageOf(e)); }
  };
  const files = <>
    <button onClick={() => picker.current?.click()}>Open a style file</button>
    <input ref={picker} id="style-file" type="file" accept=".json,application/json" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void opened(file); }} />
  </>;
  const close = <button onClick={() => store.stopStyling()}>Close</button>;
  if (learning || !open) {
    return (
      <>
        <h2>{learning === 'again' ? `Learn “${open?.style.name}” again` : 'Learn your style'}</h2>
        <Teachers {...{ store }} again={learning === 'again'} onDone={() => setLearning(null)} />
        {error && <p className="error" role="alert">{error}</p>}
        {!learning && files}
        {learning ? <button onClick={() => setLearning(null)}>Back</button> : close}
      </>
    );
  }
  const { style } = open;
  return (
    <>
      <h2>Your style</h2>
      {styles.length > 1 && <Field label="Style">{(id) => <select id={id} value={open.id} onChange={(e) => { setDeleting(false); store.styles.open(e.target.value); }}>{styles.map((s) => <option key={s.id} value={s.id}>{s.style.name || 'Unnamed'}</option>)}</select>}</Field>}
      <Field label="Name">{(id) => <input id={id} value={style.name} maxLength={60} onChange={(e) => store.styles.change({ ...style, name: e.target.value })} />}</Field>
      <Try {...{ store, state, styling }} />
      <label className="check"><input type="checkbox" checked={fresh === open} onChange={(e) => store.styles.useForNew(e.target.checked)} />Give it to everything I add from now on</label>
      <h2>What it knows</h2>
      <ul className="habits">{HABITS.map((name) => <HabitLine key={`${open.id}/${name}`} {...{ store, style, name }} />)}</ul>
      <button onClick={() => setLearning('again')}>Learn again…</button>
      <button onClick={() => setLearning('new')}>Learn another style…</button>
      <button onClick={() => void saveFile(store.styleFileName(style.name), new TextEncoder().encode(JSON.stringify(style, null, 1)))} title="It holds what you see here, and nothing of your scenes">Save as a file</button>
      {files}
      {error && <p className="error" role="alert">{error}</p>}
      {deleting ? <div className="row"><button className="danger" onClick={() => { setDeleting(false); store.styles.remove(); }}>Delete for good</button><button onClick={() => setDeleting(false)}>Keep</button></div>
        : <button className="danger" onClick={() => setDeleting(true)}>Delete this style</button>}
      <p className="quiet">Styles stay in this browser. Learning and using them sends nothing anywhere.</p>
      {close}
    </>
  );
}

/** Before and after, how much, and keeping it. */
function Try({ store, state: { scene }, styling: { on, amount, before } }: { store: EditorStore; state: EditorState; styling: NonNullable<EditorState['styling']> }) {
  const inside = on === null ? null : withDescendants(scene, on), models = scene.nodes.filter((n) => n.asset && (inside?.has(n.id) ?? true)).length;
  return (
    <div className="offer trying-style">
      <p role="status">{before ? 'This is how it was.' : `This is ${on === null ? 'the scene' : store.nameOf(on)} in your style. Nothing is changed until you keep it.`}</p>
      <div className="sides" role="group" aria-label="Show">
        <button aria-pressed={before} onClick={() => store.tryStyle({ before: true })}>Before</button>
        <button aria-pressed={!before} onClick={() => store.tryStyle({ before: false })}>After</button>
      </div>
      <Slider label="How much" value={amount} min={0} max={1} step={0.05} text={percent(amount)} onChange={(v) => store.tryStyle({ amount: v, before: false })} />
      {models > 0 && <p className="quiet">{models === 1 ? 'The imported model gets' : 'Imported models get'} {on === null ? 'the light and ' : ''}rougher or smoother surfaces. {models === 1 ? 'Its' : 'Their'} painted textures and colours stay as they are.</p>}
      <button className="primary" disabled={!amount} onClick={() => store.keepStyle()}>Keep it</button>
    </div>
  );
}

function HabitLine({ store, style, name }: { store: EditorStore; style: Style; name: HabitName }) {
  const [open, setOpen] = useState(false);
  const habit: Habit = style.habits[name], title = TITLES[name], { value, off, locked } = habit;
  const words = inWords(name, habit);
  const put = (change: Partial<Record<'value' | 'off' | 'locked' | 'own', unknown>>) => {
    const next = Object.fromEntries(Object.entries({ ...habit, ...change }).filter(([, v]) => v !== undefined));
    store.styles.change({ ...style, habits: { ...style.habits, [name]: next } });
  };
  /** What is set by hand is locked too, or learning again would take it away. */
  const set = (v: unknown) => put({ value: v, own: true, locked: true });
  const idle = name === 'vividness' && !off && value !== null && !style.habits.colours.off && style.habits.colours.value !== null;
  return (
    <li className={off || value === null ? 'off' : undefined}>
      <label className="check"><input type="checkbox" checked={!off && value !== null} disabled={value === null} onChange={(e) => put({ off: e.target.checked ? undefined : true })} />{title}</label>
      <p>{name === 'colours' && value !== null && <Swatches colours={value as string[]} />}{name === 'background' && value !== null && <Swatches colours={[value as string]} />}{words.habit}</p>
      <small>{idle ? 'Used when Colours is off' : words.evidence}</small>
      <div className="row">
        {value === null ? <button aria-label={`Set it myself: ${title}`} onClick={() => { set(FIRST[name]); setOpen(true); }}>Set it myself</button> : <>
          <button aria-expanded={open} aria-label={`Change ${title}`} onClick={() => setOpen(!open)}>Change</button>
          <button aria-pressed={!!locked} aria-label={`Lock ${title}`} title="Learning again does not change what is locked" onClick={() => put({ locked: locked ? undefined : true })}>{locked ? 'Locked' : 'Lock'}</button>
        </>}
      </div>
      {open && value !== null && <Values {...{ name, value, set }} />}
    </li>
  );
}

const Swatches = ({ colours }: { colours: string[] }) => <span className="swatches" aria-hidden="true">{colours.map((c, i) => <i key={i} style={{ background: c }} />)}</span>;

const SIDES: [number, string][] = [[0, 'The front'], [45, 'The front right'], [90, 'The right'], [135, 'Behind, right'], [180, 'Behind'], [-135, 'Behind, left'], [-90, 'The left'], [-45, 'The front left']];
const nothing = () => {};

/** The numbers and colours behind a habit. */
function Values({ name, value, set }: { name: HabitName; value: unknown; set: (v: unknown) => void }) {
  const number = value as number;
  switch (name) {
    case 'colours': {
      const colours = value as string[];
      return (
        <div className="step">
          {colours.map((c, i) => <div key={i} className="one-colour">
            <ColorField label={`Colour ${i + 1}, ${nameOfColour(c)}`} value={c} onDone={nothing} onChange={(to) => set(colours.map((x, j) => (j === i ? to : x)))} />
            {colours.length > 1 && <button className="mini" aria-label={`Remove colour ${i + 1}`} title="Remove" onClick={() => set(colours.filter((_, j) => j !== i))}>×</button>}
          </div>)}
          {colours.length < MOST_COLOURS && <button onClick={() => set([...colours, '#ffffff'])}>Add a colour</button>}
        </div>
      );
    }
    case 'background': return <div className="step"><ColorField label="Background" value={value as string} onDone={nothing} onChange={set} /></div>;
    case 'light': {
      const light = value as Light, change = (to: Partial<Light>) => set({ ...light, ...to });
      const side = SIDES.reduce((best, s) => (Math.abs(((s[0] - light.around + 540) % 360) - 180) < Math.abs(((best[0] - light.around + 540) % 360) - 180) ? s : best));
      return (
        <div className="step">
          <Field label="Comes from">{(id) => <select id={id} value={side[0]} onChange={(e) => change({ around: Number(e.target.value) })}>{SIDES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>}</Field>
          <Slider label="Height" value={light.up} min={0} max={90} step={1} text={`${Math.round(light.up)}°`} onChange={(up) => change({ up })} />
          <Slider label="Strength" value={light.strength} min={0} max={8} step={0.1} text={String(round(light.strength))} onChange={(strength) => change({ strength })} />
          <ColorField label="Sun" value={light.color} onDone={nothing} onChange={(color) => change({ color })} />
          <Slider label="Sky" value={light.skyStrength} min={0} max={5} step={0.1} text={String(round(light.skyStrength))} onChange={(skyStrength) => change({ skyStrength })} />
          <ColorField label="Sky colour" value={light.sky} onDone={nothing} onChange={(sky) => change({ sky })} />
        </div>
      );
    }
    case 'vividness': return <div className="step"><Slider label="Muted to strong" value={number} min={0} max={0.3} step={0.01} text={percent(number / 0.3)} onChange={set} /></div>;
    case 'surface': return <div className="step"><Slider label="Shiny to rough" value={number} min={0} max={1} step={0.05} text={percent(number)} onChange={set} /></div>;
    case 'edges': return <div className="step"><Slider label="Sharp to round" value={number} min={0} max={0.4} step={0.01} text={percent(number / 0.4)} onChange={set} /></div>;
    case 'lens': return <div className="step"><Slider label="Angle" value={number} min={10} max={90} step={1} text={`${Math.round(number)}°`} onChange={set} /></div>;
    case 'pace': return <div className="step"><Slider label="One move" value={number} min={0.2} max={10} step={0.1} text={`${round(number)} s`} onChange={set} /><p className="quiet">For camera moves of a journey, and for new movements. Animations that you have keep their length.</p></div>;
  }
}

/** The projects that a style can be learned from. */
function Teachers({ store, again, onDone }: { store: EditorStore; again: boolean; onDone: () => void }) {
  const [projects, setProjects] = useState<(ProjectSummary & { own: boolean })[] | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { store.teachers().then((all) => { setProjects(all); setChosen(all.filter((p) => p.own).map((p) => p.id)); }, (e) => setError(messageOf(e))); }, [store]);
  const missing = FEWEST_SCENES - chosen.length;
  return (
    <>
      <p>Choose at least {FEWEST_SCENES} of your projects. Veyra measures what they have in common: colours, light, surfaces, edges, lenses and pace.{again && ' What you locked stays.'}</p>
      {projects?.length === 0 && <p className="quiet">There are no projects in this browser yet.</p>}
      <div role="group" aria-label="Projects" className="teachers">
        {projects?.map((p) => (
          <label key={p.id} className="check"><input type="checkbox" disabled={!p.own} checked={chosen.includes(p.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))} />
            <span>{p.name || 'Untitled scene'}{!p.own && <small>Came with Veyra, and is not changed</small>}</span></label>
        ))}
      </div>
      {projects && <p className="quiet" role="status">{missing > 0 ? `Choose ${missing} more.` : `${chosen.length} chosen.`}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={missing > 0} onClick={() => store.learnStyle(chosen, again).then(onDone, (e) => setError(messageOf(e)))}>Learn from {missing > 0 ? 'them' : `${chosen.length} projects`}</button>
    </>
  );
}
