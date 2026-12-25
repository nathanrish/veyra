import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { detailOf, parseScene, type Scene } from '@veyra/core';
import { detailFilesIn, filesIn, packRecipe, type Recipe } from '@veyra/core/recipe';

interface ProjectRow { id: string; name: string; updatedAt: number; revision: number; scene: Scene; /** How it was made. Projects from before phase 10 have none. */ recipe?: object }
interface Schema extends DBSchema {
  projects: { key: string; value: ProjectRow };
  /** Keyed by [project id, file path], so a project's models can be listed and removed together. */
  assets: { key: [string, string]; value: ArrayBuffer };
}

export interface ProjectSummary { id: string; name: string; updatedAt: number }

/** Another tab saved this project after this one opened it. Saving now would erase that work. */
export class ConflictError extends Error {
  constructor() { super('This project was changed in another tab'); }
}

/** Projects kept in this browser. */
export class ProjectStorage {
  private constructor(private db: IDBPDatabase<Schema>) {}

  static async open(name = 'veyra'): Promise<ProjectStorage> {
    return new ProjectStorage(await openDB<Schema>(name, 1, {
      upgrade(db) {
        db.createObjectStore('projects', { keyPath: 'id' });
        db.createObjectStore('assets');
      },
    }));
  }

  async list(): Promise<ProjectSummary[]> {
    const rows = await this.db.getAll('projects');
    return rows.map(({ id, name, updatedAt }) => ({ id, name, updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** The scenes themselves, to learn from. */
  async scenes(): Promise<(ProjectSummary & { scene: Scene })[]> {
    const rows = await this.db.getAll('projects');
    return rows.sort((a, b) => b.updatedAt - a.updatedAt).flatMap(({ id, name, updatedAt, scene }) => {
      try { return [{ id, name, updatedAt, scene: parseScene(scene) }]; } catch { return []; } // Opening that project says what is wrong with it.
    });
  }

  async load(id: string): Promise<{ scene: Scene; recipe: unknown; files: Map<string, ArrayBuffer>; revision: number }> {
    const tx = this.db.transaction(['projects', 'assets']);
    const row = await tx.objectStore('projects').get(id);
    if (!row) throw new Error('That project is no longer in this browser');
    const files = new Map<string, ArrayBuffer>();
    for (const [, file] of await tx.objectStore('assets').getAllKeys(projectRange(id))) files.set(file, (await tx.objectStore('assets').get([id, file]))!);
    for (const { id: asset, file } of row.scene.assets) if (!files.has(file) && !detailOf(asset)) throw new Error(`${file} is missing from this browser's storage`);
    // Checked like any other file, so a scene saved by an older Veyra gains new defaults.
    return { scene: parseScene(row.scene), recipe: row.recipe, files, revision: row.revision };
  }

  /** Writes the scene and its models together, so a crash never leaves one without the other. */
  async save(id: string, scene: Scene, files: ReadonlyMap<string, ArrayBuffer>, revision: number, recipe?: Recipe): Promise<number> {
    const tx = this.db.transaction(['projects', 'assets'], 'readwrite');
    const projects = tx.objectStore('projects');
    const assets = tx.objectStore('assets');
    if (((await projects.get(id))?.revision ?? 0) !== revision) {
      tx.abort();
      await tx.done.catch(() => {});
      throw new ConflictError();
    }
    const wanted = new Set([...[...scene.assets, ...(recipe ? filesIn(recipe) : [])].map((a) => a.file), ...(recipe ? detailFilesIn(recipe) : [])]);
    for (const [owner, file] of await assets.getAllKeys(projectRange(id))) {
      if (!wanted.delete(file)) await assets.delete([owner, file]);
    }
    // A detailed shape can be waiting to be made again. Its steps are saved, and they are enough for that.
    for (const file of wanted) if (files.has(file) || !isDetail(file)) await assets.put(files.get(file)!, [id, file]);
    await projects.put({ id, name: scene.name, updatedAt: Date.now(), revision: revision + 1, scene, ...(recipe ? { recipe: packRecipe(recipe) } : {}) });
    await tx.done;
    return revision + 1;
  }

  async remove(id: string): Promise<void> {
    const tx = this.db.transaction(['projects', 'assets'], 'readwrite');
    await tx.objectStore('projects').delete(id);
    await tx.objectStore('assets').delete(projectRange(id));
    await tx.done;
  }
}

const isDetail = (file: string): boolean => /^(models|sources)\//.test(file);
const projectRange = (id: string) => IDBKeyRange.bound([id, ''], [id, '\uffff']);
