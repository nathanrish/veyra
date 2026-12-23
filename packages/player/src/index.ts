import { LoopOnce, LoopRepeat, Vector3 } from 'three';
import {
  GameRules, isGame, parseScene, Playback, usesPhysics, type Action, type Scene, type SceneEvent, type Timeline, type Track,
} from '@veyra/core';
import { download, readModel, type Model } from './models.ts';
import type { GameScreen } from './game.ts';
import type { Physics } from './physics.ts';
import { Steps } from './steps.ts';
import { SceneView, type Setter } from './view.ts';

export { SceneError } from '@veyra/core';

const STILL = { right: 0, ahead: 0, jump: false };

/** A finger that moves further than this was scrolling or dragging, not tapping. */
const TAP_SLOP_PX = 10;

export interface MountOptions {
  /** Where the scene's relative asset paths start. Defaults to the page's address. */
  baseUrl?: string | URL;
  /** Supplies a model's bytes instead of downloading them, for example from browser storage. */
  loadAsset?: (file: string) => Promise<ArrayBuffer>;
  /** The element that scrolls. Defaults to the page itself. */
  scroller?: HTMLElement;
  /** Overrides the visitor's system setting. */
  reducedMotion?: boolean;
  onFrame?: (info: FrameInfo) => void;
}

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
  /** Shows a changed scene without starting over. The models and animations have to be the same ones. */
  update(scene: Scene): void;
  /** Starts over from the beginning. */
  restart(): void;
  /** Gives the keyboard to the scene, or to the game's Start button. */
  focus(): void;
  dispose(): void;
}

/** Draws a scene in a container and plays it. Rejects with SceneError when the scene is not valid. */
export async function mount(container: HTMLElement, json: unknown, options: MountOptions = {}): Promise<Player> {
  const data = parseScene(json);
  const baseUrl = new URL(options.baseUrl ?? '.', document.baseURI);
  const models = new Map(await Promise.all(
    data.assets.map(async (a) => {
      const bytes = await (options.loadAsset?.(a.file) ?? download(new URL(a.file, baseUrl), a.file));
      return [a.id, await readModel(bytes, a.file)] as const;
    }),
  ));
  // Most scenes are not games, so their visitors never download these.
  const [screen, physics] = await Promise.all([
    isGame(data) || data.counters.some((c) => c.show) ? import('./game.ts') : null,
    usesPhysics(data) ? import('./physics.ts').then(async (m) => { await m.startPhysics(); return m; }) : null,
  ]);
  return new ScenePlayer(container, data, models, options, { screen, physics });
}

interface Extras { screen: typeof import('./game.ts') | null; physics: typeof import('./physics.ts') | null }

class ScenePlayer implements Player {
  readonly canvas: HTMLCanvasElement;
  readonly playback: Playback;

  /** A game is ready until Start, and ended until Play again. Everything else plays from the beginning. */
  #stage: 'ready' | 'playing' | 'ended';
  #rules: GameRules;
  #screen: GameScreen | null;
  #physics: Physics | null = null;
  #makePhysics: ((before?: Physics) => Physics) | null;
  #steps: Steps;

  #options: MountOptions;
  readonly view: SceneView;
  /** Nodes that react to a pointer, so everything else can be skipped when picking. */
  #clickable = new Set<string>();
  #hoverable = new Set<string>();
  #hovered: string | null = null;
  #down: { id: number; x: number; y: number } | null = null;

  /** Animations that follow the page instead of the clock. */
  #scrolled: Timeline[];
  #calm: boolean;

  #setters = new Map<Track, Setter>();
  #speed = 1;
  #frame = 0;
  #last: number | null = null;
  #abort = new AbortController();

  constructor(container: HTMLElement, public scene: Scene, private models: Map<string, Model>, options: MountOptions, extras: Extras) {
    this.#options = options;
    // Resizing clears the canvas, so draw at once to avoid a flash.
    this.view = new SceneView(container, scene, models, () => this.view.draw());
    this.canvas = this.view.canvas;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', scene.name);
    this.canvas.style.touchAction = 'manipulation';

    this.#bind();
    this.playback = new Playback(scene, (track, value) => this.#setters.get(track)!(value));
    const follows = scene.interactions.filter((it) => it.when.event === 'scroll').flatMap((it) => it.do);
    this.#scrolled = scene.timelines.filter((t) => follows.some((a) => a.action === 'play' && a.timeline === t.id));
    this.#calm = options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;

    const game = isGame(scene);
    this.#stage = game ? 'ready' : 'playing';
    this.#rules = new GameRules(scene, (it) => this.#react(it.do));
    this.#screen = extras.screen && new extras.screen.GameScreen(container, scene);
    this.#steps = new Steps(extras.physics?.STEP ?? 1);
    // With reduced motion, things that would fall as soon as the page opens stay where they are.
    this.#makePhysics = extras.physics && (game || !this.#calm) ? (before) => new extras.physics!.Physics(this.scene, this.view, before) : null;
    this.#physics = this.#makePhysics?.() ?? null;
    this.#listen();
    this.#start();
    this.#scrub();
    this.#showScore();
    if (game) void this.#screen!.start().then(() => this.#begin());
  }

  focus(): void { if (this.#stage === 'playing') this.canvas.focus({ preventScroll: true }); else this.#screen?.focus(); }

  get speed(): number { return this.#speed; }
  set speed(speed: number) { this.#speed = speed; this.#wake(); }

  /** Finds the things that tracks and reactions refer to. */
  #bind(): void {
    this.#setters.clear();
    this.#clickable.clear();
    this.#hoverable.clear();
    for (const { tracks } of this.scene.timelines) for (const track of tracks) this.#setters.set(track, this.view.bind(track));
    for (const { when } of this.scene.interactions) {
      if (when.event === 'click') this.#clickable.add(when.node);
      if (when.event === 'hoverStart' || when.event === 'hoverEnd') this.#hoverable.add(when.node);
    }
  }

  update(scene: Scene): void {
    const before = new Map(this.scene.nodes.map((n) => [n.id, { node: n, object: this.view.object(n.id) }]));
    const now = new Map([...before].map(([id, { object }]) => [id, { position: object.position.clone(), rotation: object.quaternion.clone(), scale: object.scale.clone(), visible: object.visible }]));
    this.scene = scene;
    this.view.update(scene, this.models);
    // Only what was changed goes where the scene says. The rest carries on from where play has taken it.
    let moved = scene.nodes.length !== before.size;
    for (const node of scene.nodes) {
      const old = before.get(node.id)?.node;
      if (!old || old === node) { moved ||= !old; continue; }
      const object = this.view.object(node.id);
      const live = now.get(node.id)!;
      if (same(old.position, node.position)) object.position.copy(live.position); else moved = true;
      if (same(old.rotation, node.rotation)) object.quaternion.copy(live.rotation); else moved = true;
      if (same(old.scale, node.scale)) object.scale.copy(live.scale); else moved = true;
      if (old.visible === node.visible) object.visible = live.visible;
    }
    this.playback.replace(scene);
    this.#rules.replace(scene);
    this.#bind();
    if (moved && this.#physics) {
      const old = this.#physics;
      this.#physics = this.#makePhysics!(old);
      old.dispose();
    }
    this.#wake();
  }

  restart(): void {
    if (this.#stage === 'ready') return;
    this.#screen?.close();
    this.#begin();
  }

  /** Starts a game from scratch, the first time and every time after. */
  #begin(): void {
    this.#rules.reset();
    this.playback.reset();
    for (const entry of this.view.clips.values()) { entry.mixer.stopAllAction(); entry.playing = 0; }
    this.#hovered = null;
    this.view.rest();
    this.#physics?.dispose();
    this.#physics = this.#makePhysics?.() ?? null;
    this.#steps.reset();
    this.#stage = 'playing';
    this.#screen?.setPlaying(true);
    if (isGame(this.scene)) this.focus();
    this.#start();
    this.#scrub();
    this.#showScore();
  }

  #showScore(): void { this.#screen?.show((counter) => this.#rules.value(counter), this.#rules.secondsLeft); }

  trigger(event: SceneEvent): void {
    for (const it of this.scene.interactions) {
      if (this.#stage === 'playing' && sameEvent(it.when, event)) this.#react(it.do);
    }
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
    const p = this.view.object(nodeId).getWorldPosition(new Vector3()).project(this.view.camera);
    return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight };
  }

  dispose(): void {
    cancelAnimationFrame(this.#frame);
    this.#abort.abort();
    this.#screen?.dispose();
    this.#physics?.dispose();
    this.view.dispose();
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
    if (!this.#scrolled.length) return;
    const page = this.#options.scroller ?? document.scrollingElement!;
    const length = page.scrollHeight - page.clientHeight;
    let progress = length > 0 ? Math.min(Math.max(page.scrollTop / length, 0), 1) : 0;
    // Reduced motion: one still picture for each section, with nothing moving in between.
    const steps = Math.max(this.scene.page.sections.length - 1, 1);
    if (this.#calm) progress = Math.round(progress * steps) / steps;
    for (const { id, duration } of this.#scrolled) this.playback.seek(id, progress * duration);
    this.#wake();
  }

  #run(a: Action): void {
    switch (a.action) {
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

    if (this.#scrolled.length) {
      (this.#options.scroller ?? window).addEventListener('scroll', () => this.#scrub(), { signal, passive: true });
      window.addEventListener('resize', () => this.#scrub(), { signal });
    }
    on('pointerdown', (e) => { if (e.isPrimary && e.button === 0) this.#down = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    on('pointercancel', () => { this.#down = null; });
    on('pointerup', (e) => {
      const down = this.#down;
      if (!down || down.id !== e.pointerId) return;
      this.#down = null;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX) return;
      const node = this.#pick(e, this.#clickable);
      if (node) this.trigger({ event: 'click', node });
    });
    // Touch has no hover: a finger resting on something is about to tap it.
    on('pointermove', (e) => { if (e.pointerType === 'mouse') this.#hover(e); });
    on('pointerleave', () => this.#setHovered(null));
    on('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!this.scene.interactions.some((i) => i.when.event === 'key' && i.when.key === e.code)) return;
      e.preventDefault(); // Space would scroll the page.
      this.trigger({ event: 'key', key: e.code });
    });
  }

  #hover(e: PointerEvent): void {
    if (this.#clickable.size) this.canvas.style.cursor = this.#pick(e, this.#clickable) ? 'pointer' : '';
    if (this.#hoverable.size) this.#setHovered(this.#pick(e, this.#hoverable));
  }

  #setHovered(node: string | null): void {
    const before = this.#hovered;
    if (node === before) return;
    this.#hovered = node;
    if (before) this.trigger({ event: 'hoverEnd', node: before });
    if (node) this.trigger({ event: 'hoverStart', node });
  }

  /** The nearest visible thing under the pointer decides; whatever is behind it is not reachable. */
  #pick(e: PointerEvent, wanted: Set<string>): string | null {
    if (!wanted.size) return null;
    return this.view.pick(e.clientX, e.clientY).find((id) => wanted.has(id)) ?? null;
  }

  // Drawing

  /** Draws only while something moves, so a still scene costs a phone no battery. */
  #wake(): void {
    if (!this.#frame && !this.#abort.signal.aborted) this.#frame = requestAnimationFrame(this.#tick);
  }

  #advance(seconds: number): void {
    this.playback.advance(seconds);
    for (const entry of this.view.clips.values()) if (entry.playing) entry.mixer.update(seconds);
    if (this.#stage === 'playing') this.#rules.advance(seconds);
  }

  /** One even step of everything. Answers whether to go on with the next. */
  #step = (): boolean => {
    this.#advance(this.#steps.length);
    if (this.#stage === 'playing') {
      const { touched, fell } = this.#physics!.step(this.#screen?.controls ?? STILL);
      for (const node of touched) this.trigger({ event: 'touch', node });
      if (fell) this.trigger({ event: 'fall' });
    }
    return true;
  };

  #tick = (now: number): void => {
    this.#frame = 0;
    const gapMs = this.#last === null ? null : now - this.#last;
    // After a hidden tab, carry on from where it was instead of leaping ahead.
    const seconds = (Math.min(gapMs ?? 0, 100) / 1000) * this.#speed;
    if (this.#physics) this.#physics.show(this.#steps.run(seconds, this.#step));
    else this.#advance(seconds);
    const moving = this.#speed > 0 && (this.playback.active || [...this.view.clips.values()].some((c) => c.playing > 0)
      || (this.#stage === 'playing' && (this.#rules.waiting || !!this.#physics?.active)));
    if (this.#stage === 'playing') this.#showScore();
    this.view.draw();
    this.#last = moving ? now : null;
    const { calls, triangles } = this.view.renderer.info.render;
    this.#options.onFrame?.({ gapMs, drawCalls: calls, triangles });
    if (moving) this.#wake();
  };
}

const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => v === b[i]);

function sameEvent(a: SceneEvent, b: SceneEvent): boolean {
  if (a.event !== b.event) return false;
  if ('node' in a) return a.node === (b as typeof a).node;
  if ('key' in a) return a.key === (b as typeof a).key;
  return true;
}
