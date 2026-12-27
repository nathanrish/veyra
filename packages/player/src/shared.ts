import { Box3, BoxHelper, CanvasTexture, Euler, MathUtils, Object3D, Quaternion, Sprite, SpriteMaterial, SRGBColorSpace, Vector3 } from 'three';
import type { Playback, Scene, SceneNode } from '@veyra/core';
import { figureOf, isOfRoom, type Stand } from '@veyra/core/room';
import { place, turn, UP } from './space.ts';
import type { Offer, Upright } from './things.ts';
import type { SceneView } from './view.ts';

/** One world in several browsers: how the author's browser tells how everything stands, and how a guest's shows it. */

/** Where something is inside what it belongs to, how it is turned and sized, and whether it can be seen. */
export type Told = [x: number, y: number, z: number, a: number, b: number, c: number, d: number, sx: number, sy: number, sz: number, seen: 0 | 1];
export interface World {
  /** Only what is not where the scene puts it, or has changed since it was last told. */
  moved: Record<string, Told>;
  /** Animations: where each is, and whether it goes on. */
  times: Record<string, [seconds: number, playing: 0 | 1]>;
  /** Lamps and fans. */
  on: Record<string, 0 | 1>;
  offers: Offer[];
  values: Record<string, number>;
  left: number | null;
  ending: { result: 'win' | 'lose'; message: string } | null;
}
export const STILL_WORLD: World = { moved: {}, times: {}, on: {}, offers: [], values: {}, left: null, ending: null };

const record = (v: unknown): [string, unknown][] => (typeof v === 'object' && v ? Object.entries(v) : []);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Reads a world that another browser told. Whatever does not belong in one is left out. */
export function worldIn(data: unknown): World {
  const w = Object.fromEntries(record(data)), ending = Object.fromEntries(record(w.ending));
  return {
    moved: Object.fromEntries(record(w.moved).filter((e): e is [string, Told] => isTold(e[1]))),
    times: Object.fromEntries(record(w.times).filter((e): e is [string, [number, 0 | 1]] => Array.isArray(e[1]) && isNumber(e[1][0]))),
    on: Object.fromEntries(record(w.on).map(([id, on]) => [id, on ? 1 : 0])),
    offers: (Array.isArray(w.offers) ? w.offers : []).flatMap((o) => (typeof o?.id === 'string' && typeof o.verb === 'string' ? [{ id: o.id, verb: o.verb.slice(0, 40) }] : [])),
    values: Object.fromEntries(record(w.values).filter((e): e is [string, number] => isNumber(e[1]))),
    left: isNumber(w.left) ? w.left : null,
    ending: w.ending ? { result: ending.result === 'win' ? 'win' : 'lose', message: String(ending.message ?? '').slice(0, 500) } : null,
  };
}

const PLACES = new Set(['position.x', 'position.y', 'position.z', 'rotation.x', 'rotation.y', 'rotation.z', 'scale.x', 'scale.y', 'scale.z']);
const short = (v: number) => Math.round(v * 1e4) / 1e4 || 0;
const told = (o: Object3D): Told => [...o.position.toArray().map(short), ...o.quaternion.toArray().map(short), ...o.scale.toArray().map(short), o.visible ? 1 : 0] as unknown as Told;
const spare = new Object3D();
function rest(n: SceneNode): Told {
  spare.position.set(...n.position);
  spare.quaternion.setFromEuler(new Euler(...(n.rotation.map(MathUtils.degToRad) as [number, number, number])));
  spare.scale.set(...n.scale);
  spare.visible = n.visible;
  return told(spare);
}
const near = (a: Told, b: Told) => a.every((v, i) => Math.abs(v - b[i]!) < 2e-4);

const animated = (scene: Scene) => new Set(scene.timelines.flatMap((t) => t.tracks.flatMap((k) => (PLACES.has(k.property) && k.part === undefined ? [k.node] : []))));
/** Blades turn by themselves in every browser. */
const bladesOf = (scene: Scene) => new Set(scene.nodes.flatMap((n) => (n.kind?.is === 'fan' ? [n.kind.blades ?? n.id] : [])));

/** Works out what to tell. */
export class Teller {
  #last = new Map<string, Told>();
  #nodes = new Map<string, SceneNode>();
  /** Everything that is not in its own place, or with "since", only what has changed. */
  moved(scene: Scene, view: SceneView, since: boolean): Record<string, Told> {
    const byAnimation = animated(scene), blades = bladesOf(scene);
    const found: Record<string, Told> = {};
    for (const n of scene.nodes) {
      if (isOfRoom(n.id) || blades.has(n.id) || n.light) continue;
      const now = told(view.object(n.id));
      if (byAnimation.has(n.id)) { const still = rest(n); for (let i = 0; i < 10; i++) now[i] = still[i] as never; }
      const node = this.#nodes.get(n.id), before = since && node && sameRest(node, n) ? this.#last.get(n.id) : undefined;
      if (since) { this.#last.set(n.id, now); this.#nodes.set(n.id, n); }
      if (!near(now, before ?? rest(n))) found[n.id] = now;
    }
    return found;
  }
}
const sameRest = (a: SceneNode, b: SceneNode) => a === b || near(rest(a), rest(b));

/** How quickly the picture catches up with what was told, a second. */
const CATCH_UP = 16;
const isTold = (t: unknown): t is Told => Array.isArray(t) && t.length === 11 && t.every((v) => typeof v === 'number' && Number.isFinite(v));

/** Moves things in the picture to where they were told to be. */
export class Shown {
  #to = new Map<string, Told>();
  constructor(private view: SceneView) {}
  /** With "all", whatever is not told is where the scene puts it. */
  tell(scene: Scene, moved: Record<string, Told>, { all = false, once = false } = {}): void {
    if (all) {
      const apart = new Set([...animated(scene), ...bladesOf(scene)]);
      for (const n of scene.nodes) if (!isOfRoom(n.id) && !n.light && !apart.has(n.id) && !(n.id in moved)) this.tell(scene, { [n.id]: rest(n) }, { once });
    }
    for (const [id, to] of Object.entries(moved)) {
      if (!isTold(to)) continue;
      this.#to.set(id, to);
      if (once) this.#move(id, to, 1);
    }
  }
  /** Whoever changed the scene has put this somewhere else. */
  forget(id: string): void { this.#to.delete(id); }
  step(scene: Scene, seconds: number): void {
    if (!this.#to.size) return;
    const share = 1 - Math.exp(-CATCH_UP * seconds), here = new Set(scene.nodes.map((n) => n.id));
    for (const [id, to] of this.#to) if (!here.has(id) || this.#move(id, to, share)) this.#to.delete(id);
  }
  /** Answers whether it is there. */
  #move(id: string, [x, y, z, a, b, c, d, sx, sy, sz, seen]: Told, share: number): boolean {
    let o: Object3D;
    try { o = this.view.object(id); } catch { return true; }
    const position = new Vector3(x, y, z), rotation = new Quaternion(a, b, c, d), scale = new Vector3(sx, sy, sz);
    // What comes back into sight, or starts over far away, does not fly there.
    const there = share === 1 || (!o.visible && !!seen) || (o.position.distanceTo(position) < 1e-3 && o.quaternion.angleTo(rotation) < 1e-3 && o.scale.distanceTo(scale) < 1e-3);
    o.visible = !!seen;
    if (there) { o.position.copy(position); o.quaternion.copy(rotation); o.scale.copy(scale); return true; }
    o.position.lerp(position, share);
    o.quaternion.slerp(rotation, share);
    o.scale.lerp(scale, share);
    return false;
  }
}

/** Sets animations, lamps and fans to what was told. An animation that runs alike is left alone. */
export function setTimes(scene: Scene, playback: Playback, times: World['times']): void {
  for (const { id, loop, duration } of scene.timelines) {
    const now = times[id];
    if (!now) continue;
    const [time, playing] = now, off = Math.abs(playback.timeOf(id) - time), far = loop ? Math.min(off, duration - off) : off;
    if (!playing || !playback.isPlaying(id) || far > 0.25) playback.seek(id, time);
    if (playing) playback.play(id); else playback.pause(id);
  }
}

/** Moves the figures of the others, smoothly between the moments that were told. */
export class Figures {
  #all = new Map<number, { object: Object3D; turned: Quaternion; at: Vector3; facing: number; to: Stand; size: { radius: number; low: number; high: number }; pace: number }>();
  constructor(private view: SceneView) {}

  get guests(): number[] { return [...this.#all.keys()]; }
  /** Where a figure is now, for someone who has only just come. */
  standOf(guest: number): Stand | null { const f = this.#all.get(guest); return f ? { at: f.to.at, facing: f.to.facing } : null; }

  set(guest: number, to: Stand, once = false): void {
    let object: Object3D;
    try { object = this.view.object(figureOf(guest)); } catch { return; }
    let f = this.#all.get(guest);
    if (!f || f.object !== object) {
      const turned = f?.turned ?? object.getWorldQuaternion(new Quaternion()), box = new Box3().setFromObject(object), origin = object.getWorldPosition(new Vector3());
      const size = box.isEmpty() ? { radius: 0.3, low: 0, high: 1 } : { radius: Math.max(Math.min(box.max.x - box.min.x, box.max.z - box.min.z) / 2, 0.1), low: box.min.y - origin.y, high: box.max.y - origin.y };
      this.#all.set(guest, f = { object, turned, at: new Vector3(...to.at), facing: to.facing, to, size: f?.size ?? size, pace: 0 });
    }
    f.to = to;
    if (once || f.at.distanceTo(new Vector3(...to.at)) > 6) { f.at.set(...to.at); f.facing = to.facing; }
  }
  remove(guest: number): void { this.#all.delete(guest); }

  step(seconds: number): void {
    if (!seconds) return;
    const share = 1 - Math.exp(-CATCH_UP * seconds);
    for (const f of this.#all.values()) {
      const before = f.at.clone();
      f.at.lerp(new Vector3(...f.to.at), share);
      f.facing += turn(f.facing, f.to.facing) * share;
      f.pace = Math.hypot(f.at.x - before.x, f.at.z - before.z) / seconds;
      if (f.object.parent) place(f.object, f.at, new Quaternion().setFromAxisAngle(UP, f.facing).multiply(f.turned));
    }
  }
  paceOf(id: string): number { for (const [guest, f] of this.#all) if (figureOf(guest) === id) return f.pace; return 0; }

  /** Everyone, as doors and other things see them. */
  get uprights(): Upright[] { return [...this.#all.values()].map(({ at, size }) => ({ x: at.x, z: at.z, radius: size.radius, low: at.y + size.low, high: at.y + size.high })); }
  uprightOf(guest: number): Upright | null { return this.uprights[this.guests.indexOf(guest)] ?? null; }
}

/** Words over someone's head, or over something. */
export interface Tag { node: string; text: string; colour: string; /** Draws a box around it too. */ outlined?: boolean }

interface Placed { tag: Tag; sprite: Sprite; box: BoxHelper | null; object: Object3D | null; high: number }

export class Tags {
  #all: Placed[] = [];
  constructor(private view: SceneView) {}
  get any(): boolean { return this.#all.length > 0; }
  set(tags: readonly Tag[]): void {
    const key = (t: Tag) => JSON.stringify([t.node, t.text, t.colour, !!t.outlined]), wanted = new Map(tags.map((t) => [key(t), t]));
    this.#all = this.#all.filter((a) => { if (wanted.delete(key(a.tag))) return true; this.#remove(a); return false; });
    for (const tag of wanted.values()) {
      const box = tag.outlined ? new BoxHelper(new Object3D(), tag.colour) : null, sprite = written(tag);
      this.view.three.add(sprite, ...(box ? [box] : []));
      this.#all.push({ tag, sprite, box, object: null, high: 0 });
    }
  }
  #remove({ sprite, box }: Placed): void {
    sprite.material.map?.dispose();
    sprite.material.dispose();
    sprite.removeFromParent();
    box?.dispose();
    box?.removeFromParent();
  }
  /** Goes along with what they belong to. */
  place(): void {
    const at = new Vector3();
    for (const a of this.#all) {
      let object: Object3D | null = null;
      try { object = this.view.object(a.tag.node); } catch { /* Gone, or not here yet. */ }
      let seen = !!object;
      for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) seen = false;
      a.sprite.visible = seen;
      if (a.box) a.box.visible = seen;
      if (!object || !seen) continue;
      if (a.object !== object || a.box) {
        const around = new Box3().setFromObject(object);
        a.object = object;
        a.high = around.isEmpty() ? 0.5 : around.max.y - object.getWorldPosition(at).y;
        a.box?.setFromObject(object);
      }
      a.sprite.position.copy(object.getWorldPosition(at)).setY(at.y + a.high);
      const tall = 0.075 * Math.tan(MathUtils.degToRad(this.view.fov) / 2);
      a.sprite.scale.set(tall * (a.sprite.userData.wide as number), tall, 1);
    }
  }
  dispose(): void { this.set([]); }
}

/** Text as a picture, so nothing in it can be anything but text. */
function written({ text, colour }: Tag): Sprite {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!, FONT = '600 40px system-ui, sans-serif';
  pen.font = FONT;
  canvas.width = Math.ceil(pen.measureText(text).width) + 84;
  canvas.height = 64;
  pen.font = FONT; // A new size forgets it.
  pen.fillStyle = '#17181cd9';
  pen.beginPath();
  pen.roundRect(0, 0, canvas.width, 64, 32);
  pen.fill();
  pen.fillStyle = colour;
  pen.beginPath();
  pen.arc(34, 32, 12, 0, 2 * Math.PI);
  pen.fill();
  pen.fillStyle = '#ffffff';
  pen.textBaseline = 'middle';
  pen.fillText(text, 58, 34);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map, depthTest: false, transparent: true, fog: false, toneMapped: false, sizeAttenuation: false }));
  sprite.center.set(0.5, -0.4); // Above the point where it is.
  sprite.renderOrder = 10;
  sprite.userData.wide = canvas.width / 64;
  return sprite;
}

/** How far someone is from a thing, by the box around it. */
export function farFrom(object: Object3D, who: Upright): number {
  const box = new Box3().setFromObject(object);
  if (box.isEmpty()) return Infinity;
  const gap = (v: number, low: number, high: number) => Math.max(low - v, 0, v - high);
  if (box.min.y > who.high + 1 || box.max.y < who.low - 1) return Infinity;
  return Math.max(0, Math.hypot(gap(who.x, box.min.x, box.max.x), gap(who.z, box.min.z, box.max.z)) - who.radius);
}
