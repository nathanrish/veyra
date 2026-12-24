import type { Item, Side } from '@veyra/core/versions';
import { nameOfItem, valuesOfItem } from '../history.ts';
import type { EditorState, EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';

/** What differs between the open version and the one beside it, and the way to bring that one's changes in. */
export function ComparePanel({ store, state, viewport, compare }: { store: EditorStore; state: EditorState; viewport: Viewport | null; compare: NonNullable<EditorState['compare']> }) {
  const { scene: there, name, merging: { items, problem } } = compare;
  const { scene: here } = state, mine = store.versionName(state.version);
  const asks = items.filter((i) => i.ask), coming = items.filter((i) => !i.ask && i.by === 'there'), staying = items.filter((i) => !i.ask && i.by === 'here');
  const open = asks.filter((i) => !i.pick).length;
  const line = (item: Item) => <Line key={item.key} {...{ item, here, there, viewport }} />;
  return (
    <>
      <h2>“{mine}” and “{name}”</h2>
      {!items.length && <p className="quiet">These two versions are the same.</p>}
      {asks.length > 0 && <>
        <h3>Pick one</h3>
        <ul className="differences" aria-label="Pick one">
          {asks.map((item) => (
            <li key={item.key} className="both">
              <Name {...{ item, here, there, viewport }} />
              <small>{item.by === 'both' ? 'Changed in both' : `Deleted in “${item.in.here ? name : mine}”, but used in the other`}</small>
              <div className="sides" role="group" aria-label={nameOfItem(item, here, there)}>
                {(['here', 'there'] as Side[]).map((side) => (
                  <button key={side} aria-pressed={item.pick === side} onClick={() => store.pick(item.key, side)}>{side === 'here' ? mine : name}<small>{valuesOfItem(item, side, here, there)}</small></button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </>}
      {coming.length > 0 && <><h3>Changed in “{name}”</h3><ul className="differences there" aria-label={`Changed in ${name}`}>{coming.map(line)}</ul></>}
      {staying.length > 0 && <><h3>Changed in “{mine}”</h3><ul className="differences here" aria-label={`Changed in ${mine}`}>{staying.map(line)}</ul></>}
      {problem && <p className="error" role="status">{problem}</p>}
      <div className="bring">
        {coming.length + asks.length > 0 && <>
          <p className="quiet" role="status">{open ? `Pick ${open === 1 ? 'one' : open} more to bring these changes in.` : `What changed in “${name}” goes into “${mine}”. “${name}” stays as it is.`}</p>
          <button className="primary" disabled={open > 0 || problem !== null} onClick={() => store.bringIn()}>Bring changes in</button>
        </>}
        <button onClick={() => store.stopComparing()}>Stop comparing</button>
      </div>
    </>
  );
}

interface Shown { item: Item; here: EditorState['scene']; there: EditorState['scene']; viewport: Viewport | null }

function Line({ item, here, there, viewport }: Shown) {
  const { by, in: has } = item;
  const [mine, other] = by === 'here' ? [has.here, has.there] : [has.there, has.here];
  return <li><Name {...{ item, here, there, viewport }} /><small>{!other ? 'New' : !mine ? 'Deleted' : valuesOfItem(item, by as Side, here, there)}</small></li>;
}

function Name({ item, here, there, viewport }: Shown) {
  const name = nameOfItem(item, here, there);
  return item.list === 'nodes' ? <button className="name" title="Show it in the picture" onClick={() => viewport?.showItem(item)}>{name}</button> : <strong className="name">{name}</strong>;
}
