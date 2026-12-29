import {
  addCamera, addCounter, addMovement, addNode, addThing, addTimeline, canPlay, countLamps, join, nameOfKind, nearestToJoin, setKind, thingOf, CAMERA, flatten, freeId, MOST_CAMERAS, MOST_LAMPS, MOST_STOPS, parseScene, removeCounter,
  restValues, secondsOf, setKeys, setRole, updateCamera, updateCounter, updateNode, usesOfCamera, valuesAt, withDescendants,
  updateTimeline, detailAsset, detailOf, EVERYTHING, keyAfter, surfacesAnimated, type DetailOp, type DetailWork, type Spot, type Look as Surface, type Counter, type Kind, type KindName, type ReadyMade, type Movement, type NewNode, type Property, type Role, type Scene, type SceneNode, type Shot, type Stop, type Target, type Timeline, type Track, type Values,
} from '@veyra/core';
import { building, detailsIn, facesOf, filesIn, Making, MOST_VERSIONS, parseRecipe, resultsOf, same, shapeOp, spentIds, startWith, type Op, type Recipe, type Result, type Step, type Work } from '@veyra/core/recipe';
import { broughtIn, deleteVersion, mergingWith, openOf, openVersion, renameVersion, startVersion, versionsOf, type Merging, type Side } from '@veyra/core/versions';
import { atPace, learn, lookOf, styled, type Look } from '@veyra/core/style';
import { SCENES } from '@veyra/scenes';
import { readModel, type Model } from '@veyra/player/models';
import { Box3, Vector3 } from 'three';
import { fetchCharacter, type ReadyCharacter } from './characters.ts';
import { Clock } from './clock.ts';
import { checkDetail, checkSize } from './limits.ts';
import { CannotRepeat, Details, isStandIn, standIn, wasRefused } from './engine/details.ts';
import { ENGINE_VERSION, readManifest } from './engine/download.ts';
import { engineProblem, EngineStopped, type EngineState } from './engine/engine.ts';
import type { DetailedShape } from './engine/shape.ts';
import { packProject, PROJECT_FILE_SUFFIX, unpackProject } from './projectFile.ts';
import { meshOf, ofDetail, ofMesh, type Editable, type Mode, type Movement3, type Operation, type Shaping } from './shaping.ts';
import { plain, takenOut, working } from './recognise/apply.ts';
import type { Guess } from './recognise/index.ts';
import { Imported } from './recognise/models.ts';
import { StyleShelf } from './styles.ts';
import { ConflictError, ProjectStorage, type ProjectSummary } from './storage.ts';

export type Tool = 'translate' | 'rotate' | 'scale';
/** The four steps of making a scene, in the order they are usually taken. */
export type WorkMode = 'shape' | 'look' | 'animate' | 'play';
export type SaveState = 'saved' | 'saving' | 'conflict' | 'off';

export interface EditorState {
  /** Changes when a different project opens, so the view knows to start afresh. */
  projectId: string;
  scene: Scene;
  selection: string | null;
  /** A named piece of the selected model, chosen while animating. */
  part: string | null;
  /** The animation being edited. While one is open, changes are recorded into it at the playhead. */
  timelineId: string | null;
  /** What the properties are about when no object is selected: one camera, the journey, or the scene itself. */
  panel: { camera: string } | 'journey' | null;
  /** The parts being chosen while the selected shape is edited. */
  shaping: Shaping | null;
  /** How the scene was made. */
  steps: readonly Step[];
  results: readonly Result[];
  /** The step being looked back at. New changes are put in after it. Null at the end, where the scene is finished. */
  look: number | null;
  /** The step whose settings are open, by its id. */
  step: string | null;
  /** The step that is being given another part to work on, by its id. */
  mending: string | null;
  /** Every version of the scene, the oldest first, and which one is open. */
  versions: readonly { id: string; name: string; steps: number }[];
  version: string;
  /** Another version that stands beside this one, and what bringing it in would do. */
  compare: { id: string; name: string; scene: Scene; picks: Readonly<Record<string, Side>>; merging: Merging } | null;
  /** The model whose leaf, wheel or other part is being chosen in the picture. */
  pressing: string | null;
  /** What is being shown to move, without playing. */
  trying: string | null;
  /** Whether the engine for detailed shapes is here, or how far its download is. */
  engine: EngineState;
  /** What an author has to know before the engine is fetched or a shape gets more detail. */
  asking: { node: string; megabytes: number; animations: string[] } | null;
  /** What the engine is doing now, such as "Bevel Box". */
  working: string | null;
  /** Goes up whenever a detailed shape that was missing is there again. */
  restored: number;
  /** Goes up whenever more is known about an imported model. */
  looked: number;
  /** Whether the left side shows the history instead of the objects. */
  history: boolean;
  /** The camera being looked through instead of the free one. CAMERA is the scene's own. */
  through: string | null;
  /** The character that someone acts for, in front of the webcam. */
  acting: string | null;
  /** The scene is being filmed with a phone. */
  filming: boolean;
  /** A style being tried on the scene, or on one thing in it. It is only shown until it is kept. */
  styling: { on: string | null; amount: number; /** Shows the scene without it. */ before: boolean; look: Look | null; scene: Scene } | null;
  tool: Tool;
  /** Which step of the work is being done. It decides which tools are on screen, and never changes the scene. */
  mode: WorkMode;
  /** While the scene plays inside the 3D view: whether presses and keys play it, or change it as it goes on. */
  running: 'play' | 'change' | null;
  save: SaveState;
  undoLabel: string | null;
  redoLabel: string | null;
  notice: { text: string; bad: boolean; /** Something to do about it with one press. */ offer?: 'simplify' } | null;
}

const AUTOSAVE_MS = 400;
/** How long later steps may be done again before the picture gets its turn. */
const SLICE_MS = 12;
/** A saved scene may differ this much from a rebuilt one, because browsers round sines differently. */
const ROUNDING = 2e-5;
/** Models outside this range are usually in centimetres or millimetres, and would be lost on screen. */
const SENSIBLE_SIZE = { min: 0.1, max: 10, fit: 2 };

const STARTER = {
  formatVersion: 1, name: 'Untitled scene', background: '#4a4d54',
  camera: { position: [3.5, 2.8, 6], target: [0, 0.5, 0], fov: 36 },
  nodes: [
    { id: 'node-1', name: 'Sky light', light: { type: 'ambient', ground: '#a9adb8', intensity: 1.6 } },
    { id: 'node-2', name: 'Sun', position: [3, 6, 4], light: { type: 'sun', intensity: 2.4 } },
    { id: 'node-3', name: 'Floor', rotation: [-90, 0, 0], scale: [60, 60, 1], shape: { type: 'plane', color: '#5d6169' } },
    { id: 'node-4', name: 'Box', position: [0, 0.5, 0], shape: { type: 'box', color: '#f2f2f0' } },
  ],
};

/** All editor state and every change to it. The interface only reads this and calls its methods. */
export class EditorStore {
  #state: EditorState;
  #listeners = new Set<() => void>();
  #making: Making;
  /** Changed steps whose results are still being worked out. */
  #rebuild: { label: string; steps: readonly Step[]; mergeKey?: string } | null = null;
  #rebuilding = false;
  /** Goes up when something else has to come first, so work that was begun before is dropped. */
  #turn = 0;
  #storage: ProjectStorage | null = null;
  #revision = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Saves run one after another, or a slow one could finish last and win. */
  #saving: Promise<void> = Promise.resolve();
  #savedRecipe: Recipe | null = null;

  /** Kept for the whole session, even when unused, so undo can bring a model back. */
  readonly files = new Map<string, ArrayBuffer>();
  readonly models = new Map<string, Model>();
  readonly clock = new Clock();
  readonly #details = new Details(this.files, this.models, () => this.#set({ engine: this.#details.engine.state }), () => this.#engineStopped());
  /** The styles that the author has learned or was given. */
  readonly styles = new StyleShelf();

  private constructor(storage: ProjectStorage | null) {
    this.#storage = storage;
    this.styles.subscribe(() => this.#restyle({}));
    this.#making = new Making(startWith(parseScene(STARTER)));
    this.#state = {
      projectId: '', scene: this.#making.scene, steps: this.#making.recipe.steps, results: this.#making.results, look: null, step: null, mending: null, history: false, selection: null, part: null, timelineId: null,
      ...versionsState(this.#making.recipe), compare: null, pressing: null, trying: null, acting: null, filming: false, styling: null, looked: 0,
      engine: { is: 'off' }, asking: null, working: null, restored: 0,
      panel: null, through: null, shaping: null, tool: 'translate', mode: 'shape', running: null,
      save: storage ? 'saved' : 'off', undoLabel: null, redoLabel: null, notice: null,
    };
  }

  /** Opens the project worked on last, or the example on a first visit. */
  static async start(example: () => Promise<ArrayBuffer>): Promise<EditorStore> {
    const storage = await ProjectStorage.open().catch(() => null);
    const store = new EditorStore(storage);
    const [latest] = (await storage?.list().catch(() => [])) ?? [];
    try {
      if (latest) await store.openProject(latest.id);
      else await store.#openPacked(await example());
    } catch (e) {
      await store.newProject();
      store.notify(messageOf(e), true);
    }
    return store;
  }

  get state(): EditorState { return this.#state; }
  getState = (): EditorState => this.#state;
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  notify(text: string, bad = false, offer?: 'simplify'): void { this.#set({ notice: { text, bad, ...(offer ? { offer } : {}) } }); }
  dismissNotice(): void { this.#set({ notice: null }); }
  select(selection: string | null): void {
    if (selection === this.#state.selection && !this.#state.panel) return;
    this.#making.seal();
    this.#set({ selection, part: null, panel: null, shaping: null, through: this.#state.timelineId ? this.#state.through : null });
  }
  setTool(tool: Tool): void { this.#set({ tool }); }
  selectPart(part: string | null): void { this.#making.seal(); this.#set({ part }); }
  lookThrough(through: string | null): void { this.#set({ through, running: through ? null : this.#state.running }); }

  /** Entering Animate opens an animation. Leaving it closes the animation, so nothing is recorded by accident. */
  setMode(mode: WorkMode): void {
    if (mode === this.#state.mode) return;
    const { selection, panel, scene } = this.#state;
    if (mode === 'animate') this.stopComparing();
    if (mode === 'animate') this.stopPlay(); // Recording needs everything to stand still.
    if (mode === 'animate') this.openTimeline(scene.timelines[0]?.id ?? null); else if (this.#state.timelineId) this.openTimeline(null);
    this.#making.seal();
    this.#set({ mode, selection, panel, shaping: null });
  }

  // Playing inside the studio

  startPlay(): void {
    if (this.#state.timelineId || this.#state.mode === 'animate') { this.openTimeline(null); this.#set({ mode: 'play' }); }
    this.#making.seal();
    this.lookAt(null);
    this.stopComparing();
    this.#set({ running: 'play', through: null, shaping: null, notice: null });
  }
  /** Decides what presses and keys do while it runs. */
  setHands(running: 'play' | 'change'): void { if (this.#state.running) this.#set({ running, shaping: running === 'play' ? null : this.#state.shaping }); }
  stopPlay(why?: string): void {
    if (!this.#state.running) return;
    this.#set({ running: null, ...(why ? { notice: { text: why, bad: false } } : {}) });
  }

  // Editing a shape

  get shaped(): SceneNode | null {
    const node = this.#state.shaping && this.#state.scene.nodes.find((n) => n.id === this.#state.selection);
    return node?.shape || detailOf(node?.asset) ? node! : null;
  }
  /** The parts of the shape being edited. Null while a detailed one is still being fetched. */
  get editable(): Editable | null {
    const node = this.shaped, detail = this.detail;
    return node?.shape ? ofMesh(meshOf(node)) : detail && ofDetail(detail);
  }
  /** The detailed shape being edited, if it is at hand. */
  get detail(): DetailedShape | null {
    const key = detailOf(this.shaped?.asset);
    return key ? this.#details.shape(key) : null;
  }
  startShaping(): void {
    const node = this.#state.scene.nodes.find((n) => n.id === this.#state.selection);
    if (detailOf(node?.asset)) return void this.#editDetail(node!.id);
    this.#shape();
  }
  #shape(): void { this.#making.seal(); this.#set({ running: this.#state.running && 'change', shaping: { mode: 'face', chosen: [], several: false } }); }
  stopShaping(): void {
    this.#making.seal();
    if (this.#state.mending) this.lookAt(null);
    this.#set({ shaping: null });
  }
  setShapeMode(mode: Mode): void {
    const { shaping } = this.#state;
    if (shaping && this.editable) this.#set({ shaping: this.editable.inMode(shaping, mode) });
  }
  chooseSeveral(several: boolean): void { this.#set({ shaping: { ...this.#state.shaping!, several } }); }
  /** Chooses one part instead of the others, or adds it to them. Pressing a chosen part again lets go of it. */
  choosePart(part: string | null, together = this.#state.shaping?.several ?? false): void {
    const { shaping } = this.#state;
    if (!shaping) return;
    this.#making.seal();
    const { chosen } = shaping;
    const next = part === null ? (together ? chosen : [])
      : !together ? [part]
        : chosen.includes(part) ? chosen.filter((p) => p !== part) : [...chosen, part];
    this.#set({ shaping: { ...shaping, chosen: next } });
    // A step that worked on one part has its answer with one press.
    const mending = this.#state.steps.find((s) => s.id === this.#state.mending)?.op;
    if (part !== null && !together && mending?.do === 'shape' && Math.max(mending.target.faces.length * Number(mending.target.mode === 'face'), mending.target.meet?.length ?? 0) === 1) this.mended();
  }
  chooseAllParts(): void {
    const { shaping } = this.#state;
    if (this.editable) this.#set({ shaping: { ...shaping!, chosen: this.editable.parts(shaping!.mode) } });
  }
  /** Goes to the part after the one chosen last, or before it. */
  stepPart(by: 1 | -1): void {
    const { mode, chosen, several } = this.#state.shaping!;
    const parts = this.editable?.parts(mode) ?? [];
    const last = chosen.length ? parts.indexOf(chosen.at(-1)!) : by > 0 ? -1 : 0;
    for (let i = 1; i <= parts.length; i++) {
      const next = parts[(last + by * i + parts.length * i) % parts.length]!;
      if (!several || !chosen.includes(next)) return this.choosePart(next);
    }
  }
  /** Carries out an operation on the chosen parts, and chooses what it made. */
  operate(label: string, operation: Operation, amount: number): void {
    const { shaping } = this.#state;
    if (!shaping || !this.shaped) return;
    this.#making.seal();
    const work: Work = operation === 'delete' || operation === 'fill' ? { do: operation } : { do: operation, amount };
    if (!this.shaped.shape) return this.#want({ label, work: () => work, choose: true });
    this.#work(label, work, undefined, (chosen) => ({ ...shaping, mode: 'face', chosen }));
  }
  /** Gives the chosen faces a colour of their own, or with null the colour of the whole shape. */
  paintParts(color: string | null): void {
    if (this.shaped && !this.shaped.shape) return this.#want({ label: color ? 'Colour faces of' : 'Uncolour faces of', work: () => ({ do: 'paint', color }), mergeKey: color ? 'paint' : undefined });
    this.#work(color ? 'Colour faces of' : 'Uncolour faces of', { do: 'paint', color }, color ? 'paint' : undefined);
  }
  moveParts(label: string, movement: Movement3 & { within?: [number, number, number] }, mergeKey?: string): void {
    if (!this.#state.shaping?.chosen.length || !this.shaped) return;
    if (this.shaped.shape) this.#work(label, { do: 'move', ...movement }, mergeKey); else this.#want({ label, work: () => ({ do: 'move', ...movement }), mergeKey });
  }
  /** Puts the middle of the chosen parts somewhere along one axis. */
  placeParts(axis: 0 | 1 | 2, to: number): void {
    const node = this.shaped, key = `middle.${axis}`;
    if (!node) return;
    // Worked out when its turn comes, because the parts may have moved by then.
    const by = (): [number, number, number] => {
      const from = this.editable!.middle(this.#state.shaping!, node.scale)[axis];
      return [0, 1, 2].map((a) => (a === axis ? to - from : 0)) as [number, number, number];
    };
    if (node.shape) this.moveParts('Move part of', { by: by() }, key); else if (this.#state.shaping!.chosen.length) this.#want({ label: 'Move part of', work: () => ({ do: 'move', by: by() }), mergeKey: key });
  }
  #work(label: string, work: Work, mergeKey?: string, choose?: (made: string[]) => Shaping): void {
    const node = this.shaped;
    if (!node || this.#state.mending) return; // Parts are being chosen for another step then.
    const op = shapeOp(this.#state.scene, node.id, this.#state.shaping!, work);
    if (!this.#make(`${label} ${this.nameOf(node.id)}`, op, mergeKey && `${node.id}.${mergeKey}`)) return;
    const { recipe: { steps }, look } = this.#making;
    // Set together with the shape, or the chosen numbers would for a moment mean other parts.
    if (choose) this.#state = { ...this.#state, notice: null, shaping: choose(facesOf(steps[look ?? steps.length - 1]!.op).map(String)) };
    this.#afterHistory();
  }

  // Detailed shapes

  /** What the surface of a detailed shape is like, apart from faces that have their own. */
  lookOf(node: SceneNode): Surface | null { return detailOf(node.asset) ? (this.models.get(node.asset!)?.root.userData.look as Surface | undefined) ?? null : null; }
  isDetailed(node: SceneNode): boolean { return detailOf(node.asset) !== null; }
  /** The finished scene for visitors. Fails while something in it is still missing. */
  toShow(): Scene {
    const { finished } = this, missing = finished.nodes.filter((n) => detailOf(n.asset) && this.#details.isMissing(detailOf(n.asset)!));
    if (missing.length) throw new Error(`${missing.map((n) => n.name || n.id).join(', ')} still has to be worked out. ${engineProblem() ?? 'Wait until that is done, then try again.'}`);
    return finished;
  }
  /** Changes the surface of a detailed shape, or of its chosen faces while it is being edited. */
  changeLook(label: string, look: Partial<Surface>, mergeKey?: string): void {
    this.#want({ label, work: () => ({ do: 'look', look }), mergeKey: mergeKey && `look.${mergeKey}`, everywhere: !this.#state.shaping?.chosen.length });
  }
  /** Tools that change a detailed shape everywhere. */
  rework(label: string, work: Extract<DetailWork, { do: 'smooth' | 'divide' | 'simplify' }>): void { this.#want({ label, work: () => work, everywhere: true }); }

  /** Turns a shape into a detailed one, after asking about anything that the author should know first. */
  async addDetail(id: string): Promise<void> {
    const problem = engineProblem();
    if (problem) return this.notify(problem);
    const animations = surfacesAnimated(this.#state.scene, id), megabytes = await this.#toFetch();
    if (megabytes === null) return;
    if (animations.length || megabytes) this.#set({ asking: { node: id, megabytes, animations } }); else await this.#beginDetail(id);
  }
  /** Answers the question that addDetail() or opening a detailed shape has put. */
  async answer(yes: boolean): Promise<void> {
    const { asking } = this.#state, waiting = this.#waiting;
    this.#waiting = null;
    this.#set({ asking: null });
    if (!yes || !asking) return waiting?.('The author said no to the download of the engine.');
    try {
      await this.#details.engine.start();
    } catch (e) { waiting?.(`The engine did not start. ${messageOf(e)}`); return this.#engineFailed(e); }
    if (waiting) { waiting(null); return void this.#restore(); }
    const node = this.#state.scene.nodes.find((n) => n.id === asking.node);
    if (node?.shape) await this.#beginDetail(node.id); else if (node && this.#state.selection === node.id) await this.#editDetail(node.id);
    void this.#restore();
  }
  /** Whoever works in the author's place and cannot go on before the engine is here. */
  #waiting: ((why: string | null) => void) | null = null;
  /** Makes sure that the engine is here, and asks the author before anything is downloaded. Answers with why it is not. */
  async needEngine(node: string): Promise<string | null> {
    const problem = engineProblem();
    if (problem) return problem;
    let megabytes: number;
    try {
      if (!(await this.#details.engine.needsDownload())) return null;
      megabytes = Math.ceil(Object.values((await readManifest()).files).reduce((sum, f) => sum + f.bytes, 0) / 1e6);
    } catch (e) { return messageOf(e); }
    this.#waiting?.('Something else asked for the engine.');
    return new Promise((done) => { this.#waiting = done; this.#set({ asking: { node, megabytes, animations: [] } }); });
  }
  /** Work of the engine for someone who waits for the end of it. It needs no selection, and problems are answered, not shown. */
  engineWork(node: string, label: string, work: DetailWork, target: Spot = EVERYTHING): Promise<Outcome> {
    return new Promise((settled) => {
      this.#wanted.push({ node, label, work: () => work, target, settled });
      if (!this.#engaged) void this.#workOff();
    });
  }
  /** The parts of any detailed shape, fetched from the engine if they are not at hand. */
  async detailAt(id: string): Promise<DetailedShape | null> {
    const key = detailOf(this.#state.scene.nodes.find((n) => n.id === id)?.asset);
    return key ? this.#details.shape(key) ?? this.#details.open(key, this.#origins) : null;
  }
  /** Ends the engine as a crash would. Used by the browser tests. */
  breakEngine(): void { this.#details.engine.break(); }
  /** Stops the download of the engine. */
  cancelEngine(): void { this.#details.engine.cancel(); }

  /** How many megabytes have to be fetched first, or null when even that cannot be found out. */
  async #toFetch(): Promise<number | null> {
    try {
      if (!(await this.#details.engine.needsDownload())) return 0;
      return Math.ceil(Object.values((await readManifest()).files).reduce((sum, f) => sum + f.bytes, 0) / 1e6);
    } catch (e) { this.notify(messageOf(e), true); return null; }
  }
  async #beginDetail(id: string): Promise<void> {
    if (this.#state.selection !== id) this.select(id);
    this.#want({ label: 'Add detail to', work: () => ({ do: 'begin' }), everywhere: true, then: () => this.#shape() });
  }
  async #editDetail(id: string): Promise<void> {
    const problem = engineProblem();
    if (problem) return this.notify(problem);
    const megabytes = await this.#toFetch();
    if (megabytes) return this.#set({ asking: { node: id, megabytes, animations: [] } });
    if (megabytes === null || !(await this.#fetchDetail(id)) || this.#state.selection !== id) return;
    this.#shape();
  }
  /** Gets the parts of a detailed shape from the engine. */
  async #fetchDetail(id: string): Promise<boolean> {
    const { projectId, scene } = this.#state, key = detailOf(scene.nodes.find((n) => n.id === id)?.asset);
    if (!key) return false;
    try {
      this.#set({ working: `Open ${this.nameOf(id)}` });
      await this.#details.open(key, this.#origins);
      return this.#state.projectId === projectId;
    } catch (e) { this.#engineFailed(e); return false; } finally { this.#set({ working: null }); }
  }
  get #origins() { return detailsIn(this.#making.recipe).origins; }

  /** Work that waits for the engine. What it does is only settled when its turn comes. */
  #wanted: Wanted[] = [];
  #engaged = false;
  /** Goes up when work that the engine has begun is not wanted any more. */
  #called = 0;

  #want(wanted: Omit<Wanted, 'node'>): void {
    const { selection: node, mending } = this.#state, last = this.#wanted.at(-1);
    if (!node || mending) return;
    // While a value is dragged, only the newest one still matters.
    if (wanted.mergeKey && last?.mergeKey === wanted.mergeKey && last.node === node) this.#wanted.pop();
    this.#wanted.push({ ...wanted, node });
    if (!this.#engaged) void this.#workOff();
  }
  async #workOff(): Promise<void> {
    this.#engaged = true;
    for (let next = this.#wanted.shift(); next; next = this.#wanted.shift()) {
      const called = this.#called;
      let end: Outcome = { why: CALLED_OFF };
      try { end = await this.#workOn(next) ?? end; } catch (e) {
        end = { why: messageOf(e) };
        if (called === this.#called) { this.#dropWanted(end.why!); this.#engineFailed(e); }
      }
      next.settled?.(end);
    }
    this.#engaged = false;
    this.#set({ working: null });
    void this.#keepSources();
  }
  #dropWanted(why: string): void {
    const dropped = this.#wanted;
    this.#wanted = [];
    for (const { settled } of dropped) settled?.({ why });
  }
  /** Answers with how it ended, or with nothing when it was not wanted any more. */
  async #workOn({ node: id, label, work, mergeKey, everywhere, target: given, choose, then, settled }: Wanted): Promise<Outcome | void> {
    const no = (why: string, bad = false, offer?: 'simplify'): Outcome => { if (!settled) this.notify(why, bad, offer); return { why }; };
    const { scene, shaping, projectId } = this.#state, called = this.#called, node = scene.nodes.find((n) => n.id === id);
    if (!node) return;
    const name = `${label} ${this.nameOf(id)}`, joined = mergeKey && `${id}.${mergeKey}`;
    this.#set(settled ? { working: name } : { working: name, notice: null });
    let target = given ?? EVERYTHING, hint: number[] | undefined;
    if (!everywhere && !given) {
      if (!this.detail && !(await this.#fetchDetail(id))) return;
      const chosen = shaping!.chosen.map(Number), spot = this.detail!.describe(shaping!.mode, chosen);
      if (!spot) return no('Choose fewer parts, or all of them. A step can remember up to 5,000.');
      target = spot;
      if (spot.parts) hint = chosen;
      // Nothing chosen means everything only where the studio's own tools read it that way.
    }
    const op: DetailOp = { do: 'engine', node: id, target, work: work(), by: ENGINE_VERSION };
    for (;;) {
      const plan = this.#making.plan(op, joined), from = plan.scene.nodes.find((n) => n.id === id)!, key = keyAfter(from, plan.op);
      if (!key) return no('There is no shape here that the engine can work on.');
      const done = await this.#details.step(plan.op, from, key, this.#origins, plan.op === op ? hint : undefined);
      const now = this.#state.scene.nodes.find((n) => n.id === id);
      if (called !== this.#called || this.#state.projectId !== projectId || now?.asset !== node.asset || now?.shape !== node.shape) return;
      if (wasRefused(done)) return no(done.why, false, done.tooMuch && node.asset ? 'simplify' : undefined);
      const again = this.#making.plan(op, joined);
      if (keyAfter(again.scene.nodes.find((n) => n.id === id)!, again.op) !== key) continue; // Something else was finished meanwhile.
      const total = this.finished.assets.reduce((sum, a) => sum + (a.id === node.asset ? 0 : this.files.get(a.file)?.byteLength ?? 0), 0);
      try { checkSize('This shape', this.files.get(detailAsset(key).file)!.byteLength, total); } catch (e) { return no(messageOf(e), true); }
      const mark = this.#try(name, op, joined);
      if (mark) return no(mark, true);
      if (settled) this.#letGoOf(id);
      if (choose) this.#state = { ...this.#state, shaping: { ...this.#state.shaping!, mode: 'face', chosen: done.faces.map(String) } };
      this.#afterHistory();
      then?.();
      return { step: this.#newest, faces: done.faces };
    }
  }
  /** Forgets work that has not been finished yet. Answers whether there was any. */
  #callOff(): boolean {
    if (!this.#engaged) return false;
    this.#called++;
    this.#dropWanted(CALLED_OFF);
    this.#set({ working: null });
    return true;
  }
  /** Stores what the shapes of the scene can be edited from. It is only read when a project is opened again. */
  async #keepSources(): Promise<void> {
    let more = false;
    for (const { id } of this.#state.scene.assets) {
      const key = detailOf(id);
      if (key && await this.#details.keepSource(key).catch(() => false)) more = true;
      if (this.#engaged) return; // Whatever comes next is more urgent, and ends here again.
    }
    if (!more) return;
    this.#details.prune(detailsIn(this.#making.recipe).kept, new Set(this.#state.scene.assets.flatMap((a) => detailOf(a.id) ?? [])));
    this.#savedRecipe = null; // The file is new, although no step is.
    this.#scheduleSave();
  }
  #engineFailed(e: unknown): void {
    if (e instanceof DOMException && e.name === 'AbortError') return;
    if (e instanceof EngineStopped) {
      this.notify('The engine stopped and is starting again. Everything that was finished is still there. Do the last change once more.', true);
      return void this.#details.engine.start().catch((problem) => this.notify(messageOf(problem), true));
    }
    this.notify(messageOf(e), true);
  }
  #engineStopped(): void { this.#set({ engine: this.#details.engine.state }); }

  /** Puts something in place of the detailed shapes that are not there, and has them made again. */
  #standIn(...scenes: Scene[]): void {
    let missing = false;
    for (const { nodes } of scenes) for (const { id, asset } of nodes) {
      if (!detailOf(asset)) continue;
      if (!this.models.has(asset!)) {
        const last = this.#state.scene.nodes.find((n) => n.id === id)?.asset;
        this.models.set(asset!, standIn(last && last !== asset && detailOf(last) ? this.models.get(last) : undefined));
      }
      missing ||= isStandIn(this.models.get(asset!)!);
    }
    if (missing) setTimeout(() => void this.#restore());
  }
  #restoring = false;
  async #restore(): Promise<void> {
    if (this.#restoring) return;
    this.#restoring = true;
    const failed = new Set<string>();
    try {
      for (;;) {
        const { scene, compare, projectId } = this.#state;
        const node = [scene, this.finished, ...(compare ? [compare.scene] : [])].flatMap((s) => s.nodes).find((n) => detailOf(n.asset) && !failed.has(n.asset!) && this.models.has(n.asset!) && isStandIn(this.models.get(n.asset!)!));
        if (!node) return;
        const key = detailOf(node.asset)!, name = node.name || node.id, origins = this.#origins;
        failed.add(node.asset!); // Until it has worked, so that nothing is tried for ever.
        if (this.#details.isMissing(key)) {
          const problem = engineProblem();
          if (problem) { this.notify(`${name} has to be worked out again, which this browser cannot do. An outline stands in for it, and its steps are kept. ${problem}`, true); continue; }
          if (await this.#details.engine.needsDownload()) { this.#set({ asking: { node: node.id, megabytes: await this.#toFetch() ?? 0, animations: [] } }); return; }
          this.#set({ working: `Work out ${name}` });
        }
        const differs = this.#details.isMissing(key) && this.#details.mayDiffer(key, origins);
        try {
          await this.#details.restore(key, origins);
          if (this.#state.projectId !== projectId) return;
          this.#set({ restored: this.#state.restored + 1 });
          this.#savedRecipe = null; // Its file may be new, although no step is.
          void this.#keepSources();
          if (differs) this.notify(`${name} was worked out again. It may look slightly different, because simplifying never gives exactly the same shape.`);
          this.#scheduleSave();
        } catch (e) {
          if (this.#state.projectId !== projectId) return;
          if (!(e instanceof CannotRepeat)) { this.#engineFailed(e); continue; }
          const step = this.#state.steps.find((s) => s.op === e.op)?.label ?? 'A step';
          if (!this.#making.undo()) { this.notify(`${name} could not be worked out again, because “${step}” does not fit any more. An outline stands in for it.`, true); continue; }
          this.#stepped();
          this.notify(`“${step}” does not fit the changed shape, so the change was taken back. ${e.why}`, true);
        }
      }
    } finally { this.#restoring = false; if (!this.#engaged) this.#set({ working: null }); }
  }

  // Games

  /** The first player gets the ground to stand on, or the first try of every new game would be a fall. */
  setRole(id: string, role: Role): void {
    const next = setRole(this.#state.scene, id, role);
    const { scene, grounds } = role === 'player' && !this.#state.scene.player ? grounded(next, id) : { scene: next, grounds: '' };
    this.commit(`Change the part of ${this.nameOf(id)}`, scene);
    if (grounds) this.notify(`${grounds} became solid too, so the player has something to stand on.`);
  }

  // Things that work

  addThing(is: ReadyMade, at: [number, number, number]): string | null {
    if (is === 'lamp' && !this.#lampFits()) return null;
    const { scene: next, id } = addThing(this.#state.scene, is, at, this.#spent);
    const { scene: standing, grounds } = NEEDS_GROUND.has(is) ? grounded(next, id) : { scene: next, grounds: '' };
    // A new switch works the nearest thing that no other one does, so that it does something at once.
    const joined = is === 'switch' ? nearestToJoin(standing, id) : null;
    const scene = this.#mine(joined ? join(standing, id, [joined.id]) : standing, id);
    this.commit(`Add ${nameOfKind(is).toLowerCase()}`, scene);
    this.select(id);
    if (grounds) this.notify(`${grounds} became solid too, so the ${nameOfKind(is).toLowerCase()} has something to stand on.`);
    if (is === 'switch') this.notify(joined ? `The switch works ${this.nameOf(joined.id)}. Choose what else it works on the right.` : 'Add a lamp, a fan or a door, then choose here what the switch works.');
    return id;
  }
  setKind(id: string, is: KindName | null): void {
    const { scene } = this.#state;
    const name = this.nameOf(id);
    if (is && !canPlay({ is } as Kind) && scene.player && withDescendants(scene, id).has(scene.player.node)) {
      return this.notify(`${name} is the player, or has the player inside it, so it cannot be ${aKind(is)}.`);
    }
    if (this.isOneModel(id)) return void this.#setKindOfModel(id, is).catch((e) => this.notify(messageOf(e), true));
    const next = setKind(scene, id, is, this.#spent);
    if (typeof next === 'string') return this.notify(next);
    // Someone has to walk for a character to show it.
    const played = is === 'character' && !scene.player ? setRole(next, id, 'player') : next;
    this.commit(is ? `Make ${name} ${aKind(is)}` : `Make ${name} just an object`, (is && NEEDS_GROUND.has(is)) || played !== next ? grounded(played, id).scene : played);
    if (played !== next) this.notify(`${name} is the player now, so visitors walk around as it.`);
  }
  changeKind(id: string, change: Partial<Kind>, mergeKey?: string): void {
    const { kind } = this.#state.scene.nodes.find((n) => n.id === id)!;
    this.change(id, `Change ${this.nameOf(id)}`, { kind: { ...kind!, ...change } as Kind }, mergeKey);
    this.#rememberTurn(id, change);
  }

  // Imported models that work by themselves

  /** Finds out what a model could be, when its project was opened again. */
  lookIntoModel(node: SceneNode): void { if (this.isOneModel(node.id) && !this.importedFrom(node)) void this.#lookAtModel(node).catch(() => {}); }

  /** What was found out about the models of this scene, by asset. */
  #imported = new Map<string, Imported>();

  importedFrom(node: SceneNode): Imported | null { return (node.asset && this.#imported.get(node.asset)) || null; }
  /** A model that nobody has put other things into, so what moves has to be found inside its file. */
  isOneModel(id: string): boolean {
    const { scene } = this.#state, out = new Set(takenOut(scene, id)), node = scene.nodes.find((n) => n.id === id);
    return !!node?.asset && !detailOf(node.asset) && !node.parts && !scene.nodes.some((n) => n.parent === id && !n.light && !out.has(n));
  }
  async #lookAtModel(node: SceneNode): Promise<Imported> {
    const { file } = this.#state.scene.assets.find((a) => a.id === node.asset)!;
    let found = this.importedFrom(node);
    if (!found) this.#imported.set(node.asset!, found = new Imported(node.asset!, { file: node.name ?? file.replace(/^.*\/|\.glb$/gi, ''), bytes: this.files.get(file)! }));
    await found.look();
    this.#set({ looked: this.#state.looked + 1 });
    return found;
  }

  /** Says what an imported model seems to be. When that is sure, or was said before, it becomes one at once, as a step that can be undone. */
  async #recognise(id: string): Promise<void> {
    const { projectId, scene } = this.#state, node = scene.nodes.find((n) => n.id === id)!, name = this.nameOf(id);
    const found = await this.#lookAtModel(node), now = this.#state.scene.nodes.find((n) => n.id === id);
    if (this.#state.projectId !== projectId || now !== node) return; // Something else was done with it meanwhile.
    const { told } = found, guess = told === undefined ? found.guesses.find((g) => g.sure) : told;
    if (!guess || !await this.#workOut(id, found, guess, `Recognise ${name} as ${aKind(guess.is)}`)) return;
    found.now = guess;
    const more = guess.is === 'character' ? ' To walk as it, make it the player under Play.' : '';
    const several = this.#state.scene.nodes.find((n) => n.id === id)?.kind ? null : SEVERAL[guess.is];
    this.notify(`${name} ${several ? `has ${guess.parts.length} ${several} that work` : `works as ${aKind(guess.is)}`} now. ${told ? 'You said so before.' : guess.why}${more} Undo makes it a plain model.`);
  }
  async #setKindOfModel(id: string, is: KindName | null): Promise<void> {
    const node = this.#state.scene.nodes.find((n) => n.id === id)!, name = this.nameOf(id), found = await this.#lookAtModel(node);
    if (!is) {
      this.commit(`Make ${name} just an object`, plain(this.#state.scene, id));
      return found.tell(null);
    }
    const guess = found.guesses.find((g) => g.is === is) ?? await found.choose(is);
    if (typeof guess === 'string') {
      // Its parts can still be pressed one by one.
      if (is === 'car') this.startPressing(id);
      return this.notify(is === 'car' ? `${guess.split('. ')[0]}. Press a wheel in the picture, if there are any.` : guess);
    }
    if (await this.#workOut(id, found, guess, `Make ${name} ${aKind(is)}`)) found.tell(guess);
    const { scene } = this.#state;
    if (is !== 'character' || scene.player) return;
    this.commit(`Play as ${name}`, grounded(setRole(scene, id, 'player'), id).scene);
    this.notify(`${name} is the player now, so visitors walk around as it.`);
  }
  /** The next press on the picture chooses what moves in this model. Further ones add to that, or take away again. */
  startPressing(id: string | null): void { this.#pressed = false; this.#set({ pressing: id, trying: null }); }
  #pressed = false;
  /** Shows how something moves, until it has been seen or null says to stop. */
  tryOut(trying: string | null): void { if (trying !== this.#state.trying) this.#set({ trying, pressing: null }); }
  /** Takes the place in the model that somebody pressed for its leaf, its wheel or whatever else moves. */
  async pressPart(at: [number, number, number]): Promise<void> {
    const id = this.#state.pressing, node = this.#state.scene.nodes.find((n) => n.id === id);
    if (!id || !node?.asset) return;
    const name = this.nameOf(id), found = await this.#lookAtModel(node), is = this.kindOfModel(node) ?? 'car';
    const before = found.now?.is === is ? found.now : await found.choose(is);
    const guess = await found.press(typeof before === 'string' ? { is, sure: false, why: '', parts: [] } : this.#pressed ? before : { ...before, parts: [] }, at);
    if (typeof guess === 'string') return this.notify(guess);
    if (!await this.#workOut(id, found, guess, `Choose what moves in ${name}`)) return;
    found.tell(guess);
    this.#pressed = true;
    if (!canBeSeveral(is)) this.#set({ pressing: null });
  }
  /** What a model is, also when it holds several of those, like a double door. */
  kindOfModel(node: SceneNode): KindName | null {
    return node.kind?.is ?? takenOut(this.#state.scene, node.id)[0]?.kind?.is ?? null;
  }

  /** Takes a model apart as a guess says, and sets it to work. */
  async #workOut(id: string, found: Imported, guess: Guess, label: string): Promise<boolean> {
    const project = this.#state.projectId, apart = await found.apart(guess);
    if (typeof apart === 'string') { this.notify(`${this.nameOf(id)} stays as it was. ${apart}`); return false; }
    let { asset } = found;
    const entry = () => this.#state.scene.assets.find((a) => a.id === this.#state.scene.nodes.find((n) => n.id === id)?.asset);
    let file = [...this.files].find(([, bytes]) => bytes === found.model.bytes)?.[0] ?? entry()?.file ?? '';
    if (apart.bytes) {
      const model = await readModel(apart.bytes, file);
      file = this.#freePath(`${file.replace(/^assets\/|\.glb$/gi, '')}-parts`);
      asset = freeId([...this.models.keys()].map((key) => ({ id: key })), 'asset', this.#spent);
      this.files.set(file, apart.bytes);
      this.models.set(asset, model);
      this.#imported.set(asset, found);
    }
    const node = this.#state.scene.nodes.find((n) => n.id === id);
    if (!node?.asset || this.#state.projectId !== project) return false;
    const whole = plain(this.#state.scene, id), before = node.asset;
    const swapped: Scene = {
      ...whole, assets: whole.assets.some((a) => a.id === asset) ? whole.assets : [...whole.assets, { id: asset, file }],
      nodes: whole.nodes.map((n) => (n.id !== id ? n : { ...n, asset, ...(SOLID.has(guess.is) && !n.body && whole.player?.node !== id ? { body: 'solid' as const } : {}) })),
    };
    const made = working(swapped, id, apart.guess, this.#spent);
    if (typeof made === 'string') { this.notify(made); return false; }
    const joined = guess.is === 'switch' ? nearestToJoin(made, id) : null;
    const used = joined ? join(made, id, [joined.id]) : made;
    // The file it had is still in the history, for undo.
    const tidy = used.nodes.some((n) => n.asset === before) ? used : { ...used, assets: used.assets.filter((a) => a.id !== before) };
    this.commit(label, NEEDS_GROUND.has(guess.is) ? grounded(tidy, id).scene : tidy);
    return true;
  }
  /** Remembers which way round something turns, when that was put right by hand. */
  #rememberTurn(id: string, change: Partial<Kind>): void {
    if (!('hinge' in change || 'axle' in change || 'front' in change)) return;
    const { scene } = this.#state, node = scene.nodes.find((n) => n.id === id)!, thing = node.parts ? scene.nodes.find((n) => n.id === node.parent) : node;
    const found = thing && this.importedFrom(thing), guess = found?.now;
    if (!found || !guess || guess.is !== node.kind?.is) return;
    const which = thing === node ? 0 : takenOut(scene, thing!.id).indexOf(node);
    found.tell({ ...guess, ...(thing === node ? change : {}), parts: guess.parts.map((p, i) => (i === which ? { ...p, ...('front' in change ? {} : change) } : p)) } as Guess);
  }
  #freePath(slug: string): string {
    let path = `assets/${slug}.glb`;
    for (let i = 2; this.files.has(path); i++) path = `assets/${slug}-${i}.glb`;
    return path;
  }
  changePlayer(change: Partial<NonNullable<Scene['player']>>, mergeKey?: string): void {
    const { scene } = this.#state;
    this.commit('Change the player', { ...scene, player: { ...scene.player!, ...change } }, mergeKey && `player.${mergeKey}`);
  }
  addCounter(): void { this.commit('Add counter', addCounter(this.#state.scene, this.#spent).scene); }
  changeCounter(id: string, change: Partial<Omit<Counter, 'id'>>, mergeKey?: string): void {
    this.commit('Change counter', updateCounter(this.#state.scene, id, change), mergeKey && `${id}.${mergeKey}`);
  }
  removeCounter(id: string): void {
    const { scene } = this.#state, next = removeCounter(scene, id);
    this.commit('Remove counter', { do: 'remove', list: 'counters', id });
    const steps = (s: Scene) => s.interactions.reduce((sum, it) => sum + it.do.length, 0);
    if (steps(next) < steps(scene)) this.notify('The reactions that used this counter went with it. Undo brings everything back.');
  }

  // Cameras and the journey

  openPanel(panel: EditorState['panel']): void {
    this.#making.seal();
    this.#set({ panel, selection: null, part: null, through: null, shaping: null });
  }
  addCamera(view: Omit<Shot, 'id'>): void {
    if (this.#state.scene.cameras.length >= MOST_CAMERAS) return this.notify(`A scene can have up to ${MOST_CAMERAS} cameras.`);
    const { scene, id } = addCamera(this.#state.scene, view, this.#spent);
    this.commit('Add camera', scene);
    this.openPanel({ camera: id });
  }
  changeCamera(id: string, label: string, change: Partial<Omit<Shot, 'id'>>, mergeKey?: string): void {
    this.commit(`${label} ${this.cameraName(id)}`, updateCamera(this.#state.scene, id, change), mergeKey && `${id}.${mergeKey}`);
  }
  duplicateCamera(id: string): void {
    const { id: _, ...shot } = this.#state.scene.cameras.find((c) => c.id === id)!;
    const [x, y, z] = shot.position;
    this.addCamera({ ...shot, name: `${this.cameraName(id)} copy`.slice(0, 80), position: [round(x + 0.5), y, z] });
  }
  removeCamera(id: string): void {
    const { scene } = this.#state;
    const { stops, steps } = usesOfCamera(scene, id);
    const name = this.cameraName(id);
    this.commit(`Delete ${name}`, { do: 'remove', list: 'cameras', id });
    const uses = [
      ...(stops.length ? [`${stops.length > 1 ? 'stops' : 'stop'} ${listed(stops)} of the journey`] : []),
      ...(steps ? [`${steps} reaction ${steps > 1 ? 'steps' : 'step'}`] : []),
    ];
    if (uses.length) this.notify(`${name} was used by ${uses.join(' and ')}, which went with it. Undo brings everything back.`);
  }
  cameraName(id: string): string { return this.#state.scene.cameras.find((c) => c.id === id)?.name || id; }

  setJourney(label: string, journey: Stop[], mergeKey?: string): void {
    this.commit(label, { ...this.#state.scene, journey }, mergeKey && `journey.${mergeKey}`);
  }
  /** Adds a stop at a camera, or at the first one the journey has not been to. */
  addStop(camera?: string): void {
    const { cameras, journey } = this.#state.scene;
    if (journey.length >= MOST_STOPS) return this.notify(`A journey can have up to ${MOST_STOPS} stops.`);
    const at = camera ?? (cameras.find((c) => !journey.some((s) => s.camera === c.id)) ?? cameras[0])?.id;
    if (!at) return;
    this.setJourney('Add stop', [...journey, { camera: at, arrive: { seconds: this.#pace ?? 1.5, ease: 'inOut' }, next: { event: 'after', seconds: 2 } }]);
    this.openPanel('journey');
  }

  // Animating

  get timeline(): Timeline | null {
    return this.#state.scene.timelines.find((t) => t.id === this.#state.timelineId) ?? null;
  }

  openTimeline(id: string | null): void {
    if (id) this.stopComparing();
    this.#making.seal();
    this.clock.pause();
    this.#set({ timelineId: id, mode: id ? 'animate' : this.#state.mode, part: null, panel: null, shaping: null, through: id && this.#state.through === CAMERA ? CAMERA : null });
    this.clock.seek(0);
  }

  newTimeline(): void {
    const { scene, id } = addTimeline(this.#state.scene, this.#spent);
    this.commit('Add animation', scene);
    this.openTimeline(id);
  }

  /** Adds a ready-made movement and shows it. */
  addMovement(node: string, movement: Movement, label: string): void {
    const { scene, id } = addMovement(this.#state.scene, node, movement, this.#spent);
    const name = `${this.nameOf(node)} ${label.toLowerCase()}`.slice(0, 60);
    this.commit(`${label} ${this.nameOf(node)}`, updateTimeline(scene, id, { ...(this.#pace ? atPace(scene.timelines.find((t) => t.id === id)!, this.#pace) : {}), name }));
    this.openTimeline(id);
    this.togglePlay();
  }

  startActing(acting: string | null): void {
    this.clock.pause();
    if (acting) this.#set({ mode: 'animate', timelineId: null });
    this.#set({ acting });
  }
  startFilming(filming: boolean): void {
    this.clock.pause();
    if (filming) this.#set({ mode: 'animate', timelineId: null, running: null, through: null, compare: null, selection: null, part: null, shaping: null });
    this.#set({ filming });
  }
  /** Puts a filmed shot into the journey, as one step. It goes on when the shot is over. */
  keepShot(shot: Omit<Shot, 'id'>): void {
    const { cameras, journey } = this.#state.scene;
    if (cameras.length >= MOST_CAMERAS || journey.length >= MOST_STOPS) return this.notify(`A scene can have up to ${MOST_CAMERAS} cameras and ${MOST_STOPS} stops.`);
    const names = new Set(cameras.map((c) => c.name));
    let n = 1;
    while (names.has(`Shot ${n}`)) n++;
    const { scene, id } = addCamera(this.#state.scene, { ...shot, name: `Shot ${n}` }, this.#spent);
    this.commit(`Film Shot ${n}`, { ...scene, journey: [...journey, { camera: id, arrive: { seconds: 0, ease: 'inOut' }, next: { event: 'after', seconds: round(secondsOf(shot.take!)) } }] });
    this.notify(`Shot ${n} is stop ${journey.length + 1} of the journey.`);
  }

  /** Puts what someone has acted on the timeline, as one step. */
  keepTake(node: string, tracks: Track[], duration: number, loop: boolean): void {
    const { scene, id } = addTimeline(this.#state.scene, this.#spent);
    const name = `${this.nameOf(node)} acts`.slice(0, 60);
    this.commit(`Act ${this.nameOf(node)}`, {
      ...updateTimeline(scene, id, { name, tracks, duration, loop }),
      interactions: [...scene.interactions, { when: { event: 'load' }, do: [{ action: 'play', timeline: id }] }],
    });
    this.openTimeline(id);
  }

  deleteTimeline(id: string): void {
    const name = this.timelineName(id);
    if (this.#state.timelineId === id) this.openTimeline(null);
    this.commit(`Delete ${name}`, { do: 'remove', list: 'timelines', id });
  }

  timelineName(id: string): string { return this.#state.scene.timelines.find((t) => t.id === id)?.name || id; }

  togglePlay(): void {
    if (this.clock.playing) this.clock.pause(); else this.clock.play(() => this.timeline);
  }

  /** What a target looks like when nothing plays. */
  restOf(target: Target): Values {
    if (target.part === undefined) return restValues(this.#state.scene, target.node);
    const asset = this.#state.scene.nodes.find((n) => n.id === target.node)?.asset;
    const part = asset && this.models.get(asset)?.root.getObjectByName(target.part);
    if (!part) return {};
    const { x, y, z } = part.rotation;
    return flatten({
      position: part.position.toArray(), scale: part.scale.toArray(),
      rotation: [x, y, z].map((a) => round((a * 180) / Math.PI)) as [number, number, number],
    });
  }

  /** What a target looks like now, at the playhead of the open animation. */
  valuesOf(target: Target): Values {
    const rest = this.restOf(target);
    const { timeline } = this;
    return timeline ? valuesAt(timeline, target, this.clock.time, rest) : rest;
  }

  /** Changes placement, colour or camera: recorded at the playhead while animating, otherwise for good. */
  setValues(target: Target, values: Values, label: string, mergeKey?: string): void {
    const { scene, timelineId } = this.#state;
    const key = mergeKey && `${target.node}.${target.part ?? ''}.${mergeKey}`;
    if (timelineId) {
      this.clock.pause();
      this.commit(`Record ${label.toLowerCase()}`, setKeys(scene, timelineId, target, this.clock.time, values, this.restOf(target)), key);
    } else if (target.part === undefined) {
      this.commit(label, withValues(scene, target.node, values), key);
    }
  }

  partsOf(node: SceneNode): string[] {
    const root = node.asset ? this.models.get(node.asset)?.root : undefined;
    const names = new Set<string>();
    root?.traverse((o) => { if (o !== root && o.name) names.add(o.name); });
    return [...names];
  }
  clipsOf(node: SceneNode): string[] {
    return node.asset ? this.models.get(node.asset)?.clips.map((c) => c.name) ?? [] : [];
  }

  // Editing

  /** Every change goes through here, as the scene it leads to or as what it does. Each becomes a step of the history. */
  commit(label: string, to: Scene | Op, mergeKey?: string): void {
    if (this.#make(label, to, mergeKey)) this.#afterHistory();
  }
  #make(label: string, to: Scene | Op, mergeKey?: string): boolean {
    const mark = this.#try(label, to, mergeKey);
    if (mark) this.notify(mark, true);
    return !mark;
  }
  #try(label: string, to: Scene | Op, mergeKey?: string): string | null {
    this.#settle();
    return this.#making.commit(label.slice(0, 200), to, mergeKey)?.text ?? null;
  }
  /** The step that was put in last. */
  get #newest(): string { const { recipe: { steps }, look } = this.#making; return steps[look ?? steps.length - 1]!.id; }
  /** Parts chosen by hand have other numbers after someone else has worked on the shape. */
  #letGoOf(id: string): void {
    const { shaping, selection } = this.#state;
    if (shaping && selection === id) this.#state = { ...this.#state, shaping: { ...shaping, chosen: [] } };
  }

  // Work in the author's place

  /** Makes a change like commit(), but answers with what is wrong with it, or with the step and the faces that it made. */
  attempt(label: string, to: Scene | Op): Outcome {
    const before = this.#making.recipe, why = this.#try(label, to);
    if (why) return { why };
    if (this.#making.recipe === before) return { why: 'That changes nothing.' };
    const step = this.#newest, { op } = this.#making.recipe.steps.find((s) => s.id === step)!;
    if (op.do === 'shape') this.#letGoOf(op.node);
    this.#afterHistory();
    return { step, faces: op.do === 'shape' ? facesOf(op) : [] };
  }
  /** Changes a step, and answers with why it could not be done. Then everything is as it was. */
  async attemptStep(id: string, label: string, change: Partial<Omit<Step, 'id'>>): Promise<string | null> {
    this.#settle();
    const known = new Set(this.#making.marks.map((i) => this.#making.recipe.steps[i]!.id));
    this.changeStep(id, label, change);
    this.#settle();
    const { recipe: { steps }, results } = this.#making, wanted = steps.find((s) => s.id === id);
    const at = this.#making.marks.find((i) => !known.has(steps[i]!.id));
    if (at !== undefined) {
      const why = `“${steps[at]!.label}” would not fit any more. ${results[at]!.mark!.text}`;
      this.#making.undo();
      this.#stepped();
      this.dismissNotice();
      return why;
    }
    // Detailed shapes are made again after that, and the change is taken back if one of them cannot be.
    do await new Promise((done) => setTimeout(done, 20)); while (this.#restoring);
    if (this.#making.recipe.steps.find((s) => s.id === id) === wanted) return null;
    const why = this.#state.notice?.text ?? 'A later step does not fit any more.';
    this.dismissNotice();
    return why;
  }
  /** Takes some steps out and puts others back as they were, as one thing to undo. What was done in between stays. */
  takeBack(label: string, made: ReadonlySet<string>, before: ReadonlyMap<string, Step>): void {
    this.#settle();
    this.#revise(label, this.#making.recipe.steps.filter((s) => !made.has(s.id)).map((s) => before.get(s.id) ?? s));
    this.#settle();
    this.seal();
  }
  /** Leaves whatever would keep changes from going to the end of the history. */
  makeWay(): void {
    if (this.#state.acting || this.#state.filming) this.#set({ acting: null, filming: false });
    this.stopPlay();
    this.stopStyling();
    if (this.#state.look !== null) this.lookAt(null);
    this.stopComparing();
    if (this.#state.timelineId) { this.openTimeline(null); this.#set({ mode: 'shape' }); }
  }
  get spent(): Set<string> { return this.#spent; }
  /** Forgets work of the engine that is not finished yet. */
  callOff(): void { this.#callOff(); }

  /** Ids that a step has given out before, which nothing else may get. */
  get #spent(): Set<string> { return spentIds(this.#making.recipe); }
  /** The scene after the last step, also while an earlier one is looked back at. This is what is saved and published. */
  get finished(): Scene { return this.#making.finished; }
  seal(): void { this.#making.seal(); }
  undo(): void { if (this.#callOff()) return; this.#settle(); if (this.#making.undo()) this.#stepped(); }
  redo(): void { this.#callOff(); this.#settle(); if (this.#making.redo()) this.#stepped(); }
  /** Parts have other numbers in another version of a shape, so none stay chosen. */
  #stepped(): void {
    const { shaping } = this.#state;
    this.#state = { ...this.#state, mending: null, shaping: shaping && { ...shaping, chosen: [] } };
    this.#afterHistory();
    if (this.shaped && !this.editable) void this.#fetchDetail(this.shaped.id);
    void this.#keepSources();
  }

  // The history

  showHistory(history: boolean): void {
    if (!history) { this.lookAt(null); this.stopComparing(); }
    this.#set({ history, step: null });
  }
  /** Shows the scene as it was after a step, and opens the settings of that step. With null it goes back to now. */
  lookAt(index: number | null): void {
    this.#settle();
    const { steps, running, look } = this.#state;
    if (index === null && look === null && !this.#state.mending) return;
    if (running) this.stopPlay();
    if (index !== null) this.stopComparing();
    this.#making.lookAt(index);
    this.#set({ step: index === null ? this.#state.step : steps[index]?.id ?? null });
    this.#stepped();
  }
  openStep(step: string | null): void { this.#set({ step }); }

  /** Changes a step, and shows the finished scene, because that is where the effect is. */
  changeStep(id: string, label: string, change: Partial<Omit<Step, 'id'>>, mergeKey?: string): void {
    const steps = (this.#rebuild?.steps ?? this.#making.recipe.steps).map((s) => {
      if (s.id !== id) return s;
      const next = { ...s, ...change };
      if (!next.off) delete next.off;
      return next;
    });
    this.#revise(label, steps, mergeKey && `${id}.${mergeKey}`);
  }
  turnStep(id: string, on: boolean): void { const label = this.#labelOf(id); this.changeStep(id, `${on ? 'Turn on' : 'Turn off'} “${label}”`, { off: on ? undefined : true }); }
  deleteStep(id: string): void { this.#settle(); this.#revise(`Delete step “${this.#labelOf(id)}”`, this.#making.recipe.steps.filter((s) => s.id !== id)); }
  /** Moves a step one place, past its neighbour. The first step stays first. */
  moveStep(id: string, by: 1 | -1): void {
    this.#settle();
    const steps = [...this.#making.recipe.steps], at = steps.findIndex((s) => s.id === id), to = at + by;
    if (at < 1 || to < 1 || to >= steps.length) return;
    [steps[at], steps[to]] = [steps[to]!, steps[at]!];
    this.#revise(`Move step “${this.#labelOf(id)}”`, steps);
  }
  /** Makes one step of this one and all before it. The dialog has warned that this cannot be undone. */
  foldSteps(id: string): void {
    this.#settle();
    this.#making.fold(this.#making.recipe.steps.findIndex((s) => s.id === id));
    this.#set({ step: null });
    this.#stepped();
  }
  // Versions

  /** Begins another version at the step on screen, and opens it. The one that was open stays as it is. */
  startVersion(): void {
    this.#settle();
    const { recipe, look } = this.#making, names = versionsOf(recipe).map((v) => v.name);
    if (names.length >= MOST_VERSIONS) return this.notify(`A scene can have up to ${MOST_VERSIONS} versions.`);
    let n = names.length + 1;
    while (names.includes(`Version ${n}`)) n++;
    this.#alter(`Start “Version ${n}”`, startVersion(recipe, look ?? recipe.steps.length - 1, `Version ${n}`));
  }
  openVersion(id: string): void { this.#settle(); this.#alter(`Open “${this.versionName(id)}”`, openVersion(this.#making.recipe, id)); }
  deleteVersion(id: string): void { this.#settle(); this.#alter(`Delete “${this.versionName(id)}”`, deleteVersion(this.#making.recipe, id)); }
  renameVersion(id: string, name: string): void {
    this.#settle();
    this.#making.alter('Rename version', renameVersion(this.#making.recipe, id, name.slice(0, 60)), `${id}.name`);
    this.#afterHistory();
  }
  versionName(id: string): string { return this.#state.versions.find((v) => v.id === id)?.name || 'Unnamed'; }
  #alter(label: string, recipe: Recipe): void {
    if (recipe === this.#making.recipe) return;
    this.stopPlay();
    this.stopComparing();
    this.#making.alter(label, recipe);
    this.#set({ step: null });
    this.#stepped();
  }

  /** Puts another version beside the open one. */
  compareWith(id: string): void {
    this.stopPlay();
    this.lookAt(null);
    this.openTimeline(null);
    this.#set({ history: true, step: null, through: null, mode: this.#state.mode === 'animate' ? 'shape' : this.#state.mode, compare: this.#comparison(id, {}) });
  }
  stopComparing(): void { if (this.#state.compare) this.#set({ compare: null }); }
  pick(key: string, side: Side): void {
    const { id, picks } = this.#state.compare!;
    this.#set({ compare: this.#comparison(id, { ...picks, [key]: side }) });
  }
  /** Brings the other version's changes into the open one, as one step. */
  bringIn(): void {
    this.#settle();
    const { id, merging: { scene, items, problem } } = this.#state.compare!;
    if (problem || items.some((i) => i.ask && !i.pick)) return;
    const mark = this.#making.commit(`Bring in “${this.versionName(id)}”`.slice(0, 200), scene, null, (recipe) => broughtIn(recipe, id));
    if (mark) return this.notify(mark.text, true);
    this.#set({ compare: null });
    this.#stepped();
    this.notify(`The changes of “${this.versionName(id)}” are in “${this.versionName(this.#state.version)}” now. Undo takes them out again.`);
  }
  #comparison(id: string, picks: Readonly<Record<string, Side>>): EditorState['compare'] {
    const { recipe } = this.#making, other = recipe.others?.find((v) => v.id === id);
    if (!other) return null;
    const { scene } = resultsOf(other.steps).at(-1)!;
    this.#standIn(scene);
    return { id, name: other.name || 'Unnamed', scene, picks, merging: mergingWith(recipe, id, picks) };
  }

  #labelOf(id: string): string { return (this.#rebuild?.steps ?? this.#making.recipe.steps).find((s) => s.id === id)?.label ?? ''; }

  /** Shows the shape as a marked step found it, with the parts that may be meant chosen. The next press picks one. */
  mendStep(id: string): void {
    this.#settle();
    const at = this.#state.steps.findIndex((s) => s.id === id), step = this.#state.steps[at];
    if (step?.op.do !== 'shape') return;
    const { node, target } = step.op, maybe = this.#state.results[at]!.mark?.maybe ?? [];
    this.lookAt(at - 1);
    this.#set({ step: id, mending: id, selection: node, part: null, panel: null, timelineId: null, through: null, mode: 'shape', shaping: { mode: target.mode, chosen: maybe, several: false } });
  }
  /** Lets the step work on the chosen parts from now on. */
  mended(): void {
    const { mending, shaping, steps } = this.#state;
    const step = steps.find((s) => s.id === mending);
    if (step?.op.do !== 'shape' || !shaping?.chosen.length) return;
    const { target } = shapeOp(this.#state.scene, step.op.node, shaping, step.op.work) as Op & { do: 'shape' };
    this.changeStep(step.id, `Mend “${step.label}”`, { op: { ...step.op, target } });
    this.#set({ mending: null, shaping: null });
  }

  /**
   * Puts changed steps in place, and does the later ones again. A short history is done at once. A long one is done
   * between pictures, so that dragging a number stays smooth, and only the last of several values is finished.
   */
  #revise(label: string, steps: readonly Step[], mergeKey?: string): void {
    this.#rebuild = { label, steps, mergeKey };
    if (!this.#rebuilding) void this.#workThrough();
  }
  async #workThrough(): Promise<void> {
    this.#rebuilding = true;
    // While a number is dragged, newer values keep coming. Each one that was begun is shown, which keeps the picture moving.
    for (let job = this.#rebuild; job; job = this.#rebuild) {
      const turn = this.#turn;
      const results = await inSlices(building(job.steps), () => turn === this.#turn);
      // It may have been finished at once meanwhile, and even undone.
      if (results && turn === this.#turn) this.#finish(job, results, job === this.#rebuild);
    }
    this.#rebuilding = false;
  }
  /** Finishes at once what is still being worked out, before anything else changes. */
  #settle(): void {
    this.#turn++;
    if (this.#rebuild) this.#finish(this.#rebuild);
  }
  #finish({ label, steps, mergeKey }: { label: string; steps: readonly Step[]; mergeKey?: string }, results?: Result[], last = true): void {
    if (last) this.#rebuild = null;
    const before = this.#making.marks.length;
    this.#making.revise(label, steps, { mergeKey, results, look: null });
    const marked = this.#making.marks.length;
    this.#stepped();
    if (marked > before) this.notify(`${marked === 1 ? 'One step does' : `${marked} steps do`} not fit any more, and ${marked === 1 ? 'is' : 'are'} marked in the history. Undo takes the change back.`);
  }

  /** Whether one more lamp fits. Says so if not. */
  #lampFits(more = 1): boolean {
    const fits = countLamps(this.#state.scene.nodes) + more <= MOST_LAMPS;
    if (!fits) this.notify(`A scene can have up to ${MOST_LAMPS} lamps.`);
    return fits;
  }
  add(node: NewNode): string | null {
    if (node.light?.type === 'lamp' && !this.#lampFits()) return null;
    const { scene, id } = addNode(this.#state.scene, node, this.#spent);
    this.commit(`Add ${node.name ?? 'object'}`, this.#mine(scene, id));
    this.select(id);
    return id;
  }
  change(id: string, label: string, change: Partial<Omit<SceneNode, 'id'>>, mergeKey?: string): void {
    this.commit(label, updateNode(this.#state.scene, id, change), mergeKey && `${id}.${mergeKey}`);
  }
  remove(id: string): void { this.commit(`Delete ${this.nameOf(id)}`, { do: 'remove', list: 'nodes', id }); }
  duplicate(id: string): void {
    const copied = withDescendants(this.#state.scene, id);
    const lamps = countLamps(this.#state.scene.nodes.filter((n) => copied.has(n.id)));
    if (lamps && !this.#lampFits(lamps)) return;
    const as: Record<string, string> = {}, spent = this.#spent;
    for (const original of copied) spent.add(as[original] = freeId([], 'node', spent));
    this.commit(`Duplicate ${this.nameOf(id)}`, { do: 'copy', id, as });
    this.select(as[id]!);
  }
  /** Nodes a node can move into: anything but itself, its contents, and lights. */
  parentsFor(id: string): SceneNode[] {
    const inside = withDescendants(this.#state.scene, id);
    return this.#state.scene.nodes.filter((n) => !inside.has(n.id) && !n.light);
  }
  nameOf(id: string): string {
    const node = this.#state.scene.nodes.find((n) => n.id === id);
    return node?.name || id;
  }

  async importModel(file: File, at: [number, number, number]): Promise<void> {
    checkSize(file.name, file.size, this.finished.assets.reduce((sum, a) => sum + (this.files.get(a.file)?.byteLength ?? 0), 0));
    const project = this.#state.projectId;
    const bytes = await file.arrayBuffer();
    const model = await readModel(bytes, file.name);
    checkDetail(file.name, model);
    if (project !== this.#state.projectId) return; // Another project opened while this one was read.

    const box = new Box3().setFromObject(model.root);
    if (box.isEmpty()) throw new Error(`${file.name} has nothing to show`);
    const size = Math.max(...box.getSize(new Vector3()).toArray());
    const resize = size > SENSIBLE_SIZE.max || size < SENSIBLE_SIZE.min;
    const scale = resize ? Number((SENSIBLE_SIZE.fit / size).toPrecision(3)) : 1;

    const name = file.name.replace(/\.glb$/i, '');
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'model';
    const path = this.#freePath(slug);
    const asset = freeId([...this.models.keys()].map((id) => ({ id })), 'asset', this.#spent);
    this.files.set(path, bytes);
    this.models.set(asset, model);

    const { scene, id } = addNode(this.#state.scene, {
      name, asset, position: [at[0], round(-box.min.y * scale), at[2]], scale: [scale, scale, scale],
    }, this.#spent);
    this.commit(`Import ${name}`, this.#mine({ ...scene, assets: [...scene.assets, { id: asset, file: path }] }, id));
    this.select(id);
    const mb = file.size / 1024 / 1024;
    if (mb > 5) this.notify(`${name} is ${mb.toFixed(0)} MB, which will be slow to load on a phone.`);
    else if (resize) this.notify(`${name} was ${Number(size.toPrecision(2))} units across, so it was resized to fit. You can change its scale.`);
    // A model that cannot be looked at is still a model.
    await this.#recognise(id).catch((e) => console.error(`${name} could not be looked at.`, e));
  }

  /** Adds one of Veyra's own characters. Its place is asked for once it is here, since others may have come meanwhile. */
  async addCharacter(character: ReadyCharacter, place: () => [number, number, number]): Promise<string | null> {
    const project = this.#state.projectId, { name } = character;
    const bytes = await fetchCharacter(character), model = await readModel(bytes, name);
    if (project !== this.#state.projectId) return null; // Another project was opened meanwhile.

    let { assets } = this.#state.scene;
    // The same character again needs no file of its own.
    let asset = assets.find((a) => sameBytes(this.files.get(a.file), bytes))?.id;
    if (!asset) {
      checkSize(name, bytes.byteLength, this.finished.assets.reduce((sum, a) => sum + (this.files.get(a.file)?.byteLength ?? 0), 0));
      const file = this.#freePath(character.file.split('/').at(-1)!);
      asset = freeId([...this.models.keys()].map((id) => ({ id })), 'asset', this.#spent);
      this.files.set(file, bytes);
      this.models.set(asset, model);
      assets = [...assets, { id: asset, file }];
    }
    const size = character.scale;
    const { scene, id } = addNode(this.#state.scene, { name, asset, kind: { is: 'character' }, position: place(), scale: [size, size, size] }, this.#spent);
    this.commit(`Add ${name}`, this.#mine({ ...scene, assets }, id));
    this.select(id);
    if (!scene.player) this.notify(`${name} is here. To walk as it, make it the player under Play.`);
    return id;
  }

  // The author's own style

  /** Tries the open style on the scene, or on one thing in it. */
  startStyling(on: string | null): void {
    this.stopPlay();
    this.lookAt(null);
    this.stopComparing();
    this.#making.seal();
    this.#set({ selection: on, part: null, panel: null, shaping: null, through: null });
    this.#set({ styling: { on, amount: 1, before: false, look: null, scene: this.#state.scene } });
    this.#restyle({});
  }
  stopStyling(): void { this.#set({ styling: null }); }
  tryStyle(change: { amount?: number; before?: boolean }): void { this.#restyle(change); }
  #restyle(change: { amount?: number; before?: boolean }): void {
    if (!this.#state?.styling) return;
    const { open } = this.styles.state, now = { ...this.#state.styling, ...change }, look = open && lookOf(open.style);
    this.#set({ styling: { ...now, look, scene: look ? styled(this.#state.scene, look, now.amount, { only: now.on ?? undefined }) : this.#state.scene } });
  }
  /** Makes what is shown one step of the history. */
  keepStyle(): void {
    const { styling } = this.#state, { open } = this.styles.state;
    if (!styling?.look || !open || !styling.amount) return;
    const { on, look, amount } = styling, what = on === null ? 'the scene' : this.nameOf(on);
    if (this.#make(`Use “${open.style.name}” on ${what}`, { do: 'style', look, amount, ...(on === null ? {} : { only: on }) })) {
      this.#set({ styling: null, notice: null });
      this.#afterHistory();
      this.notify(`${on === null ? 'The scene' : what} has the look of “${open.style.name}” now. Undo takes it back, and the history lets you change how much.`);
    }
  }
  /** Something new, in the author's style if they asked for that. */
  #mine(scene: Scene, id: string): Scene {
    const { fresh } = this.styles.state;
    return fresh ? styled(scene, lookOf(fresh.style), 1, { only: id }) : scene;
  }
  get #pace(): number | undefined { const { fresh } = this.styles.state; return fresh ? lookOf(fresh.style).pace : undefined; }

  /** Every project that a style could be learned from. What came with Veyra says nothing about its author until it is changed. */
  async teachers(): Promise<(ProjectSummary & { own: boolean })[]> {
    await this.flush();
    return ((await this.#storage?.scenes()) ?? []).map(({ scene, ...project }) => ({ ...project, own: !cameWithVeyra(scene) }));
  }
  /** Learns from projects: a new style, or the open one again. */
  async learnStyle(projects: readonly string[], again: boolean): Promise<void> {
    await this.flush();
    const scenes = ((await this.#storage?.scenes()) ?? []).filter((p) => projects.includes(p.id) && !cameWithVeyra(p.scene)).map((p) => p.scene);
    const { open } = this.styles.state;
    if (again && open) this.styles.change(learn(scenes, open.style)); else this.styles.add(learn(scenes));
  }

  // Projects

  async listProjects(): Promise<ProjectSummary[]> { return (await this.#storage?.list()) ?? []; }

  /** Starts from an empty stage, or from a copy of a finished scene. */
  async newProject(scene: object = STARTER): Promise<void> { await this.#open(crypto.randomUUID(), parseScene(scene), new Map(), 0); }

  async openProject(id: string): Promise<void> {
    await this.flush();
    const { scene, recipe, files, revision } = await this.#storage!.load(id);
    await this.#open(id, scene, files, revision, recipe);
  }

  /** Always opens as a new project, so a file never replaces work in this browser. */
  async openFile(file: File): Promise<void> { await this.#openPacked(await file.arrayBuffer()); }

  async #openPacked(bytes: ArrayBuffer): Promise<void> {
    const { scene, recipe, files } = unpackProject(bytes);
    await this.#open(crypto.randomUUID(), scene, files, 0, recipe);
  }

  async deleteProject(id: string): Promise<void> {
    await this.#storage?.remove(id);
  }

  projectFile(): { name: string; bytes: Uint8Array<ArrayBuffer> } {
    return { name: this.fileName(PROJECT_FILE_SUFFIX), bytes: packProject(this.finished, this.files, this.#making.recipe) };
  }

  styleFileName(name: string): string { return this.fileName('.veyra-style.json', name || 'style'); }
  /** The project's name as a file name, or another one. */
  fileName(ending: string, name = this.#state.scene.name): string {
    return (name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'scene') + ending;
  }

  /** Does the steps of a saved project again. If they do not lead to the saved scene, that scene is kept, as the first step. */
  async #remake(scene: Scene, saved: unknown, files: ReadonlyMap<string, ArrayBuffer>): Promise<Making | null> {
    const recipe = parseRecipe(saved);
    if (!recipe || filesIn(recipe).some(({ file }) => !files.has(file))) return null;
    const results = (await inSlices(building(recipe.steps)))!;
    return same(results.at(-1)!.scene, scene, ROUNDING) ? new Making(recipe, results) : null;
  }

  async #open(id: string, scene: Scene, files: Map<string, ArrayBuffer>, revision: number, saved?: unknown): Promise<void> {
    const remade = saved === undefined ? null : await this.#remake(scene, saved, files);
    const making = remade ?? new Making(startWith(scene));
    // Read every model first: if one is damaged, the project on screen stays as it is.
    const detailed = making.finished.assets.filter((a) => detailOf(a.id) && files.has(a.file));
    const models = await Promise.all([...filesIn(making.recipe), ...detailed].map(async (a) => [a.id, await readModel(files.get(a.file)!, a.file)] as const));
    await this.flush();
    this.files.clear();
    this.models.clear();
    this.#imported.clear();
    this.#callOff();
    this.#details.forget();
    for (const [k, v] of files) this.files.set(k, v);
    for (const [k, v] of models) this.models.set(k, v);
    this.clock.pause();
    this.clock.seek(0);
    this.#rebuild = null;
    this.#making = making;
    this.#revision = revision;
    this.#savedRecipe = revision ? making.recipe : null;
    this.#standIn(making.scene);
    this.#set({
      projectId: id, scene: making.scene, steps: making.recipe.steps, results: making.results, look: null, step: null, mending: null, ...versionsState(making.recipe), compare: null, selection: null, part: null, panel: null, timelineId: null, asking: null, mode: 'shape', running: null, through: null, shaping: null, undoLabel: null, redoLabel: null,
      notice: saved !== undefined && !remade ? { bad: true, text: 'The history of this project does not lead to its saved scene. The scene is kept as it was, and its history starts here.' } : null,
      save: this.#storage ? 'saved' : 'off',
    });
    if (!revision) this.#scheduleSave();
  }

  // Saving

  /** Saves now if anything is waiting. */
  flush(): Promise<void> {
    this.#settle();
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#saving = this.#saving.then(() => this.#save());
    return this.#saving;
  }

  #scheduleSave(): void {
    if (this.#state.save === 'off' || this.#state.save === 'conflict') return;
    // Undo can come back to the saved scene while a later one is still being written, so that is for #save to find out.
    if (this.#making.recipe === this.#savedRecipe && this.#state.save === 'saved') return;
    this.#set({ save: 'saving' });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), AUTOSAVE_MS);
  }

  async #save(): Promise<void> {
    const { projectId, save } = this.#state, { recipe, finished } = this.#making;
    if (!this.#storage || !projectId || save === 'off' || save === 'conflict') return;
    if (recipe === this.#savedRecipe) return void this.#set({ save: 'saved' });
    try {
      this.#revision = await this.#storage.save(projectId, finished, this.files, this.#revision, recipe);
      this.#savedRecipe = recipe;
      if (this.#making.recipe === recipe) this.#set({ save: 'saved' });
    } catch (e) {
      const conflict = e instanceof ConflictError;
      this.#set({
        save: conflict ? 'conflict' : 'off',
        notice: {
          bad: true,
          text: conflict
            ? 'This project was changed in another tab, so saving stopped here. Download the project file to keep this version, or reload to get the other one.'
            : `This browser could not save the project. ${await this.#shortOfSpace(e)}Download the project file to keep your work.`,
        },
      });
    }
  }

  /** What takes the space, when there is too little of it. */
  async #shortOfSpace(e: unknown): Promise<string> {
    if (!(e instanceof DOMException) || e.name !== 'QuotaExceededError') return '';
    const mb = (bytes: number) => `${Math.max(Math.round(bytes / 1e6), 1)} MB`;
    let models = 0, sources = 0;
    for (const [file, { byteLength }] of this.files) if (file.startsWith('sources/')) sources += byteLength; else models += byteLength;
    const { usage } = await navigator.storage.estimate().catch(() => ({ usage: 0 }));
    return `It has no space left for Veyra. This project's models take ${mb(models)}${sources ? ` and the files to go on editing detailed shapes ${mb(sources)}` : ''}${usage ? `, of ${mb(usage)} for all projects and the engine` : ''}. Deleting old projects makes room. `;
  }

  #afterHistory(): void {
    const { scene, undoLabel, redoLabel, results, look, recipe } = this.#making, { steps } = recipe;
    const { selection, part, panel, through, timelineId, compare } = this.#state;
    this.#standIn(scene);
    const exists = (id: string) => scene.cameras.some((c) => c.id === id);
    const selected = selection && scene.nodes.some((n) => n.id === selection) ? selection : null;
    const open = timelineId && scene.timelines.some((t) => t.id === timelineId) ? timelineId : null;
    if (!open) this.clock.pause();
    const lost = this.#state.running && this.#state.scene.player && !scene.player;
    this.#set({
      scene, undoLabel, redoLabel, steps, results, look, ...versionsState(recipe),
      compare: compare && this.#comparison(compare.id, compare.picks),
      step: steps.some((s) => s.id === this.#state.step) ? this.#state.step : null,
      shaping: selected ? this.#state.shaping : null, trying: null,
      selection: selected, part: selected && open ? part : null, timelineId: open,
      panel: panel && panel !== 'journey' && !exists(panel.camera) ? null : panel,
      through: through && (through === CAMERA ? open : exists(through)) ? through : null,
      ...(lost ? { running: null, notice: { text: 'There is no player any more, so play stopped.', bad: false } } : {}),
    });
    this.#restyle({});
    this.#scheduleSave();
  }

  #set(change: Partial<EditorState>): void {
    // Whoever goes on to something else has finished choosing a part, and trying things out.
    const elsewhere = ELSEWHERE.some((key) => key in change && change[key] !== this.#state[key]) || change.shaping;
    this.#state = { ...this.#state, ...(elsewhere ? { pressing: null, trying: null, acting: null, filming: false, styling: null } : {}), ...change };
    for (const listener of this.#listeners) listener();
  }
}

/** How a change ended: what is wrong, or the step that it became and the faces that it made. */
export interface Outcome { why?: string; step?: string; faces?: number[] }
const CALLED_OFF = 'It was called off.';

interface Wanted {
  node: string; label: string; work: () => DetailWork; mergeKey?: string | undefined;
  /** Works on the whole shape, whatever is chosen. */
  everywhere?: boolean;
  /** What it works on, when that is not what is chosen on screen. */
  target?: Spot;
  /** Hears how it ended, instead of the author. */
  settled?: (outcome: Outcome) => void;
  /** Chooses the faces that it made. */
  choose?: boolean;
  then?: () => void;
}

const ELSEWHERE = ['projectId', 'selection', 'mode', 'running', 'through', 'compare', 'timelineId', 'look'] as const;
/** Kinds that would fall if there were nothing solid. */
export const NEEDS_GROUND: ReadonlySet<KindName> = new Set(['car', 'ball', 'glass']);
/** What holds one of these stands firm: a wall around a door, or a chest around its drawers. */
const SOLID: ReadonlySet<KindName> = new Set(['door', 'drawer', 'glass']);
/** What to call more than one of these in one model. */
const SEVERAL: Partial<Record<KindName, string>> = { door: 'doors', fan: 'fans', cloth: 'cloths', glass: 'panes of glass' };
/** Kinds of which one model can hold more than one moving part, and nothing says how many. */
export const canBeSeveral = (is: KindName): boolean => is in SEVERAL || is === 'drawer';
/** A kind in the middle of a sentence. */
export const aKind = (is: KindName): string => (is === 'cloth' || is === 'glass' ? is : is === 'drawer' ? 'a chest of drawers' : `a ${is}`);

/** A scene without its names, which say nothing about how it looks. */
const nameless = (scene: Scene): object => ({ ...scene, name: '', nodes: scene.nodes.map(({ name: _, ...n }) => n) });
let ours: object[] | null = null;
/** Whether a scene is still as Veyra gave it out. */
function cameWithVeyra(scene: Scene): boolean {
  ours ??= [STARTER, ...SCENES.map((s) => s.scene)].map((s) => nameless(parseScene(s)));
  const it = nameless(scene);
  return ours.some((o) => same(o, it));
}

function sameBytes(a: ArrayBuffer | undefined, b: ArrayBuffer): boolean {
  if (a === b) return true;
  if (a?.byteLength !== b.byteLength) return false;
  const [x, y] = [new Uint8Array(a), new Uint8Array(b)];
  return x.every((byte, i) => byte === y[i]);
}

const versionsState = (recipe: Recipe): Pick<EditorState, 'versions' | 'version'> =>
  ({ version: openOf(recipe).id, versions: versionsOf(recipe).map(({ id, name, steps }) => ({ id, name, steps: steps.length })) });

/** Works for a short while, lets the browser draw, and goes on. Short work is done before this returns. Answers null when it is not wanted any more. */
function inSlices<T>(work: Generator<void, T>, wanted: () => boolean = () => true): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const slice = () => {
      try {
        if (!wanted()) return resolve(null);
        for (const until = performance.now() + SLICE_MS; performance.now() < until;) {
          const next = work.next();
          if (next.done) return resolve(next.value);
        }
        setTimeout(slice);
      } catch (e) { reject(e as Error); }
    };
    slice();
  });
}

/** Whether something solid lies under a node, apart from things such as a door frame. A wall beside it does not carry it. */
export function hasGround(scene: Scene, id: string): boolean {
  let above = scene.nodes.find((n) => n.id === id)!;
  for (let up; (up = above.parent && scene.nodes.find((n) => n.id === above.parent)); above = up);
  const [x, y, z] = above.position;
  return scene.nodes.some((n) => {
    if (n.body !== 'solid' || thingOf(scene, n.id) || withDescendants(scene, above.id).has(n.id)) return false;
    // Only a rough look: what is inside something else, turned or a model is given the benefit of the doubt.
    if (n.parent || !n.shape || (!isGround(n) && n.rotation.some((r) => r))) return true;
    const [w, h, d] = n.shape.type === 'plane' ? [n.scale[0], 0, n.scale[1]] : n.scale;
    return Math.abs(x - n.position[0]) <= w / 2 && Math.abs(z - n.position[2]) <= d / 2 && n.position[1] - h / 2 <= y;
  });
}

/** Makes the ground solid, unless something solid is under a node already. Answers with the names of what it changed. */
export function grounded(scene: Scene, id: string): { scene: Scene; grounds: string } {
  const grounds = hasGround(scene, id) ? [] : scene.nodes.filter((n) => isGround(n) && n.body !== 'solid' && n.id !== id);
  return { scene: grounds.reduce((s, n) => setRole(s, n.id, 'solid'), scene), grounds: grounds.map((n) => n.name || n.id).join(' and ') };
}

/** Something flat that nothing carries: a plane lying down, or a wide thin shape. */
function isGround({ parent, shape, rotation: [x, , z], scale: [w, h, d] }: SceneNode): boolean {
  if (parent || !shape) return false;
  return shape.type === 'plane' ? Math.abs(x + 90) < 1 && Math.abs(z) < 1 : Math.min(w, d) >= 4 && h <= Math.min(w, d) / 4 && Math.abs(x) < 1 && Math.abs(z) < 1;
}

/** Writes property values into the scene itself. */
function withValues(scene: Scene, id: string, values: Values): Scene {
  const vector = (group: string, old: readonly number[]) =>
    (['x', 'y', 'z'] as const).map((axis, i) => (values[`${group}.${axis}` as Property] as number | undefined) ?? old[i]!) as [number, number, number];
  if (id === CAMERA) {
    const { camera } = scene;
    return {
      ...scene,
      camera: {
        position: vector('position', camera.position), target: vector('target', camera.target),
        fov: (values.fov as number | undefined) ?? camera.fov,
      },
    };
  }
  const node = scene.nodes.find((n) => n.id === id)!;
  return updateNode(scene, id, {
    position: vector('position', node.position), rotation: vector('rotation', node.rotation), scale: vector('scale', node.scale),
    ...(node.shape ? {
      shape: {
        ...node.shape,
        color: (values.color as string | undefined) ?? node.shape.color,
        opacity: (values.opacity as number | undefined) ?? node.shape.opacity,
      },
    } : {}),
  });
}

/** "1", "1 and 2", "1, 2 and 3". */
const listed = (items: number[]): string => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : String(items[0]));

export const round = (n: number): number => Math.round(n * 1000) / 1000 || 0;
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
