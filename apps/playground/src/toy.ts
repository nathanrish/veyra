import {
  addNode, History, parseScene, removeNode, updateNode, usesPhysics, type Scene, type SceneNode,
} from '@veyra/core';
import type { Ready } from '@veyra/scenes';

export const MOST_ADDED = 40;
export const PALETTE = [
  { name: 'Red', color: '#f0412e' }, { name: 'Yellow', color: '#ffc62e' }, { name: 'Green', color: '#1f9d6b' }, { name: 'Blue', color: '#2447e8' },
  { name: 'Violet', color: '#7b61ff' }, { name: 'Pink', color: '#ff8fb1' }, { name: 'White', color: '#ffffff' }, { name: 'Black', color: '#1d1f33' },
];
const MADE = 'mine-';

/** One ready-made scene and what the visitor has changed in it. Kept in this browser only. */
export class Toy {
  readonly original: Scene;
  #history: History;
  #listeners = new Set<() => void>();
  #key: string;
  #drags = 0;

  constructor(readonly ready: Ready, private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null) {
    this.original = parseScene(ready.scene);
    this.#key = `veyra.playground.${ready.id}.${ready.version}`;
    this.#history = new History(this.#load() ?? this.original);
  }

  get scene(): Scene { return this.#history.scene; }
  getScene = (): Scene => this.#history.scene;
  subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  get undoLabel(): string | null { return this.#history.undoLabel; }
  get changed(): boolean { return this.scene !== this.original; }
  get added(): number { return this.scene.nodes.filter((n) => n.id.startsWith(MADE)).length; }

  node(id: string | null): SceneNode | undefined { return this.scene.nodes.find((n) => n.id === id); }
  /** What a visitor can pick from: everything with a shape or a model of its own. */
  get things(): SceneNode[] { return this.scene.nodes.filter((n) => n.shape || n.asset); }

  #load(): Scene | null {
    try {
      const saved = this.storage?.getItem(this.#key);
      return saved ? parseScene(JSON.parse(saved)) : null;
    } catch { return null; } // Damaged, or from a browser that keeps nothing: begin with the original.
  }

  #changed(): void {
    try {
      if (this.changed) this.storage?.setItem(this.#key, JSON.stringify(this.scene));
      else this.storage?.removeItem(this.#key);
    } catch { /* No room, or not allowed. Playing goes on without saving. */ }
    for (const listener of this.#listeners) listener();
  }

  #commit(label: string, scene: Scene, merge: string | null = null): void {
    this.#history.commit(label, scene, merge);
    this.#changed();
  }

  /** Ends a run of small changes, such as one pull on a slider, so that undo takes them back together. */
  seal(): void { this.#history.seal(); this.#drags++; }
  undo(): void { if (this.#history.undo()) this.#changed(); }
  startOver(): void { if (this.changed) this.#commit('Start over', this.original); }

  recolour(id: string, color: string): void {
    const { shape } = this.node(id)!;
    if (shape) this.#commit('Colour', updateNode(this.scene, id, { shape: { ...shape, color } }), `colour.${id}`);
  }

  /** Whether an animation decides this about a thing, so that a visitor cannot. */
  animates(id: string, group: 'position' | 'scale'): boolean {
    return this.scene.timelines.some((t) => t.tracks.some((k) => k.node === id && k.part === undefined && k.property.startsWith(group)));
  }

  /** Size compared with how it came: 1 is as it was. */
  sizeOf(id: string): number {
    const scale = this.node(id)!.scale[0];
    return scale / (this.original.nodes.find((n) => n.id === id)?.scale[0] ?? 1);
  }
  resize(id: string, size: number): void {
    const node = this.node(id)!;
    const by = size / this.sizeOf(id);
    this.#commit('Size', updateNode(this.scene, id, { scale: node.scale.map((s) => s * by) as [number, number, number] }), `size.${id}`);
  }
  move(id: string, position: [number, number, number]): void {
    this.#commit('Move', updateNode(this.scene, id, { position }), `move.${id}.${this.#drags}`);
  }

  canRemove(id: string): boolean { return id !== this.scene.player?.node && !this.ready.still.includes(id); }
  remove(id: string): void { this.#commit('Remove', removeNode(this.scene, id)); }

  add(type: 'box' | 'sphere' | 'cylinder', random = Math.random): string | null {
    if (this.added >= MOST_ADDED) return null;
    let n = 1;
    while (this.node(`${MADE}${n}`)) n++;
    const [x, y, z] = this.ready.spot;
    const near = () => (random() - 0.5) * 1.6;
    const { scene, id } = addNode(this.scene, {
      id: `${MADE}${n}`, name: { box: 'Box', sphere: 'Ball', cylinder: 'Cylinder' }[type] + ` ${n}`, position: [x + near(), y, z + near()],
      shape: { type, color: PALETTE[Math.floor(random() * 6)]!.color }, ...(usesPhysics(this.original) ? { body: 'falling' as const } : {}),
    });
    this.#commit('Add', scene);
    return id;
  }

  background(color: string): void { this.#commit('Background', { ...this.scene, background: color }, 'background'); }

  #lights = (scene: Scene) => scene.nodes.filter((n) => n.light);
  /** Brightness compared with how the scene came. */
  get brightness(): number {
    const [now, was] = [this.scene, this.original].map((s) => this.#lights(s)[0]!.light!.intensity) as [number, number];
    return now / was;
  }
  brighten(to: number): void {
    const was = new Map(this.#lights(this.original).map((n) => [n.id, n.light!.intensity]));
    this.#light('Light', (n) => ({ intensity: was.get(n.id)! * to }));
  }
  get sunColor(): string { return this.#lights(this.scene).find((n) => n.light!.type === 'sun')!.light!.color; }
  tint(color: string): void { this.#light('Light colour', (n) => (n.light!.type === 'sun' ? { color } : {})); }
  #light(label: string, change: (n: SceneNode) => object): void {
    this.#commit(label, { ...this.scene, nodes: this.scene.nodes.map((n) => (n.light ? { ...n, light: { ...n.light, ...change(n) } } : n)) }, label);
  }
}
