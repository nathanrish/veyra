import {
  addNode, duplicateNode, freeId, History, parseScene, removeNode, updateNode, withDescendants,
  type NewNode, type Scene, type SceneNode,
} from '@veyra/core';
import { MAX_ASSET_BYTES, readModel, type Model } from '@veyra/player/models';
import { Box3, Vector3 } from 'three';
import { packProject, PROJECT_FILE_SUFFIX, unpackProject } from './projectFile.ts';
import { ConflictError, ProjectStorage, type ProjectSummary } from './storage.ts';

export type Tool = 'translate' | 'rotate' | 'scale';
export type SaveState = 'saved' | 'saving' | 'conflict' | 'off';

export interface EditorState {
  /** Changes when a different project opens, so the view knows to start afresh. */
  projectId: string;
  scene: Scene;
  selection: string | null;
  tool: Tool;
  save: SaveState;
  undoLabel: string | null;
  redoLabel: string | null;
  notice: { text: string; bad: boolean } | null;
}

const AUTOSAVE_MS = 400;
/** Models outside this range are usually in centimetres or millimetres, and would be lost on screen. */
const SENSIBLE_SIZE = { min: 0.1, max: 10, fit: 2 };

const STARTER = {
  formatVersion: 1, name: 'Untitled scene', background: '#dfe7ff',
  camera: { position: [3.5, 2.8, 6], target: [0, 0.5, 0], fov: 36 },
  nodes: [
    { id: 'node-1', name: 'Sky light', light: { type: 'ambient', ground: '#b9c4ea', intensity: 1.6 } },
    { id: 'node-2', name: 'Sun', position: [3, 6, 4], light: { type: 'sun', intensity: 2.4 } },
    { id: 'node-3', name: 'Floor', rotation: [-90, 0, 0], scale: [30, 30, 1], shape: { type: 'plane', color: '#dfe7ff' } },
    { id: 'node-4', name: 'Box', position: [0, 0.5, 0], shape: { type: 'box', color: '#2447e8' } },
  ],
};

/** All editor state and every change to it. The interface only reads this and calls its methods. */
export class EditorStore {
  #state: EditorState;
  #listeners = new Set<() => void>();
  #history: History;
  #storage: ProjectStorage | null = null;
  #revision = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Saves run one after another, or a slow one could finish last and win. */
  #saving: Promise<void> = Promise.resolve();
  #savedScene: Scene | null = null;

  /** Kept for the whole session, even when unused, so undo can bring a model back. */
  readonly files = new Map<string, ArrayBuffer>();
  readonly models = new Map<string, Model>();

  private constructor(storage: ProjectStorage | null) {
    this.#storage = storage;
    this.#history = new History(parseScene(STARTER));
    this.#state = {
      projectId: '', scene: this.#history.scene, selection: null, tool: 'translate',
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

  notify(text: string, bad = false): void { this.#set({ notice: { text, bad } }); }
  dismissNotice(): void { this.#set({ notice: null }); }
  select(selection: string | null): void {
    if (selection === this.#state.selection) return;
    this.#history.seal();
    this.#set({ selection });
  }
  setTool(tool: Tool): void { this.#set({ tool }); }

  // Editing

  commit(label: string, scene: Scene, mergeKey?: string): void {
    this.#history.commit(label, scene, mergeKey);
    this.#afterHistory();
  }
  seal(): void { this.#history.seal(); }
  undo(): void { if (this.#history.undo()) this.#afterHistory(); }
  redo(): void { if (this.#history.redo()) this.#afterHistory(); }

  add(node: NewNode): string {
    const { scene, id } = addNode(this.#state.scene, node);
    this.commit(`Add ${node.name ?? 'object'}`, scene);
    this.select(id);
    return id;
  }
  change(id: string, label: string, change: Partial<Omit<SceneNode, 'id'>>, mergeKey?: string): void {
    this.commit(label, updateNode(this.#state.scene, id, change), mergeKey && `${id}.${mergeKey}`);
  }
  remove(id: string): void { this.commit(`Delete ${this.nameOf(id)}`, removeNode(this.#state.scene, id)); }
  duplicate(id: string): void {
    const { scene, id: copy } = duplicateNode(this.#state.scene, id);
    this.commit(`Duplicate ${this.nameOf(id)}`, scene);
    this.select(copy);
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
    if (file.size > MAX_ASSET_BYTES) throw new Error(`${file.name} is larger than ${MAX_ASSET_BYTES / 1024 / 1024} MB`);
    const project = this.#state.projectId;
    const bytes = await file.arrayBuffer();
    const model = await readModel(bytes, file.name);
    if (project !== this.#state.projectId) return; // Another project opened while this one was read.

    const box = new Box3().setFromObject(model.root);
    if (box.isEmpty()) throw new Error(`${file.name} has nothing to show`);
    const size = Math.max(...box.getSize(new Vector3()).toArray());
    const resize = size > SENSIBLE_SIZE.max || size < SENSIBLE_SIZE.min;
    const scale = resize ? Number((SENSIBLE_SIZE.fit / size).toPrecision(3)) : 1;

    const name = file.name.replace(/\.glb$/i, '');
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'model';
    let path = `assets/${slug}.glb`;
    for (let i = 2; this.files.has(path); i++) path = `assets/${slug}-${i}.glb`;
    const asset = freeId([...this.models.keys()].map((id) => ({ id })), 'asset');
    this.files.set(path, bytes);
    this.models.set(asset, model);

    const { scene, id } = addNode(this.#state.scene, {
      name, asset, position: [at[0], round(-box.min.y * scale), at[2]], scale: [scale, scale, scale],
    });
    this.commit(`Import ${name}`, { ...scene, assets: [...scene.assets, { id: asset, file: path }] });
    this.select(id);
    const mb = file.size / 1024 / 1024;
    if (mb > 10) this.notify(`${name} is ${mb.toFixed(0)} MB, which will be slow to load on a phone.`);
    else if (resize) this.notify(`${name} was ${Number(size.toPrecision(2))} units across, so it was resized to fit. You can change its scale.`);
  }

  // Projects

  async listProjects(): Promise<ProjectSummary[]> { return (await this.#storage?.list()) ?? []; }

  async newProject(): Promise<void> { await this.#open(crypto.randomUUID(), parseScene(STARTER), new Map(), 0); }

  async openProject(id: string): Promise<void> {
    await this.flush();
    const { scene, files, revision } = await this.#storage!.load(id);
    await this.#open(id, scene, files, revision);
  }

  /** Always opens as a new project, so a file never replaces work in this browser. */
  async openFile(file: File): Promise<void> { await this.#openPacked(await file.arrayBuffer()); }

  async #openPacked(bytes: ArrayBuffer): Promise<void> {
    const { scene, files } = unpackProject(bytes);
    await this.#open(crypto.randomUUID(), scene, files, 0);
  }

  async deleteProject(id: string): Promise<void> {
    await this.#storage?.remove(id);
  }

  projectFile(): { name: string; bytes: Uint8Array<ArrayBuffer> } {
    const { scene } = this.#state;
    const slug = scene.name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'scene';
    return { name: slug + PROJECT_FILE_SUFFIX, bytes: packProject(scene, this.files) };
  }

  async #open(id: string, scene: Scene, files: Map<string, ArrayBuffer>, revision: number): Promise<void> {
    // Read every model first: if one is damaged, the project on screen stays as it is.
    const models = await Promise.all(scene.assets.map(async (a) => [a.id, await readModel(files.get(a.file)!, a.file)] as const));
    await this.flush();
    this.files.clear();
    this.models.clear();
    for (const [k, v] of files) this.files.set(k, v);
    for (const [k, v] of models) this.models.set(k, v);
    this.#history = new History(scene);
    this.#revision = revision;
    this.#savedScene = revision ? scene : null;
    this.#set({
      projectId: id, scene, selection: null, undoLabel: null, redoLabel: null, notice: null,
      save: this.#storage ? 'saved' : 'off',
    });
    if (!revision) this.#scheduleSave();
  }

  // Saving

  /** Saves now if anything is waiting. */
  flush(): Promise<void> {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#saving = this.#saving.then(() => this.#save());
    return this.#saving;
  }

  #scheduleSave(): void {
    if (this.#state.save === 'off' || this.#state.save === 'conflict') return;
    if (this.#state.scene === this.#savedScene) return;
    this.#set({ save: 'saving' });
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), AUTOSAVE_MS);
  }

  async #save(): Promise<void> {
    const { scene, projectId, save } = this.#state;
    if (!this.#storage || !projectId || save === 'off' || save === 'conflict' || scene === this.#savedScene) return;
    try {
      this.#revision = await this.#storage.save(projectId, scene, this.files, this.#revision);
      this.#savedScene = scene;
      if (this.#state.scene === scene) this.#set({ save: 'saved' });
    } catch (e) {
      const conflict = e instanceof ConflictError;
      this.#set({
        save: conflict ? 'conflict' : 'off',
        notice: {
          bad: true,
          text: conflict
            ? 'This project was changed in another tab, so saving stopped here. Download the project file to keep this version, or reload to get the other one.'
            : 'This browser could not save the project. Download the project file to keep your work.',
        },
      });
    }
  }

  #afterHistory(): void {
    const { scene, undoLabel, redoLabel } = this.#history;
    const { selection } = this.#state;
    this.#set({
      scene, undoLabel, redoLabel,
      selection: selection && scene.nodes.some((n) => n.id === selection) ? selection : null,
    });
    this.#scheduleSave();
  }

  #set(change: Partial<EditorState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
}

export const round = (n: number): number => Math.round(n * 1000) / 1000 || 0;
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
