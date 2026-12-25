import { LoopOnce, LoopRepeat, Vector3, type Object3D } from 'three';
import {
  Director, GameRules, hasKinds, isGame, Journey, parseScene, Playback, sameStand, usesPhysics, type Action, type Arrival, type Scene, type SceneNode, type SceneEvent, type Timeline, type Track,
} from '@veyra/core';
import type { Stand } from '@veyra/core/room';
import { download, readModel, type Model } from './models.ts';
import type { GameScreen } from './game.ts';
import type { Physics } from './physics.ts';
import { farFrom, Figures, setTimes, Shown, Tags, Teller, type Tag, type World } from './shared.ts';
import './space.ts'; // Shared by the parts loaded on demand, so it belongs to the first one.
import { Steps } from './steps.ts';
import type { Actor, Company, Offer, Things } from './things.ts';
import { SceneView, type Setter } from './view.ts';

export { SceneError } from '@veyra/core';
export { STILL_WORLD, worldIn } from './shared.ts';
export type { Tag, World } from './shared.ts';
export type { Offer } from './things.ts';

const STILL = { right: 0, ahead: 0, jump: false };

/** A finger that moves further than this was scrolling or dragging, not tapping. */
const TAP_SLOP_PX = 10;

/** From the end of a game's opening to where it is played from. */
const TO_THE_PLAYER: Arrival = { seconds: 1, ease: 'inOut' };
/** Getting into a car, and out again. */
const TO_THE_CAR: Arrival = { seconds: 0.7, ease: 'inOut' };
/** The player can use a thing this near with the E key. A press on it works from anywhere. */
const IN_REACH = 1.6;
/** A guest may have moved on by the time that their browser is heard. A press works from further away than the E key. */
const A_STEP_AWAY = 2.5, FROM_AFAR = 30;

export interface MountOptions {
  /** Where the scene's relative asset paths start. Defaults to the page's address. */
  baseUrl?: string | URL;
  /** Supplies a model's bytes instead of downloading them, for example from browser storage. */
  loadAsset?: (file: string) => Promise<ArrayBuffer>;
  /** The element that scrolls. Defaults to the page itself. */
  scroller?: HTMLElement;
  /** Overrides the visitor's system setting. */
  reducedMotion?: boolean;
  /** The stop of the journey to begin at, counted from zero. */
  firstStop?: number;
  onFrame?: (info: FrameInfo) => void;
  /**
   * Plays in a picture that is already there, and that stays when play ends. It begins at once, without its
   * opening, and is ready for any change that update() may bring.
   */
  inside?: { view: SceneView; models: Map<string, Model>; draw: () => void };
  /**
   * The scene is run by someone else's browser, and this visitor is a guest in it. What the visitor does is told,
   * and changes nothing by itself. See world().
   */
  guest?: { did(event: SceneEvent): void; use(node: string): void };
}

/** Someone whose own browser says where they are. */
export interface Figure extends Stand { guest: number }

export interface FrameInfo {
  /** Time since the previous drawn frame, or null when the scene had been still. */
  gapMs: number | null;
  drawCalls: number;
  triangles: number;
}

export interface Player {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly playback: Playback;
  /** Runs whatever the scene says should happen, as if the visitor had done it. */
  trigger(event: SceneEvent): void;
  /** Where a node's origin appears, in CSS pixels from the canvas's top left. */
  project(nodeId: string): { x: number; y: number };
  /** What is drawn, for tools built around a playing scene. */
  readonly view: SceneView;
  /** How fast time passes: 1 is normal, 0 stands still. */
  speed: number;
  /**
   * Shows a changed scene without starting over. What did not change carries on from where play has taken it.
   * Outside a picture of its own ("inside"), the models and the kinds of things in it have to be the same ones.
   */
  update(scene: Scene): void;
  /** Whether the visitor's keys and presses reach the scene. */
  listening: boolean;
  /** Lets an author move something by hand while everything goes on, until null lets go of it. */
  hold(node: string | null): void;
  /** How things stand, for tools built around a playing scene. */
  readonly live: { driving: string | null; value(counter: string): number; isOpen(node: string): boolean; isOn(node: string): boolean; /** The clip that a character plays now. */ doing(node: string): string | null };
  /** Puts the figures of guests where they are. The scene has to have them. "Once" does not move them there smoothly. */
  figures(all: readonly Figure[], once?: boolean): void;
  /** Where this visitor's own figure is, if there is one. */
  readonly stand: Stand | null;
  /** How everything stands, to tell guests: all of it, or what has changed since it was last asked. */
  world(all: boolean): World;
  /** Shows how things stand in the browser that runs the scene. */
  setWorld(world: World, how?: { /** Whatever is not told is where the scene puts it. */ all?: boolean; /** Not smoothly. */ once?: boolean }): void;
  /** Words over people and things. */
  tags(all: readonly Tag[]): void;
  /** Does what a guest did. Answers whether it was within reach. */
  guestDid(guest: number, did: { event: SceneEvent } | { use: string }): boolean;
  /** Puts this visitor's figure back to where it began, or to a place. */
  putAt(at: Stand | null): void;
  /** Starts over from the beginning. */
  restart(): void;
  /** Gives the keyboard to the scene, or to the game's Start button. */
  focus(): void;
  dispose(): void;
}

/** Draws a scene in a container and plays it. Rejects with SceneError when the scene is not valid. */
export async function mount(container: HTMLElement, json: unknown, options: MountOptions = {}): Promise<Player> {
  // The studio's own scene is valid already, and has to stay the same object for update() to see what changed.
  const data = options.inside ? json as Scene : parseScene(json);
  const baseUrl = new URL(options.baseUrl ?? '.', document.baseURI);
  const { inside } = options;
  const models = inside?.models ?? new Map(await Promise.all(
    data.assets.map(async (a) => {
      const bytes = await (options.loadAsset?.(a.file) ?? download(new URL(a.file, baseUrl), a.file));
      return [a.id, await readModel(bytes, a.file)] as const;
    }),
  ));
  // Most scenes are not games, so their visitors never download these.
  const [screen, physics, things] = await Promise.all([
    inside || isGame(data) || hasKinds(data) || data.counters.some((c) => c.show) ? import('./game.ts') : null,
    inside || usesPhysics(data) ? import('./physics.ts').then(async (m) => { await m.startPhysics(); return m; }) : null,
    inside || hasKinds(data) ? import('./things.ts') : null,
  ]);
  return new ScenePlayer(container, data, models, options, { screen, physics, things });
}

interface Extras { screen: typeof import('./game.ts') | null; physics: typeof import('./physics.ts') | null; things: typeof import('./things.ts') | null }

class ScenePlayer implements Player {
  readonly canvas: HTMLCanvasElement;
  readonly playback: Playback;

  /**
   * A game is ready until Start, and ended until Play again. A journey is its opening, during
   * which nothing can be won or lost. Everything else plays from the beginning.
   */
  #stage: 'ready' | 'opening' | 'playing' | 'ended';
  #rules: GameRules;
  #screen: GameScreen | null;
  #physics: Physics | null = null;
  #things: Things | null = null;
  #actors = new Map<string, Actor>();
  #extras: Extras;
  #steps: Steps;

  #options: MountOptions;
  readonly view: SceneView;
  /** Nodes that react to a pointer, so everything else can be skipped when picking. */
  #clickable = new Set<string>();
  #hoverable = new Set<string>();
  #hovered: string | null = null;
  #down: { id: number; x: number; y: number } | null = null;

  /** What the picture shows: the scene's own camera, a stop of the journey, or a camera that a reaction chose. */
  #director: Director;
  #journey: Journey | null = null;

  /** Animations that follow the page instead of the clock. */
  #scrolled: Timeline[] = [];
  #calm: boolean;

  /** Guests, or for a guest everyone else. */
  #others: Figures;
  #teller = new Teller();
  #shown: Shown;
  #tags: Tags;
  #world: World | null = null;

  #setters = new Map<Track, Setter>();
  #speed = 1;
  #frame = 0;
  #last: number | null = null;
  #abort = new AbortController();

  constructor(container: HTMLElement, public scene: Scene, private models: Map<string, Model>, options: MountOptions, extras: Extras) {
    this.#options = options;
    this.#extras = extras;
    const { inside } = options;
    // Resizing clears the canvas, so draw at once to avoid a flash.
    this.view = inside?.view ?? new SceneView(container, scene, models, () => this.view.draw());
    this.canvas = this.view.canvas;
    this.#others = new Figures(this.view);
    this.#shown = new Shown(this.view);
    this.#tags = new Tags(this.view);
    if (inside) { this.view.update(scene, models); this.view.rest(); } else {
      this.canvas.setAttribute('role', 'img');
      this.canvas.setAttribute('aria-label', scene.name);
      this.canvas.style.touchAction = 'manipulation';
    }

    this.#bind();
    this.playback = new Playback(scene, (track, value) => this.#setters.get(track)!(value));
    this.#calm = options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;

    const game = isGame(scene);
    this.#stage = game && !inside ? 'ready' : 'playing';
    this.#rules = new GameRules(scene, (it) => this.#react(it.do));
    this.#director = this.#direct();
    this.#screen = extras.screen && new extras.screen.GameScreen(container, scene, (id) => this.#use(id));
    this.#steps = new Steps(extras.physics?.STEP ?? 1);
    this.#build();
    this.#listen();
    if (!game) this.#setOff();
    this.#start();
    this.#scrub();
    this.#showScore();
    if (game && !inside) void this.#screen!.start().then(() => this.#begin(true)); else this.#screen?.setPlaying(true);
  }

  /** Makes what works by itself, for the scene as it is now. With "going on", from how it stands. */
  #build(goingOn = false): void {
    const { physics, things } = this.#extras;
    const game = isGame(this.scene), kinds = hasKinds(this.scene);
    const oldThings = this.#things, old = this.#physics;
    // With reduced motion, things that would move as soon as the page opens stay as they are.
    const still = this.#calm && !game;
    if (!goingOn || !kinds) oldThings?.leave();
    this.#things = things && kinds ? new things.Things(this.scene, this.view, { before: goingOn && oldThings || undefined, still }) : null;
    this.#cast(still);
    this.#physics = physics && usesPhysics(this.scene) && (!still || kinds)
      ? new physics.Physics(this.scene, this.view, { before: goingOn && old || undefined, works: things, still, findRoom: goingOn || !!this.#options.guest }) : null;
    old?.dispose();
    if (this.#screen) this.#screen.driving = !!this.#physics?.driving;
  }

  /** Finds everyone with a skeleton, and has them stand. */
  #cast(still: boolean): void {
    for (const actor of this.#actors.values()) actor.leave();
    this.#actors.clear();
    const { things } = this.#extras;
    for (const { id, kind } of things ? this.scene.nodes : []) {
      const entry = this.view.clips.get(id);
      if (kind?.is !== 'character' || !entry || (still && id !== this.scene.player?.node)) continue;
      this.#actors.set(id, new things!.Actor(entry, kind, this.view.object(id).getWorldScale(new Vector3()).y));
    }
  }

  // Things that work

  /** Works a thing, as a press on it or the E key does. "Pressed" is what was under the visitor's finger. */
  #use(id: string, pressed?: readonly string[]): void {
    if (this.#stage !== 'playing') return;
    const physics = this.#physics;
    if (this.#options.guest) return this.#options.guest.use(id);
    if (physics?.hasCar(id)) {
      if (physics.driving === id) physics.getOut(); else physics.getIn(id);
      this.#screen!.driving = physics.driving !== null;
      if (physics.driving) this.#screen!.setPlaying(true); // Lets go of a key held while walking.
      if (this.#listening) this.#takeKeys(); // The button that was pressed is about to go, and would keep the next key.
      if (this.scene.player?.camera !== 'fixed') this.#director.settle(() => this.view.poseOf(null), TO_THE_CAR);
    } else {
      const { visitor } = physics ?? {};
      const from = visitor ? { x: visitor.x, y: (visitor.low + visitor.high) / 2, z: visitor.z } : this.view.camera.position;
      if (!physics?.kick(id, from) && this.#things?.has(id)) for (const node of this.#things.use(id, from, pressed)) this.trigger({ event: 'open', node });
    }
    this.#wake();
  }

  #works(id: string): boolean { return this.#options.guest ? !!this.#world?.offers.some((o) => o.id === id) : !!this.#physics?.hasCar(id) || !!this.#things?.has(id) || !!this.#physics?.balls.some((b) => b.id === id); }

  /** Says on screen what the visitor could use now. */
  #offer(): void {
    if (this.#options.guest) {
      const who = this.#physics?.visitor, here = new Set(this.scene.nodes.map((n) => n.id));
      const near = !who ? [] : (this.#world?.offers ?? []).filter((o) => here.has(o.id)).map((o) => ({ o, d: farFrom(this.view.object(o.id), who) })).filter(({ d }) => d < IN_REACH).sort((a, b) => a.d - b.d);
      return this.#screen?.offer(near[0] ? [near[0].o] : [], true);
    }
    if (!this.#screen || !this.#things) { this.#screen?.offer([], false); return; }
    const physics = this.#physics;
    if (physics?.driving) return this.#screen.offer([{ id: physics.driving, verb: 'Get out of' }], true);
    const balls = physics?.balls ?? [];
    const offers: Offer[] = [...this.#offers, ...(physics?.carIds ?? []).map((id) => ({ id, verb: 'Drive' }))];
    const who = physics?.visitor;
    if (!who) return this.#screen.offer(offers, false);
    const far = (id: string) => {
      const ball = balls.find((b) => b.id === id);
      if (ball) return ball.y - ball.radius > who.high || ball.y + ball.radius < who.low ? Infinity : Math.max(0, Math.hypot(ball.x - who.x, ball.z - who.z) - ball.radius - who.radius);
      return physics.car(id)?.distance(who) ?? this.#things!.distance(id, who);
    };
    const near = offers.map((o) => ({ o, d: far(o.id) }))
      .filter(({ d }) => d < IN_REACH).sort((a, b) => a.d - b.d)[0];
    this.#screen.offer(near ? [near.o] : [], true);
  }

  /** What anyone could use now. */
  get #offers(): Offer[] { return [...this.#things?.offers() ?? [], ...(this.#physics?.balls ?? []).map(({ id }) => ({ id, verb: 'Kick' }))]; }

  #listening = true;
  get listening(): boolean { return this.#listening; }
  set listening(listening: boolean) {
    this.#listening = listening;
    if (this.#screen) { this.#screen.listening = listening; if (!listening) this.#screen.release(); }
    if (!listening) { this.#down = null; this.#setHovered(null); this.canvas.style.cursor = ''; }
  }

  hold(node: string | null): void { this.#physics?.hold(node); this.#wake(); }

  get live() {
    return {
      driving: this.#physics?.driving ?? null, value: (counter: string) => this.#rules.value(counter),
      isOpen: (id: string) => !!this.#things?.isOpen(id), isOn: (id: string) => !!this.#things?.isOn(id), doing: (id: string) => this.#actors.get(id)?.doing ?? null,
    };
  }

  #direct(): Director { return new Director(() => this.view.poseOf(null), this.#calm); }

  /** Begins the journey, if there is one. In a game it is the opening. */
  #setOff(onEnd?: () => void): void {
    const { journey: stops } = this.scene;
    if (!stops.length || this.#options.inside) return;
    const first = this.#options.firstStop ?? 0;
    this.#journey = new Journey({
      stops, director: this.#director, look: (id, played) => this.view.poseOf(id, played), lasts: (id) => this.view.lasts(id), calm: this.#calm,
      value: (counter) => this.#rules.value(counter), onEnd,
    }, first);
    const page = this.#page;
    if (first) page.scrollTop = this.#journey.pageAt(first) * (page.scrollHeight - page.clientHeight);
  }

  get #page(): Element { return this.#options.scroller ?? document.scrollingElement!; }

  focus(): void { if (this.#stage === 'playing') this.#takeKeys(); else this.#screen?.focus(); }

  /** Takes the keyboard without a ring around the picture, which nobody asked for by pressing a key. */
  #takeKeys(): void { this.canvas.focus({ preventScroll: true, focusVisible: false } as FocusOptions); }

  get speed(): number { return this.#speed; }
  set speed(speed: number) { this.#speed = speed; this.#wake(); }

  /** Finds the things that tracks and reactions refer to. */
  #bind(): void {
    const follows = this.scene.interactions.filter((it) => it.when.event === 'scroll').flatMap((it) => it.do);
    this.#scrolled = this.scene.timelines.filter((t) => follows.some((a) => a.action === 'play' && a.timeline === t.id));
    this.#setters.clear();
    this.#clickable.clear();
    this.#hoverable.clear();
    for (const { tracks } of this.scene.timelines) for (const track of tracks) this.#setters.set(track, this.#setterOf(track));
    for (const { when } of this.scene.interactions) {
      if (when.event === 'click') this.#clickable.add(when.node);
      if (when.event === 'hoverStart' || when.event === 'hoverEnd') this.#hoverable.add(when.node);
    }
    for (const { next } of this.scene.journey) if (next.event === 'click') this.#clickable.add(next.node);
  }

  /** In the studio a model can lack a part that an animation moves. It plays without. */
  #setterOf(track: Track): Setter {
    const lacking = this.#options.inside && track.part !== undefined && !this.view.part(track.node, track.part);
    return lacking ? () => {} : this.view.bind(track);
  }

  update(scene: Scene): void {
    if (scene === this.scene) return;
    const { player } = this.scene;
    const touchable = (s: Scene) => s.interactions.flatMap(({ when }) => (when.event === 'touch' ? [when.node] : [])).sort().join();
    let rebuild = scene.player !== player || touchable(scene) !== touchable(this.scene);
    const before = new Map(this.scene.nodes.map((n) => [n.id, { node: n, object: this.view.object(n.id) }]));
    const now = new Map([...before].map(([id, { object }]) => [id, { position: object.position.clone(), rotation: object.quaternion.clone(), scale: object.scale.clone(), visible: object.visible }]));
    const { own } = this.view, { camera } = this.scene;
    const seenFrom = { position: own.position.clone(), target: own.target.clone(), fov: own.fov };
    this.scene = scene;
    this.view.update(scene, this.models);
    if (scene.camera === camera) { own.position.copy(seenFrom.position); own.target.copy(seenFrom.target); own.fov = seenFrom.fov; }
    // Only what was changed goes where the scene says. The rest carries on from where play has taken it.
    rebuild ||= scene.nodes.length !== before.size;
    for (const node of scene.nodes) {
      const old = before.get(node.id)?.node;
      if (!old || old === node) { rebuild ||= !old; continue; }
      rebuild ||= !sameWorks(old, node);
      const object = this.view.object(node.id);
      const live = now.get(node.id)!;
      if (same(old.position, node.position)) object.position.copy(live.position);
      if (same(old.rotation, node.rotation)) object.quaternion.copy(live.rotation);
      if (same(old.scale, node.scale)) object.scale.copy(live.scale);
      if (old.visible === node.visible) object.visible = live.visible;
    }
    for (const node of scene.nodes) { const old = before.get(node.id)?.node; if (old && !sameStand(old, node)) this.#shown.forget(node.id); }
    this.playback.replace(scene);
    this.#rules.replace(scene);
    this.#screen?.replace(scene);
    this.#bind();
    if (rebuild) this.#build(true); else this.#things?.refresh();
    this.#wake();
  }

  restart(): void {
    if (this.#stage === 'ready') return;
    this.#screen?.close();
    this.#begin();
  }

  /** Starts a game from scratch, the first time and every time after. Its opening is shown only once. */
  #begin(opening = false): void {
    this.#rules.reset();
    this.playback.reset();
    for (const entry of this.view.clips.values()) { entry.mixer.stopAllAction(); entry.playing = 0; }
    this.#hovered = null;
    this.view.rest();
    this.#build();
    this.#steps.reset();
    this.#director = this.#direct();
    this.#journey = null;
    const game = isGame(this.scene);
    if (!game) this.#setOff();
    else if (opening) this.#setOff(() => this.#play());
    if (game && this.#journey) this.#stage = 'opening'; else this.#play();
    if (game && this.#listening) this.#takeKeys();
    this.#start();
    this.#scrub();
    this.#showScore();
  }

  /** The visitor takes over. */
  #play(): void {
    if (this.#stage === 'opening') this.#director.settle(() => this.view.poseOf(null), TO_THE_PLAYER);
    this.#journey = isGame(this.scene) ? null : this.#journey;
    this.#stage = 'playing';
    this.#screen?.setPlaying(true);
    this.#react([]); // The game may have been decided as it opened.
  }

  #showScore(): void {
    if (this.#options.guest) this.#screen?.show((counter) => this.#world?.values[counter] ?? this.#rules.value(counter), this.#world?.left ?? null);
    else this.#screen?.show((counter) => this.#rules.value(counter), this.#rules.secondsLeft);
  }

  // Several people in one scene

  figures(all: readonly Figure[], once = false): void {
    for (const guest of this.#others.guests) if (!all.some((f) => f.guest === guest)) this.#others.remove(guest);
    for (const f of all) this.#others.set(f.guest, f, once);
    this.#wake();
  }

  get stand(): Stand | null { return this.#physics?.stand ?? null; }
  putAt(at: Stand | null): void { this.#physics?.putAt(at); this.#wake(); }

  world(all: boolean): World {
    const { timelines, counters, nodes } = this.scene, { ending } = this.#rules;
    return {
      moved: this.#teller.moved(this.scene, this.view, !all),
      times: Object.fromEntries(timelines.flatMap(({ id }) => { const time = this.playback.timeOf(id), playing = this.playback.isPlaying(id); return time || playing ? [[id, [time, playing ? 1 : 0]]] : []; })),
      on: Object.fromEntries(nodes.flatMap(({ id, kind }) => (kind?.is === 'lamp' || kind?.is === 'fan' ? [[id, this.#things?.isOn(id) ? 1 : 0]] : []))),
      offers: this.#stage === 'playing' ? this.#offers : [], values: Object.fromEntries(counters.map(({ id }) => [id, this.#rules.value(id)])), left: this.#rules.secondsLeft,
      ending: this.#stage === 'ended' && ending ? { result: ending.result, message: ending.message } : null,
    };
  }

  tags(all: readonly Tag[]): void { this.#tags.set(all); this.#wake(); }

  setWorld(world: World, how: { all?: boolean; once?: boolean } = {}): void {
    this.#world = world;
    this.#shown.tell(this.scene, world.moved, how);
    setTimes(this.scene, this.playback, world.times);
    for (const [id, on] of Object.entries(world.on)) { const work = this.#things?.get(id); if (work && work.on !== !!on) work.set(!!on, { x: 0, y: 0, z: 0 }); }
    this.#wake();
  }

  guestDid(guest: number, did: { event: SceneEvent } | { use: string }): boolean {
    const who = this.#others.uprightOf(guest);
    if (!who || this.#stage !== 'playing') return false;
    const from = { x: who.x, y: (who.low + who.high) / 2, z: who.z };
    if ('use' in did) {
      if (!this.#offers.some((o) => o.id === did.use) || farFrom(this.view.object(did.use), who) > FROM_AFAR) return false;
      if (!this.#physics?.kick(did.use, from)) for (const node of this.#things!.use(did.use, from)) this.trigger({ event: 'open', node });
      this.#wake();
      return true;
    }
    const { event } = did;
    if (!this.scene.interactions.some((i) => sameEvent(i.when, event))) return false;
    if ('node' in event) {
      // Taken by someone else a moment ago.
      const object = this.view.object(event.node);
      for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
      if (event.event === 'touch' && farFrom(object, who) > A_STEP_AWAY) return false;
    }
    this.trigger(event);
    return true;
  }

  trigger(event: SceneEvent): void {
    if (this.#options.guest) { if (this.scene.interactions.some((i) => sameEvent(i.when, event))) this.#options.guest.did(event); return; }
    for (const it of this.scene.interactions) {
      if (this.#stage === 'playing' && sameEvent(it.when, event)) this.#react(it.do);
    }
    this.#journey?.trigger(event);
    this.#wake();
  }

  #react(steps: Action[]): void {
    for (const step of steps) if (!this.#rules.run(step)) this.#run(step);
    if (!this.#rules.ending || this.#stage !== 'playing') return;
    this.#stage = 'ended';
    this.#showScore();
    void this.#screen!.end(this.#rules.ending).then(() => this.#begin());
  }

  project(nodeId: string): { x: number; y: number } {
    this.view.look();
    const p = this.view.object(nodeId).getWorldPosition(new Vector3()).project(this.view.camera);
    return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight };
  }

  dispose(): void {
    cancelAnimationFrame(this.#frame);
    this.#abort.abort();
    this.#screen?.dispose();
    this.#tags.dispose();
    this.#physics?.dispose();
    this.#things?.leave();
    for (const actor of this.#actors.values()) actor.leave();
    this.canvas.style.cursor = '';
    if (!this.#options.inside) return this.view.dispose();
    for (const entry of this.view.clips.values()) { entry.mixer.stopAllAction(); entry.playing = 0; }
  }

  // Interactions

  /** Load events respect reduced motion: jump to the end of a timeline, and leave loops still. */
  #start(): void {
    const calm = this.#calm;
    for (const it of this.scene.interactions) {
      if (it.when.event !== 'load') continue;
      for (const action of it.do) {
        if (action.action === 'openLink') continue; // Nobody asked to leave the page.
        if (calm && action.action === 'play') {
          const timeline = this.scene.timelines.find((t) => t.id === action.timeline)!;
          if (!timeline.loop) this.playback.seek(timeline.id, timeline.duration);
        } else if (!(calm && action.action === 'playClip')) this.#react([action]);
      }
    }
    this.#wake();
  }

  /** Puts animations that follow the page at the moment the visitor has scrolled to. */
  #scrub(): void {
    if (!this.#followsPage) return;
    const page = this.#page;
    const length = page.scrollHeight - page.clientHeight;
    let progress = length > 0 ? Math.min(Math.max(page.scrollTop / length, 0), 1) : 0;
    this.#journey?.scroll(progress);
    // Reduced motion: one still picture for each section, with nothing moving in between.
    const steps = Math.max(this.scene.page.sections.length - 1, 1);
    if (this.#calm) progress = Math.round(progress * steps) / steps;
    for (const { id, duration } of this.#scrolled) this.playback.seek(id, progress * duration);
    this.#wake();
  }

  get #followsPage(): boolean { return this.#scrolled.length > 0 || this.scene.journey.some((s) => s.next.event === 'scroll'); }

  /** A press on the picture itself, whatever it hit. An opening can always be hurried along. */
  #tap(): void {
    if (this.#stage === 'opening') this.#journey?.skip(); else this.#journey?.trigger({ event: 'tap' });
    this.#wake();
  }

  #run(a: Action): void {
    switch (a.action) {
      case 'view':
        if (a.camera === null) this.#director.showHome(a.arrive);
        else this.#director.show(Object.assign((played: number) => this.view.poseOf(a.camera, played), { lasts: this.view.lasts(a.camera) }), a.arrive, a.back);
        return;
      case 'play': return this.playback.play(a.timeline);
      case 'pause': return this.playback.pause(a.timeline);
      case 'show': this.view.object(a.node).visible = true; return;
      case 'hide': this.view.object(a.node).visible = false; return;
      case 'openLink': window.open(a.url, '_blank', 'noopener,noreferrer'); return;
      case 'playClip': {
        const entry = this.view.clips.get(a.node);
        const clip = entry?.clips.find((c) => c.name === a.clip);
        if (!entry || !clip) { console.warn(`Veyra: node "${a.node}" has no clip "${a.clip}"`); return; }
        const action = entry.mixer.clipAction(clip);
        if (action.isRunning()) return;
        action.reset().setLoop(a.loop ? LoopRepeat : LoopOnce, Infinity).play();
        entry.playing++;
      }
    }
  }

  #listen(): void {
    const { signal } = this.#abort;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
      this.canvas.addEventListener(type, fn, { signal });

    if (this.#followsPage) {
      (this.#options.scroller ?? window).addEventListener('scroll', () => this.#scrub(), { signal, passive: true });
      window.addEventListener('resize', () => this.#scrub(), { signal });
    }
    on('pointerdown', (e) => { if (this.#listening && e.isPrimary && e.button === 0) this.#down = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    on('pointercancel', () => { this.#down = null; });
    on('pointerup', (e) => {
      const down = this.#down;
      if (!down || down.id !== e.pointerId) return;
      this.#down = null;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX) return;
      const under = this.#stage === 'opening' ? [] : this.view.pick(e.clientX, e.clientY);
      const node = under.find((id) => this.#clickable.has(id)) ?? null;
      const thing = under.find((id) => this.#works(id));
      const tapped = !node || this.#journey?.next?.event === 'tap'; // Asked first: the click may lead on by itself.
      if (node) this.trigger({ event: 'click', node });
      if (thing) this.#use(thing, under);
      if (tapped) this.#tap();
    });
    // Touch has no hover: a finger resting on something is about to tap it.
    on('pointermove', (e) => { if (this.#listening && e.pointerType === 'mouse') this.#hover(e); });
    on('pointerleave', () => this.#setHovered(null));
    on('keydown', (e) => {
      if (!this.#listening || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const { next } = this.#journey ?? {};
      if ((e.code === 'Enter' || e.code === 'Space') && (this.#stage === 'opening' || next?.event === 'tap')) {
        e.preventDefault();
        return this.#tap();
      }
      if (next?.event === 'key' && next.key === e.code) { e.preventDefault(); return this.trigger({ event: 'key', key: e.code }); }
      if (!this.scene.interactions.some((i) => i.when.event === 'key' && i.when.key === e.code)) return;
      e.preventDefault(); // Space would scroll the page.
      this.trigger({ event: 'key', key: e.code });
    });
  }

  #hover(e: PointerEvent): void {
    const works = !!this.#things || !!this.#physics?.carIds.length;
    if (!this.#clickable.size && !this.#journey && !works && !this.#hoverable.size) return;
    // The nearest visible thing under the pointer decides; whatever is behind it is not reachable.
    const under = this.view.pick(e.clientX, e.clientY);
    this.canvas.style.cursor = this.#journey?.next?.event === 'tap' || under.some((id) => this.#clickable.has(id) || this.#works(id)) ? 'pointer' : '';
    if (this.#hoverable.size) this.#setHovered(under.find((id) => this.#hoverable.has(id)) ?? null);
  }

  #setHovered(node: string | null): void {
    const before = this.#hovered;
    if (node === before) return;
    this.#hovered = node;
    if (before) this.trigger({ event: 'hoverEnd', node: before });
    if (node) this.trigger({ event: 'hoverStart', node });
  }

  // Drawing

  /** Draws only while something moves, so a still scene costs a phone no battery. */
  #wake(): void {
    if (!this.#frame && !this.#abort.signal.aborted) this.#frame = requestAnimationFrame(this.#tick);
  }

  #advance(seconds: number): void {
    for (const [id, actor] of this.#actors) actor.step(seconds, id === this.scene.player?.node ? this.#physics?.pace ?? 0 : this.#others.paceOf(id));
    for (const entry of this.view.clips.values()) if (entry.playing) entry.mixer.update(seconds);
    // After the clips, so that an animation made for a character wins from the way it stands and walks by itself.
    this.playback.advance(seconds);
    if (this.#stage !== 'playing') return;
    this.#rules.advance(seconds);
    for (const node of this.#things?.step(seconds, this.#company) ?? []) this.trigger({ event: 'open', node });
  }

  /** Who and what is around. */
  get #company(): Company {
    const { visitor = null, inTheWay = [], balls = [] } = this.#physics?.company ?? {}, others = this.#others.uprights;
    return { visitor, others, inTheWay: [...inTheWay, ...others], balls };
  }

  /** One even step of everything. Answers whether to go on with the next. */
  #step = (): boolean => {
    this.#advance(this.#steps.length);
    if (this.#stage === 'playing') {
      const { touched, broke, fell } = this.#physics!.step(this.#screen?.controls ?? STILL);
      for (const node of broke) this.trigger({ event: 'break', node });
      for (const node of touched) this.trigger({ event: 'touch', node });
      if (fell) this.trigger({ event: 'fall' });
      this.#things?.follow(this.#steps.length, this.#company);
    }
    return true;
  };

  /** Cloth takes even steps, or a slow computer would tear it. */
  #sway(seconds: number): void { if (this.#things && this.#stage === 'playing') this.#swaying.run(seconds, () => { this.#things?.follow(this.#swaying.length, this.#company); return true; }); }
  #swaying = new Steps(1 / 60);

  #tick = (now: number): void => {
    this.#frame = 0;
    const gapMs = this.#last === null ? null : now - this.#last;
    // After a hidden tab, carry on from where it was instead of leaping ahead.
    const seconds = (Math.min(gapMs ?? 0, 100) / 1000) * this.#speed;
    this.#others.step(seconds);
    this.#shown.step(this.scene, seconds);
    if (this.#physics) this.#physics.show(this.#steps.run(seconds, this.#step));
    else { this.#advance(seconds); this.#sway(seconds); }
    this.#things?.draw();
    this.#director.advance(seconds);
    this.#journey?.advance(seconds);
    this.view.aim(this.#director.pose());
    const moving = this.#speed > 0 && (this.playback.active || this.#others.guests.length > 0 || this.#director.active || this.#journey?.active || [...this.view.clips.values()].some((c) => c.playing > 0)
      || (this.#stage === 'playing' && (this.#rules.waiting || !!this.#physics?.active || !!this.#things?.active)));
    if (this.#stage === 'playing') this.#showScore();
    this.#offer();
    if (this.#tags.any) this.#tags.place();
    (this.#options.inside?.draw ?? (() => this.view.draw()))();
    this.#last = moving ? now : null;
    const { calls, triangles } = this.view.renderer.info.render;
    this.#options.onFrame?.({ gapMs, drawCalls: calls, triangles });
    if (moving) this.#wake();
  };
}

/** Whether two versions of something bump, move and work alike, whatever they look like. */
const sameWorks = (a: SceneNode, b: SceneNode): boolean => sameStand(a, b) && a.body === b.body && a.kind === b.kind && a.asset === b.asset
  && a.shape?.type === b.shape?.type && a.shape?.mesh === b.shape?.mesh && a.shape?.glow === b.shape?.glow && a.light === b.light;

const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => v === b[i]);

function sameEvent(a: SceneEvent, b: SceneEvent): boolean {
  if (a.event !== b.event) return false;
  if ('node' in a) return a.node === (b as typeof a).node;
  if ('key' in a) return a.key === (b as typeof a).key;
  return true;
}
