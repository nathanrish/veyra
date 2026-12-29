import type { DetailOp, Scene, Signs } from '@veyra/core';
import { same, type Op, type Step } from '@veyra/core/recipe';
import type { Item, Side } from '@veyra/core/versions';

/** Says in words what a step does and how two versions differ, and finds the values in it that an author can change. */

export interface StepField { /** The way to the value inside the step. */ at: (string | number)[]; label: string; value: number | string | boolean }
const AXES = ['X', 'Y', 'Z'] as const;
const VECTORS: Record<string, string> = { position: 'Position', rotation: 'Rotation', scale: 'Scale', target: 'Look at' };
const NAMES: Record<string, string> = {
  color: 'Colour', background: 'Background', fov: 'Lens', topSpeed: 'Top speed', widest: 'Opens to', seconds: 'Seconds', v: 'Value', start: 'Starts at', visible: 'Visible', loop: 'Loop',
};
/** Values that only name other things, or that nobody chose. */
const HIDDEN = new Set(['id', 'parent', 'asset', 'file', 'type', 'is', 'ease', 'node', 'camera', 'counter', 'timeline', 'event', 'action', 'property', 'part', 'opacity', 'mesh', 'lookAt', 'leaf', 'wheels', 'ground']);
const MOST_FIELDS = 12;

const nameOf = (key: string): string => NAMES[key] ?? `${key[0]!.toUpperCase()}${key.slice(1)}`;
const isPlain = (v: unknown): v is number | string | boolean => typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string';

/** The values inside something that a step adds. */
function within(value: unknown, at: (string | number)[], key: string): StepField[] {
  if (HIDDEN.has(key)) return [];
  if (isPlain(value)) return [{ at, label: nameOf(key), value }];
  if (Array.isArray(value)) {
    if (VECTORS[key]) return value.map((v: number, i) => ({ at: [...at, i], label: `${VECTORS[key]} ${AXES[i]}`, value: v }));
    return value.flatMap((v, i) => within(v, [...at, i], key));
  }
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => within(v, [...at, k], k));
}

export function fieldsOf(op: Op): StepField[] {
  if (op.do === 'change') {
    const fields = op.edits.flatMap(({ at, to }, i): StepField[] => {
      if (to === undefined) return [];
      const key = at.at(-1)!, group = at.at(-2) ?? '';
      if (VECTORS[group]) return [{ at: ['edits', i, 'to'], label: `${VECTORS[group]} ${AXES[Number(key)]}`, value: to as number }];
      // A new thing made of several has many values, so only show those of the first.
      if (at.length === 2 && at[0] === 'nodes' && op.edits.slice(0, i).some((e) => e.at.length === 2 && e.at[0] === 'nodes' && e.to)) return [];
      return within(to, ['edits', i, 'to'], at.length === 2 && !isPlain(to) ? 'item' : key.split('=')[0]!);
    });
    return fields.slice(0, MOST_FIELDS);
  }
  if (op.do === 'style') return [{ at: ['amount'], label: 'How much', value: op.amount }];
  if (op.do !== 'shape' && op.do !== 'engine') return [];
  const { work } = op;
  if (work.do === 'simplify') return [{ at: ['work', 'share'], label: 'Share', value: work.share }];
  if (work.do === 'cut') return (['position', 'rotation', 'scale'] as const).flatMap((group) => work.with[group].map((value, i) => ({ at: ['work', 'with', group, i], label: `${VECTORS[group]} ${AXES[i]}`, value })));
  if (work.do === 'look') return Object.entries(work.look).map(([key, value]) => ({ at: ['work', 'look', key], label: nameOf(key), value }));
  if (work.do === 'paint') return work.color ? [{ at: ['work', 'color'], label: 'Colour', value: work.color }] : [];
  if ('amount' in work) return [{ at: ['work', 'amount'], label: 'Amount', value: work.amount }];
  if (work.do !== 'move') return [];
  return [
    ...(work.by ?? []).map((value, i) => ({ at: ['work', 'by', i], label: `Move ${AXES[i]}`, value })),
    ...(work.turn ? [{ at: ['work', 'turn', 'degrees'], label: 'Degrees', value: work.turn.degrees }] : []),
    ...(work.size?.by ?? []).map((value, i) => ({ at: ['work', 'size', 'by', i], label: `Size ${AXES[i]}`, value })),
  ];
}

export function withField(op: Op, at: readonly (string | number)[], value: unknown): Op {
  const put = (inside: unknown, [head, ...rest]: readonly (string | number)[]): unknown => {
    if (head === undefined) return value;
    if (Array.isArray(inside)) return inside.map((v, i) => (i === head ? put(v, rest) : v));
    return { ...(inside as object), [head]: put((inside as Record<string, unknown>)[head], rest) };
  };
  return put(op, at) as Op;
}

const WAYS = [['right', 'left'], ['top', 'bottom'], ['front', 'back']] as const;
function partWords({ mode, all, faces, meet }: Signs): string {
  if (all) return 'everything';
  const many = mode === 'face' ? faces.length : meet?.length ?? 0;
  if (many > 1) return `${many} ${mode}s`;
  if (mode !== 'face') return `one ${mode}`;
  const out = faces[0]!.out, i = [0, 1, 2].reduce((best, a) => (Math.abs(out[a]!) > Math.abs(out[best]!) ? a : best), 0);
  return Math.abs(out[i]!) > 0.7 ? WAYS[i]![out[i]! > 0 ? 0 : 1] : 'one face';
}

const spotWords = ({ target: { mode, parts }, work }: DetailOp): string =>
  (!parts ? work.do === 'begin' || work.do === 'cut' || work.do === 'look' ? '' : 'everything' : parts.length > 1 ? `${parts.length} ${mode}s` : `one ${mode}`);

const short = (n: number): string => String(Math.round(n * 100) / 100);
/** The rest of the line after a step's name, such as "top, 0.4". */
export function detailOf({ op }: Step): string {
  if (op.do === 'shape' || op.do === 'engine') {
    const { work } = op;
    const how = work.do === 'cut' ? `${work.with.type === 'sphere' ? 'ball' : work.with.type}, ${work.with.scale.map(short).join(' × ')}` : work.do === 'simplify' ? `to ${Math.round(work.share * 100)}%` : work.do === 'look' ? work.look.color ?? '' : work.do === 'paint' ? work.color ?? ''
      : 'amount' in work ? short(Math.abs(work.amount))
        : work.do !== 'move' ? ''
          : [work.by && work.by.map((v, i) => (v ? `${AXES[i]} ${short(v)}` : '')).filter(Boolean).join(', '), work.turn && `${short(work.turn.degrees)}°`, work.size && work.size.by.map((v) => `${Math.round(v * 100)}%`).filter((v, i, all) => all.indexOf(v) === i).join(', ')].filter(Boolean).join(', ');
    return [op.do === 'engine' ? spotWords(op) : partWords(op.target), how].filter(Boolean).join(', ');
  }
  if (op.do === 'style') return `${Math.round(op.amount * 100)}%`;
  if (op.do !== 'change' || op.edits.some((e) => e.to !== undefined && !isPlain(e.to))) return '';
  return fieldsOf(op).slice(0, 3).map(({ label, value }) => (typeof value === 'number' ? `${label.replace(/^(Position|Rotation|Scale|Look at) /, '')} ${short(value)}` : typeof value === 'string' ? value.slice(0, 30) : '')).filter(Boolean).join(', ');
}

/** Whether a step has to do with an object: it changes it, or something that names it. */
export function isAbout({ op }: Step, id: string): boolean {
  if (op.do === 'start' || (op.do === 'style' && op.only === undefined)) return true;
  if (op.do === 'style') return op.only === id;
  if (op.do === 'shape' || op.do === 'engine') return op.node === id;
  if (op.do === 'remove') return op.id === id;
  if (op.do === 'copy') return op.id === id || Object.values(op.as).includes(id);
  const names = (value: unknown): boolean => value === id || (typeof value === 'object' && value !== null && Object.values(value).some(names));
  return op.edits.some(({ at, to }) => at.some((x) => x === id || x.startsWith(`${id}/`)) || names(to));
}

// Two versions

const ONCE: Record<string, string> = { name: 'Project name', background: 'Background', camera: 'Main camera', journey: 'Journey', page: 'Page', player: 'Player' };

const thingOfItem = (scene: Scene, { list, id }: Item): unknown =>
  (list === 'scene' ? scene[id as 'camera'] : list === 'interactions' ? undefined : scene[list].find((x) => x.id === id));

/** What something is called in the version that has it. */
export function nameOfItem(item: Item, here: Scene, there: Scene): string {
  const { list, id } = item;
  if (list === 'scene') return ONCE[id]!;
  if (list === 'interactions') return 'Reaction';
  const thing = (thingOfItem(here, item) ?? thingOfItem(there, item)) as { id: string; name?: string } | undefined;
  return thing?.name || id;
}

/** What one side of a question has, as far as it is not the same on the other. */
export function valuesOfItem(item: Item, side: Side, here: Scene, there: Scene): string {
  if (!item.in[side]) return 'Deleted';
  const [mine, other] = [side === 'here' ? here : there, side === 'here' ? there : here];
  const pairs = item.list === 'nodes' ? item.nodes.map((id) => [mine, other].map((s) => s.nodes.find((n) => n.id === id))) : [[thingOfItem(mine, item), thingOfItem(other, item)]];
  const words: string[] = [];
  for (const [a, b] of pairs) {
    if (!a || !b || same(a, b)) continue;
    if (isPlain(a)) { words.push(String(a)); continue; }
    const theirs = new Map(within(b, [], 'item').map((f) => [f.at.join('.'), f.value]));
    for (const { at, label, value } of within(a, [], 'item')) if (theirs.get(at.join('.')) !== value) words.push(`${label} ${typeof value === 'number' ? short(value) : value === true ? 'on' : value === false ? 'off' : value.slice(0, 30)}`);
    if (!same((a as { shape?: { mesh?: unknown } }).shape?.mesh, (b as { shape?: { mesh?: unknown } }).shape?.mesh)) words.push('another shape');
  }
  if (!words.length) return item.in.here && item.in.there ? 'Its own way' : 'Kept';
  return words.length > 3 ? `${words.slice(0, 3).join(', ')} and ${words.length - 3} more` : words.join(', ');
}
