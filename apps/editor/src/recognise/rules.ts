import type { KindName } from '@veyra/core';
import type { Lump, Outline, Piece, Thing, Vec3 } from './outline.ts';

/** Tells what a model is from its names and shapes. Every rule needs both, unless only one of the two can be had. */

/** Something in the model that is to move or work by itself: a thing, or some of the loose pieces of one. */
export interface Part {
  place: number;
  /** A triangle of each loose piece, when it is not all of the thing. */
  pieces?: number[];
  /** For a leaf, the side it hangs on. */
  hinge?: Side;
  /** For something that spins, the line it spins around. */
  axle?: 'x' | 'y' | 'z';
}
type Side = 'left' | 'right';

export interface Guess {
  is: KindName;
  /** Sure enough to do it at once. */
  sure: boolean;
  /** What gave it away, as a sentence. */
  why: string;
  /** What moves. Empty when that is all of it. */
  parts: Part[];
  /** These two for when all of it moves. */
  hinge?: Side;
  axle?: 'x' | 'y' | 'z';
  front?: 'front' | 'back' | 'left' | 'right';
  /** Where the light comes from. */
  bulb?: Vec3;
}

/** The words of a name in small letters: "Door_LeafL2" is door, leaf, l. Several of something count as one of it. */
export function wordsOf(name: string): string[] {
  return name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') && !/(ss|us|is|lens)$/.test(w) ? w.slice(0, -1) : w));
}
const list = (words: string): ReadonlySet<string> => new Set(words.split(' '));
const some = (words: readonly string[], of: ReadonlySet<string>): string | undefined => words.find((w) => of.has(w));

/** A thing or a group, with everything inside it. */
interface Body extends Lump {
  place: number;
  parent: number | null;
  at: Vec3;
  name: string;
  words: string[];
  inside: Thing[];
}

type Axis = 0 | 1 | 2;
const AXES = ['x', 'y', 'z'] as const;
const sizeOf = ({ min, max }: Lump): Vec3 => [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
const middleOf = ({ min, max }: Lump): Vec3 => [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];

function around(lumps: readonly Lump[]): Lump {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const l of lumps) for (const a of [0, 1, 2] as const) { min[a] = Math.min(min[a], l.min[a]); max[a] = Math.max(max[a], l.max[a]); }
  const whole: Lump = { min, max, triangles: lumps.reduce((sum, l) => sum + l.triangles, 0), reach: [0, 0, 0], far: 0 };
  const middle = middleOf(whole);
  // At most this far: exact for one thing, and for others that share its middle.
  for (const l of lumps) {
    const off = middleOf(l).map((v, a) => v - middle[a]!);
    for (const a of [0, 1, 2] as const) whole.reach[a] = Math.max(whole.reach[a], l.reach[a] + Math.hypot(...off.filter((_, b) => b !== a)));
    whole.far = Math.max(whole.far, l.far + Math.hypot(...off));
  }
  return whole;
}

/** The direction in which it is thinnest, and how thin that is beside the next one. */
function flatness(lump: Lump): { through: Axis; ratio: number } {
  const size = sizeOf(lump), order = ([0, 1, 2] as Axis[]).sort((a, b) => size[a] - size[b]);
  return { through: order[0]!, ratio: size[order[0]!] / (size[order[1]!] || 1) };
}
/** Whether it looks round to someone looking along an axis. */
function isRound(lump: Lump, axis: Axis, slack = 0.12): boolean {
  const [a, b] = sizeOf(lump).filter((_, i) => i !== axis) as [number, number];
  const wide = Math.max(a, b);
  return wide > 0 && Math.min(a, b) / wide > 1 - slack && lump.reach[axis] / (wide / 2) < 1 + slack;
}

class Model {
  readonly file: string[];
  /** The word that says what it is, rather than what it is like: the last one, or the one before "with". */
  readonly head: string;
  readonly bodies: Body[] = [];
  readonly whole: Lump;
  readonly size: Vec3;

  readonly outline: Outline;

  constructor(outline: Outline, named: boolean) {
    this.outline = outline;
    this.file = named ? wordsOf(outline.file) : [];
    const until = this.file.findIndex((w) => w === 'with' || w === 'on' || w === 'in' || w === 'for' || w === 'and');
    const plain = (until > 0 ? this.file.slice(0, until) : this.file).filter((w) => w.length > 1 && !EMPTY.has(w));
    this.head = plain.at(-1) ?? '';
    this.whole = around(outline.things);
    this.size = sizeOf(this.whole);
    const inside = new Map<number, Thing[]>(), above = new Map([...outline.groups, ...outline.things].map((n) => [n.place, n.parent]));
    for (const thing of outline.things) for (let at: number | null | undefined = thing.place; at != null; at = above.get(at)) inside.set(at, [...(inside.get(at) ?? []), thing]);
    for (const n of [...outline.groups, ...outline.things]) {
      const things = inside.get(n.place);
      if (!things) continue;
      const mesh = 'mesh' in n ? (n as Thing).mesh : '';
      const lump = things.length === 1 ? things[0]! : around(things);
      this.bodies.push({ ...lump, place: n.place, parent: n.parent, at: n.at, name: n.name || mesh, words: wordsOf(n.name || mesh), inside: things });
    }
    // The name of the file is often the name of its first thing too, which says nothing new.
    if (named) for (const b of this.bodies) if (this.isAll(b) && b.words.join() !== '') for (const w of b.words) if (!this.file.includes(w) && !EMPTY.has(w)) this.file.push(w);
  }

  isAll(b: Body): boolean { return b.inside.length === this.outline.things.length; }
  above(b: Body): Body[] { const all: Body[] = []; for (let at = b.parent; at !== null;) { const up = this.bodies.find((x) => x.place === at); if (!up) break; all.push(up); at = up.parent; } return all; }

  /** The parts called one of these words, and none of the others. Of two inside each other, the outer one, less any that are all of the model. */
  parts(of: ReadonlySet<string>, not: ReadonlySet<string>): Body[] {
    const all = this.bodies.filter((b) => !this.isAll(b) && some(b.words, of) && !some(b.words, not));
    return all.filter((b) => !this.above(b).some((up) => all.includes(up)));
  }
}

const EMPTY = list('mesh group node object root scene model prop base default low poly lowpoly voxel voxels a b c d e f g h i j k l m n x y z lod style new old small medium large big mini clone body');
const BITS = list('handle knob frame jamb hinge bell mat mount trim latch lock step sill lintel bolt bar track rail stop stopper pull grip number light lamp sign man way wall post holder guard cover skirt panel hub axle arch well fender housing motor shaft base stand support bracket');
const less = (from: ReadonlySet<string>, ...words: string[]) => new Set([...from].filter((w) => !words.includes(w)));
const quote = (b: Body) => `“${b.name}”`;
const its = (all: Body[]) => (all.length === 1 ? quote(all[0]!) : `${all.slice(0, 3).map(quote).join(', ')}${all.length > 3 ? ` and ${all.length - 3} more` : ''}`);

// Doors

const DOOR = list('door gate leaf'), LEAF = list('leaf'), NOT_LEAF = less(BITS, 'bar', 'panel');
/** Things that have "door" in their name and are none. */
const NO_DOOR = list('mat doormat doorman bell doorbell man wreath canopy keeper guard frame tree plant leaf doorway archway torii tower slalom sign lintel arch decal chair tile knob handle house car truck van bus');

function doors(m: Model): Guess[] {
  const swings = (b: Lump, slack: number) => { const { through, ratio } = flatness(b), [, tall] = sizeOf(b); return through !== 1 && ratio < slack && tall > 0.12 * m.size[1]; };
  let leaves = m.parts(DOOR, NOT_LEAF);
  // A group called "door" may hold the frame as well as the leaf, or two leaves.
  leaves = leaves.flatMap((b) => {
    const inner = m.bodies.filter((x) => x !== b && m.above(x).includes(b) && some(x.words, DOOR) && !some(x.words, NOT_LEAF)).filter((x, _, all) => !m.above(x).some((up) => all.includes(up)));
    // A leaf and its window, one in front of the other, swing together.
    const wide: Axis = sizeOf(b)[0] >= sizeOf(b)[2] ? 0 : 2;
    const covers = (x: Body, y: Body) => ([wide, 1] as const).every((a) => Math.min(x.max[a], y.max[a]) - Math.max(x.min[a], y.min[a]) > 0.5 * Math.min(sizeOf(x)[a], sizeOf(y)[a]));
    if (inner.some((x, i) => inner.slice(i + 1).some((y) => covers(x, y)))) return [b];
    return inner.length > 1 || (inner.length && some(inner[0]!.words, LEAF)) ? inner : [b];
  });
  // Leaves grow on trees as well.
  const plant = !m.bodies.some((b) => b.words.includes('door') || b.words.includes('gate')) && !m.file.some((w) => w === 'door' || w === 'gate');
  if (plant) leaves = [];
  const good = leaves.filter((b) => swings(b, 0.62));
  if (good.length && good.length <= 8) {
    const sure = good.every((b) => swings(b, 0.4)) && good.length <= 4;
    return [{ is: 'door', sure, why: good.length === 1 ? `Its part ${its(good)} is flat and upright, like a door.` : `Its parts ${its(good)} are flat and upright, like doors.`, parts: good.map((b) => ({ place: b.place, hinge: hingeOf(b) })) }];
  }
  const word = m.head === 'door' || m.head === 'gate' || (m.head === 'leaf' && m.file.includes('door'));
  if (word && !m.file.some((w) => NO_DOOR.has(w) && w !== m.head) && swings(m.whole, 0.45)) {
    const whole = m.bodies.find((b) => m.isAll(b)), hinge = hingeOf(whole ?? { ...m.whole, at: middleOf(m.whole), inside: m.outline.things });
    return [{ is: 'door', sure: (m.outline.things.length === 1 || m.head === 'leaf') && flatness(m.whole).ratio < 0.3, why: `It is called “${m.outline.file}”, and it is flat and upright.`, parts: leafIn(m).map((p) => ({ ...p, hinge })), hinge }];
  }
  return [];
}

/** The leaf among the loose pieces of a door in one mesh: what stands inside the others, and is most of the opening. */
function leafIn(m: Model): Part[] {
  const [thing] = m.outline.things;
  if (m.outline.things.length !== 1 || !thing!.pieces || thing!.pieces.length < 2) return [];
  const pieces = thing!.pieces, wide: Axis = m.size[0] >= m.size[2] ? 0 : 2;
  const within = (p: Lump, by: Lump, slack: number) => [wide, 1].every((a) => p.min[a]! > by.min[a]! - slack && p.max[a]! < by.max[a]! + slack);
  const leaf = pieces.filter((p) => { const s = sizeOf(p); return s[wide] > 0.35 * m.size[wide] && s[wide] < 0.97 * m.size[wide] && s[1] > 0.55 * m.size[1] && p.min[wide] > m.whole.min[wide] + 0.01 * m.size[wide] && p.max[wide] < m.whole.max[wide] - 0.01 * m.size[wide]; })
    .sort((a, b) => b.far - a.far)[0];
  if (!leaf) return [];
  return [{ place: thing!.place, pieces: pieces.filter((p) => p === leaf || within(p, leaf, 1e-4)).map((p) => p.first) }];
}

/** Hinges are where the leaf turns in the file, or else across from the handle. */
function hingeOf(b: Lump & { at: Vec3; inside: Thing[] }): Side {
  const size = sizeOf(b), wide: Axis = size[0] >= size[2] ? 0 : 2, middle = middleOf(b);
  // Facing the X axis, its left is towards +Z.
  const side = (off: number): Side => ((wide === 0 ? off < 0 : off > 0) ? 'left' : 'right');
  const off = b.at[wide] - middle[wide];
  if (Math.abs(off) > 0.35 * size[wide] && Math.abs(off) < 0.65 * size[wide]) return side(off);
  const pieces = b.inside.flatMap((t) => (t.pieces ?? []) as Lump[]).concat(b.inside);
  const deep: Axis = wide === 0 ? 2 : 0;
  const small = pieces.filter((p) => { const s = sizeOf(p), at = middleOf(p); return s[wide] < 0.25 * size[wide] && s[1] < 0.3 * size[1] && Math.abs(at[wide] - middle[wide]) > 0.25 * size[wide] && Math.abs(at[1] - middle[1]) < 0.25 * size[1]; });
  const handle = small.sort((p, q) => Math.max(q.max[deep] - middle[deep], middle[deep] - q.min[deep]) - Math.max(p.max[deep] - middle[deep], middle[deep] - p.min[deep]))[0];
  return handle ? side(middle[wide] - middleOf(handle)[wide]) : 'left';
}

// Drawers

const DRAWER = list('drawer'), CHEST = list('drawer dresser nightstand sideboard'), NOT_DRAWER = list('handle knob pull face label content');

function drawers(m: Model): Guess[] {
  const found = m.parts(DRAWER, NOT_DRAWER).filter((b) => { const s = sizeOf(b); return s[1] < 1.2 * Math.max(s[0], s[2]) && s[0] < 1.01 * m.size[0]; });
  if (found.length && found.length <= 12) {
    return [{ is: 'drawer', sure: found.every((b) => sizeOf(b)[1] < 0.95 * m.size[1]), why: `It has ${found.length === 1 ? 'a part' : `${found.length} parts`} called ${its(found)}.`, parts: found.map(({ place }) => ({ place })), front: frontOf(m, found) }];
  }
  const word = some(m.file, CHEST);
  if (!word || some(m.file, list('lamp handle knob'))) return [];
  const fronts = slabs(m);
  if (!fronts.length) return [];
  return [{ is: 'drawer', sure: false, why: `It is called “${m.outline.file}”, and ${fronts.length === 1 ? 'a loose piece looks like the front of a drawer' : `${fronts.length} loose pieces look like the fronts of drawers`}.`, parts: fronts, front: 'front' }];
}

/** Flat pieces on the front of a chest in one mesh, each with the handle that is on it. */
function slabs(m: Model): Part[] {
  const [, tall] = m.size, parts: Part[] = [];
  for (const thing of m.outline.things) {
    const pieces = thing.pieces ?? [];
    const fronts = pieces.filter((p) => { const s = sizeOf(p); return s[0] > 0.25 * m.size[0] && s[0] < 0.99 * m.size[0] && s[1] > 0.06 * tall && s[1] < 0.6 * tall && s[0] > s[1] && p.max[2] > m.whole.max[2] - 0.18 * m.size[2] && p.min[1] > m.whole.min[1] + 0.02 * tall && p.max[1] < m.whole.max[1] - 0.01 * tall; });
    for (const f of fronts) {
      const on = pieces.filter((p) => p !== f && !fronts.includes(p) && p.min[0] >= f.min[0] - 1e-3 && p.max[0] <= f.max[0] + 1e-3 && p.min[1] >= f.min[1] - 1e-3 && p.max[1] <= f.max[1] + 1e-3);
      parts.push({ place: thing.place, pieces: [f, ...on].map((p) => p.first) });
    }
  }
  return parts.length <= 12 ? parts : [];
}

/** The side where drawers come furthest out. */
function frontOf(m: Model, found: readonly Lump[]): 'front' | 'back' | 'left' | 'right' {
  const all = around(found), rest = around(m.outline.things.filter((t) => !found.some((f) => 'inside' in f && (f as Body).inside.includes(t))));
  if (rest.min[0] === Infinity) return 'front';
  const out = { front: all.max[2] - rest.max[2] + 0.02 * m.size[2], back: rest.min[2] - all.min[2], left: rest.min[0] - all.min[0], right: all.max[0] - rest.max[0] } as const;
  return (Object.keys(out) as (keyof typeof out)[]).reduce((a, b) => (out[b] > out[a] ? b : a));
}

// Cars

const WHEEL = list('wheel tyre tire'), NOT_WHEEL = list('steering steer well arch mount fender axle spare hub house cover bearer handle barrow chair spoke guard brake box base');
const CAR = list('car truck van bus taxi suv sedan coupe pickup hatchback tractor jeep kart ambulance firetruck minivan cruiser limousine crossover racer buggy lorry convertible dumper crane loader digger telehandler roadster camper hauler cab hearse');
/** They roll, but nobody drives them. */
const NO_CAR = list('chair wheelchair cart trolley barrow wheelbarrow bin suitcase bed locomotive train railbus tender carriage skateboard skate trailer desk stool extinguisher hoop dolly pram stroller gurney stretcher scooter bike bicycle motorcycle moped cannon catapult toy plane aircraft jet railcar tram mower case box table bench rack crate hand dewar ladder shopping luggage plough plow glider airplane trunk roller buckboard goods hopper brake');

function cars(m: Model): Guess[] {
  const rolls = (p: Lump) => { const [wide, tall] = sizeOf(p); return isRound(p, 0, 0.2) && wide < 0.95 * tall && tall < 0.6 * Math.max(m.size[1], m.size[2]) && p.min[1] < m.whole.min[1] + 0.15 * m.size[1]; };
  const named = m.parts(WHEEL, NOT_WHEEL).filter(rolls);
  const word = some(m.file, CAR) ?? (m.file.includes('station') && m.file.includes('wagon') ? 'wagon' : undefined), not = some(m.file, NO_CAR) ?? (m.bodies.some((b) => some(b.words, list('chair handlebar seatpost'))) ? 'chair' : undefined);
  const stands = (all: readonly Lump[]) => all.length >= 4 && all.length <= 8 && paired(m, all) && m.size[2] > 1.1 * m.size[0];
  if (named.length >= 3) {
    // Cars are driven towards +Z.
    const front = named.filter((b) => some(b.words, list('front fl fr'))), rear = named.filter((b) => some(b.words, list('back rear rl rr bl br')));
    const backwards = front.length > 0 && rear.length > 0 && middleOf(around(front))[2] < middleOf(around(rear))[2];
    const good = stands(named), sure = good && !backwards && !not && (!!word || (m.size[2] > 1.5 * m.size[0] && !m.file.length));
    if (named.length <= 8 && !(not && !word) && (good || word)) return [{ is: 'car', sure, why: `It has ${named.length} round parts called ${its(named)}, in pairs near the ground.`, parts: named.map(({ place }) => ({ place })) }];
    return [];
  }
  if (not && !word) return [];
  for (const thing of m.outline.things) {
    const wheels = looseWheels(m, thing);
    if (!wheels.length) continue;
    return [{ is: 'car', sure: !!word && !not, why: `${wheels.length} loose pieces are round and stand in pairs near the ground, like wheels.`, parts: wheels.map((all) => ({ place: thing.place, pieces: all.map((p) => p.first) })) }];
  }
  return [];
}

/** Whether half of them stand on either side, across from each other, at two places or more. */
function paired(m: Model, all: readonly Lump[]): boolean {
  const middle = middleOf(m.whole)[0], at = all.map(middleOf), rows = new Set<number>();
  const near = 0.06 * m.size[2];
  for (const a of at) {
    if (!at.some((b) => (a[0] - middle) * (b[0] - middle) < 0 && Math.abs(a[2] - b[2]) < near && Math.abs(a[1] - b[1]) < near)) return false;
    rows.add(Math.round(a[2] / near / 2));
  }
  return rows.size >= 2;
}

function looseWheels(m: Model, { pieces }: Thing): Piece[][] {
  if (!pieces || pieces.length < 5 || m.size[2] < 1.1 * m.size[0]) return [];
  const round = pieces.filter((p) => { const [wide, tall] = sizeOf(p); return isRound(p, 0, 0.1) && wide < tall && tall > 0.08 * m.size[2] && tall < 0.45 * m.size[2] && p.min[1] < m.whole.min[1] + 0.06 * m.size[1]; });
  const wheels: Piece[] = [];
  for (const p of round) if (!wheels.some((w) => Math.hypot(...middleOf(w).map((v, a) => v - middleOf(p)[a]!)) < 0.5 * sizeOf(p)[1])) wheels.push(p); // The largest come first, so what is left out is inside another.
  if (wheels.length < 4 || wheels.length > 8 || !paired(m, wheels)) return [];
  const tall = sizeOf(wheels[0]!)[1];
  if (wheels.some((w) => sizeOf(w)[1] < 0.6 * tall)) return [];
  return wheels.map((w) => pieces.filter((p) => p === w || ([0, 1, 2] as const).every((a) => p.min[a] >= w.min[a] - (a ? 1e-3 : 0.3 * tall) && p.max[a] <= w.max[a] + (a ? 1e-3 : 0.3 * tall)) && isRound(p, 0, 0.25)));
}

// Fans

const BLADES = list('rotor propeller prop impeller fan turbine windwheel'), NOT_BLADES = list('mount hub base motor housing guard tail grass spare cage frame cover shaft pole body stand');
const MILL = list('windmill mill fan turbine helicopter propeller pinwheel rotor drone quadcopter');

function fans(m: Model): Guess[] {
  const context = some(m.file, MILL);
  const wheels = context ? m.parts(new Set([...BLADES, 'blade', 'sail', 'vane', 'wheel', 'pinwheel']), NOT_BLADES) : m.parts(BLADES, NOT_BLADES);
  const spins = wheels.flatMap((b) => {
    const { through, ratio } = flatness(b), across = sizeOf(b).filter((_, a) => a !== through) as [number, number];
    const square = Math.min(...across) / Math.max(...across);
    return ratio < 0.45 && square > 0.6 && some(m.file, list('sword knife axe boat ship seagrass grass plant sea mower saw')) === undefined ? [{ b, through, square }] : [];
  });
  if (spins.length && spins.length <= 8) {
    return [{ is: 'fan', sure: spins.every((s) => s.square > 0.8 || context), why: `Its part${spins.length > 1 ? 's' : ''} ${its(spins.map((s) => s.b))} ${spins.length > 1 ? 'are' : 'is'} flat and about as wide as high, like ${spins.length > 1 ? 'things that spin' : 'blades'}.`, parts: spins.map((s) => ({ place: s.b.place, axle: AXES[s.through] })) }];
  }
  if ((m.head === 'fan' || m.head === 'pinwheel' || m.head === 'propeller') && !m.file.includes('sea') && !m.file.includes('hand')) {
    const { through } = flatness(m.whole);
    return [{ is: 'fan', sure: false, why: `It is called “${m.outline.file}”, but its blades are not a part of their own.`, parts: [], axle: AXES[through]! }];
  }
  return [];
}

// Balls

const BALL = list('ball marble football basketball soccerball beachball baseball cannonball snowball volleyball bauble sphere orb globe pearl bowlingball');

function balls(m: Model): Guess[] {
  const [a, b, c] = [...m.size].sort((x, y) => x - y) as Vec3;
  const main = m.outline.things.flatMap((t) => (t.pieces ?? [t]) as Lump[]).sort((x, y) => y.far - x.far)[0];
  if (!main || a / c < 0.9 || b / c < 0.9) return [];
  const round = main.far / (Math.max(...sizeOf(main)) / 2);
  if (round > 1.12 || Math.max(...sizeOf(main)) < 0.9 * c) return [];
  const word = some(m.file, BALL);
  if (m.file.length && !word) return [];
  return [{ is: 'ball', sure: !!word && !some(m.file, list('lamp light cap sign display pit gown hot web weaver')), why: word ? `It is round every way, and called “${m.outline.file}”.` : 'It is round every way.', parts: [] }];
}

// Lamps

const LAMP = list('lamp lantern chandelier sconce torch streetlight streetlamp lamppost candle candelabra brazier floodlight');
const NO_LAMP = list('lighthouse coral ginger jack holder kid keeper man person character snuffer sign switch gizmo stick jelly shark fish');
const BULB = list('bulb flame shade globe lamp glass glow light lantern lens candle fire bowl');

function lamps(m: Model): Guess[] {
  if (some(m.file, NO_LAMP)) return [];
  const word = some(m.file, LAMP), glows = m.outline.things.filter((t) => t.materials.some((x) => x.glows));
  const light = m.file.includes('light');
  const named = m.parts(BULB, list('post pole switch cord base bracket stand traffic holder arm'));
  if (!word && !(light && (glows.length || named.length)) && !(!m.file.length && glows.length && named.length)) return [];
  const main = word && (LAMP.has(m.head) || /^(post|pole|stake|stand|bracket|tower|cluster|mast|hanging|ceiling|floor|table|headphone)$/.test(m.head));
  const bulbs: Lump[] = glows.length ? glows : named.length ? named : [];
  const lit = bulbs.length ? middleOf(around(bulbs)) : null, middle = middleOf(m.whole);
  // Without a bulb to be seen, high up in it.
  const bulb: Vec3 = lit ?? [middle[0], m.whole.min[1] + 0.8 * m.size[1], middle[2]];
  return [{ is: 'lamp', sure: !!main, why: `${m.file.length ? `It is called “${m.outline.file}”` : `It has a part called ${its(named)}`}${glows.length ? ', and a part of it glows' : ''}.`, parts: [], bulb }];
}

// Switches

const LEVER = list('lever rocker toggle button plunger thumb');

function switches(m: Model): Guess[] {
  const wall = m.file.includes('switch') && !some(m.file, list('network ethernet game nintendo railway track rail'));
  const word = wall || m.head === 'lever' || m.head === 'button' || (m.file.includes('push') && m.file.includes('button'));
  const levers = m.parts(LEVER, list('mount base housing frame bracket brake clutch'));
  if (!word || some(m.file, list('shirt coat lost'))) return [];
  const [lever] = levers.sort((a, b) => b.far - a.far);
  return [{ is: 'switch', sure: !!lever, why: `It is called “${m.outline.file}”${lever ? `, and its part ${quote(lever)} moves` : ''}.`, parts: lever ? [{ place: lever.place }] : [] }];
}

// Cloth

const CLOTH = list('curtain cloth drape flag banner tapestry noren sheet fabric towel pennant blanket sail');
const NO_CLOTH = list('wall tile stack folded paper metal bed table roll pole rail rod cord tieback character music ice kid run stand beach bin boat ship card spread mill windmill flagstone');

function cloths(m: Model): Guess[] {
  const hangs = (b: Lump) => { const { through, ratio } = flatness(b), s = sizeOf(b); return through !== 1 && ratio < 0.35 && s[1] > 0.4 * Math.max(s[0], s[2]); };
  const curtain = some(m.file, list('curtain noren drape'));
  const parts = m.parts(curtain ? new Set([...CLOTH, 'panel']) : CLOTH, NO_CLOTH).filter(hangs);
  if (some(m.file, list('ship boat windmill mill cobweb plane screen bed'))) return [];
  if (parts.length && parts.length <= 6) return [{ is: 'cloth', sure: true, why: `Its part${parts.length > 1 ? 's' : ''} ${its(parts)} hang${parts.length > 1 ? '' : 's'} down and ${parts.length > 1 ? 'are' : 'is'} thin.`, parts: parts.map(({ place }) => ({ place })) }];
  const word = some(m.file, CLOTH);
  if (word && hangs(m.whole) && !some(m.file, less(NO_CLOTH, 'pole', 'rail', 'wall', 'rod'))) return [{ is: 'cloth', sure: word === 'curtain' || word === m.head, why: `It is called “${m.outline.file}”, and it hangs down and is thin.`, parts: [] }];
  return [];
}

// Glass

const GLASS = list('glass pane window glazing windowpane glas');
/** Things to read in the air, which are often called glass. */
const SIGNS = list('bubble toast menu dialog card row nameplate keyboard tray grid dock tooltip panelui keypad list notification hologram');
const NOT_CLEAR = list('water smoke beam glow shadow flame ghost crystal light ray steam mist fire ice slime liquid puddle bubble decal gem lens');

function glasses(m: Model): Guess[] {
  if (some(m.file, SIGNS)) return [];
  const panes = m.outline.things.filter((t) => t.materials.length > 0 && t.materials.every((x) => x.clear) && !some([...wordsOf(t.name), ...wordsOf(t.mesh), ...t.materials.flatMap((x) => wordsOf(x.name))], NOT_CLEAR));
  const flat = panes.filter((t) => { const { through, ratio } = flatness(t); return through !== 1 && ratio < 0.2; });
  const word = some(m.file, GLASS), told = (t: Thing) => some([...wordsOf(t.name), ...wordsOf(t.mesh), ...t.materials.flatMap((x) => wordsOf(x.name))], GLASS);
  const bodies = (all: Thing[]) => all.map((t) => m.bodies.find((b) => b.place === t.place)!);
  const large = flat.filter((t) => t.far > 0.25 * m.whole.far);
  if (large.length && large.length <= 8) {
    const good = large.filter((t) => told(t) || word);
    return [{ is: 'glass', sure: good.length === large.length && good.length > 0, why: `Its part${large.length > 1 ? 's' : ''} ${its(bodies(large))} can be seen through and ${large.length > 1 ? 'are' : 'is'} flat.`, parts: large.map(({ place }) => ({ place })) }];
  }
  const named = m.parts(list('glass pane glazing windowpane'), list('frame holder shelf door')).filter((b) => flatness(b).ratio < 0.3 && flatness(b).through !== 1);
  if (named.length && named.length <= 8) return [{ is: 'glass', sure: false, why: `Its part${named.length > 1 ? 's' : ''} ${its(named)} ${named.length > 1 ? 'are' : 'is'} flat, and called glass.`, parts: named.map(({ place }) => ({ place })) }];
  const clear = panes.filter((t) => t.far > 0.4 * m.whole.far);
  if (clear.length && clear.length <= 3 && (word || some(m.file, list('tank aquarium bottle jar vase vitrine display case greenhouse terrarium')))) return [{ is: 'glass', sure: false, why: `Its part${clear.length > 1 ? 's' : ''} ${its(bodies(clear))} can be seen through.`, parts: clear.map(({ place }) => ({ place })) }];
  return [];
}

// Characters

function characters(m: Model): Guess[] {
  const { bones, clips } = m.outline;
  if (bones.length < 4) return [];
  const words = new Set(bones.flatMap(wordsOf)), moves = clips.filter((c) => some(wordsOf(c), list('walk run idle walking running sprint gallop trot fly flying swim crawl hop')));
  const limbs = some([...words], list('leg foot thigh shin hip knee paw arm hand spine head torso pelvi pelvis'));
  if (!moves.length) return limbs ? [{ is: 'character', sure: false, why: 'It has a skeleton, but no clip of it walking.', parts: [] }] : [];
  return [{ is: 'character', sure: !!limbs, why: `It has a skeleton, and a clip called “${moves[0]!.split('|').at(-1)}”.`, parts: [] }];
}

const RULES: Record<KindName, (m: Model) => Guess[]> = { character: characters, car: cars, drawer: drawers, switch: switches, fan: fans, lamp: lamps, door: doors, cloth: cloths, glass: glasses, ball: balls };

/** What a model could be, the likeliest first. Without its names, only the shapes and the names inside it speak. */
export function recognise(outline: Outline, named = true): Guess[] {
  if (!outline.things.length) return [];
  const m = new Model(outline, named);
  const all = Object.values(RULES).flatMap((rule) => rule(m));
  // A wardrobe may have a drawer, and a chest of drawers a door.
  const door = all.findIndex((g) => g.is === 'door' && g.sure), drawer = all.findIndex((g) => g.is === 'drawer' && g.sure);
  if (door > drawer && drawer >= 0 && all[door]!.parts.length >= all[drawer]!.parts.length) all.splice(drawer, 0, ...all.splice(door, 1));
  return [...all.filter((g) => g.sure), ...all.filter((g) => !g.sure)];
}

/** The best that can be made of a model that somebody says is one of these, or in words why it is not to be done. */
export function asKind(outline: Outline, is: KindName): Guess | string {
  const m = new Model(outline, true), [found] = RULES[is](m);
  if (found) return found;
  const all: Guess = { is, sure: false, why: 'You chose this.', parts: [] };
  const whole = m.bodies.find((b) => m.isAll(b));
  switch (is) {
    case 'car': return outline.packed ? 'Its shape is packed in a way that Veyra cannot take apart, so its wheels cannot turn.' : 'Its wheels are not pieces of their own, so they could not be found. If you can see them, press “Choose the wheels”.';
    case 'character': return outline.bones.length ? all : 'It has no skeleton, so it cannot walk.';
    case 'door': return { ...all, hinge: hingeOf(whole ?? { ...m.whole, at: middleOf(m.whole), inside: outline.things }) };
    case 'fan': return { ...all, axle: AXES[flatness(m.whole).through]! };
    case 'lamp': { const [x, , z] = middleOf(m.whole); return { ...all, bulb: [x, m.whole.min[1] + 0.8 * m.size[1], z] }; }
    default: return all;
  }
}

/**
 * The same thing, but with the part that somebody has pressed. Of a car, one wheel stands for all that are like it.
 * Of what there can be several of, like drawers, one is added, or taken away when it was there already.
 */
export function withPart(outline: Outline, guess: Guess, place: number, first: number | null): Guess | string {
  const m = new Model(outline, true), thing = outline.things.find((t) => t.place === place);
  if (!thing) return 'Nothing of the model is there.';
  const piece = thing.pieces && thing.loose > 1 && first !== null ? thing.pieces.find((p) => p.first === first) : undefined;
  const alone = m.isAll(m.bodies.find((b) => b.place === place)!);
  const why = 'You chose the part.', { is } = guess;
  if (is === 'lamp') return { ...guess, why, bulb: middleOf(piece ?? thing) };
  if (is === 'ball' || is === 'character') return guess;
  if (alone && !piece) return 'It is all one piece, so nothing in it can move by itself.';
  const part: Part & { lump: Lump & { at: Vec3; inside: Thing[] } } = alone
    ? { place, pieces: near(thing, piece!).map((p) => p.first), lump: { ...piece!, at: middleOf(piece!), inside: [{ ...thing, ...piece!, pieces: near(thing, piece!) }] } }
    : (() => { const b = outer(m, place); return { place: b.place, lump: b }; })();
  const { lump, ...own } = part;
  const extra: Part = is === 'door' ? { ...own, hinge: hingeOf(lump) } : is === 'fan' ? { ...own, axle: AXES[flatness(lump).through]! } : own;
  if (is === 'car') {
    const wheels = alone ? alikePieces(m, thing, piece!).map((p): Part => ({ place, pieces: near(thing, p).map((x) => x.first) }))
      : m.bodies.filter((b) => alike(b, lump) && !m.above(b).some((up) => alike(up, lump))).map((b): Part => ({ place: b.place }));
    return wheels.length >= 3 && wheels.length <= 8 ? { ...guess, why, parts: wheels } : `A car needs at least 3 wheels of the same size, and ${wheels.length === 1 ? 'only this one was' : `${wheels.length} were`} found.`;
  }
  if (is !== 'switch') {
    const same = (p: Part) => p.place === own.place && (p.pieces?.[0] ?? -1) === (own.pieces?.[0] ?? -1);
    const parts = guess.parts.some(same) ? guess.parts.filter((p) => !same(p)) : [...guess.parts, extra];
    return parts.length ? { ...guess, why: parts.length > 1 ? 'You chose the parts.' : why, parts } : 'One of them has to stay.';
  }
  return { ...guess, why, parts: [extra] };
}

const like = (a: number, b: number) => Math.abs(a - b) <= 0.06 * Math.max(a, b);
/** The same size, at the same height. */
function alike(a: Lump, b: Lump): boolean {
  const s = sizeOf(a), t = sizeOf(b);
  return s.every((v, i) => like(v, t[i]!)) && Math.abs(middleOf(a)[1] - middleOf(b)[1]) < 0.2 * t[1];
}
const alikePieces = (m: Model, thing: Thing, piece: Piece): Piece[] => (thing.pieces ?? []).filter((p) => p === piece || (alike(p, piece) && p.triangles === piece.triangles) || (alike(p, piece) && isRound(piece, 0) && isRound(p, 0))).slice(0, m.outline.things.length + 16);
/** A loose piece with those that lie on it or in it, like a handle or a hub. */
function near(thing: Thing, piece: Piece): Piece[] {
  const slack = 0.02 * piece.far;
  const through = flatness(piece).through;
  return [piece, ...thing.pieces!.filter((p) => p !== piece && p.far < piece.far && ([0, 1, 2] as const).every((a) => { const off = a === through ? 0.35 * piece.far : slack; return p.min[a] >= piece.min[a] - off && p.max[a] <= piece.max[a] + off; }))];
}
/** The largest group around a thing that is hardly larger than it: a leaf together with its handle. */
function outer(m: Model, place: number): Body {
  const own = m.bodies.find((b) => b.place === place)!;
  return m.above(own).filter((b) => !m.isAll(b) && b.far < 1.25 * own.far).at(-1) ?? own;
}
