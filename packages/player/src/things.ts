import { withDescendants, type Scene, type SceneNode } from '@veyra/core';
import { Vector3 } from 'three';
import { Cloth } from './cloth.ts';
import { Door } from './door.ts';
import { Drawers, Fan, Lamp, Switch } from './gadgets.ts';
import { meshesOf } from './space.ts';
import type { Company, Objects, Offer, Place, Upright, Working } from './working.ts';

/** How things with a kind work. Loaded only for scenes that have one. */

export { Actor } from './actor.ts';
export { Car } from './car.ts';
export { showLamp } from './gadgets.ts';
export { Glass } from './glass.ts';
export type { Company, Offer, Place, Round, Upright } from './working.ts';

export interface ThingsOptions {
  /** Earlier things, to carry on from how they stand. */
  before?: Things;
  /** Nothing moves until a visitor makes it. */
  still?: boolean;
}

/** Everything that works without physics. Cars, balls and glass need that, and are worked by it. */
export class Things {
  #works = new Map<string, Working>();
  /** Doors that a switch works do not open by themselves. */
  #joined = new Set<string>();

  constructor(private scene: Scene, private objects: Objects, { before, still = false }: ThingsOptions = {}) {
    const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
    const hasLooks = (node: SceneNode) => meshesOf(objects.object(node.id), new Set()).length > 0;
    for (const { kind } of scene.nodes) if (kind?.is === 'switch') for (const id of kind.works) this.#joined.add(id);
    // What stays has to give back what it borrowed first, so that the next one measures the right thing.
    for (const [id, work] of before ? before.#works : []) if (nodes.get(id)?.kind?.is !== before!.#kindOf(id)) work.leave?.();
    for (const node of scene.nodes) {
      const { id, kind } = node;
      if (!kind || !canWork(scene, node)) continue;
      const old = before && before.#kindOf(id) === kind.is ? before.#works.get(id) : undefined;
      switch (kind.is) {
        case 'door': {
          const leaf = nodes.get(kind.leaf ?? id)!;
          if (hasLooks(leaf)) this.#works.set(id, new Door(node, kind, leaf, objects, old as Door | undefined, this.#joined.has(id)));
          break;
        }
        case 'lamp': {
          const was = before?.scene.nodes.find((n) => n.id === id)?.kind;
          this.#works.set(id, new Lamp(scene, id, objects, old && was?.is === 'lamp' && was.on === kind.on ? old.on : kind.on));
          break;
        }
        case 'fan': this.#works.set(id, new Fan(node, kind, nodes.get(kind.blades ?? id)!, objects, still, old as Fan | undefined)); break;
        case 'drawer': {
          const parts = (kind.drawers.length ? kind.drawers : [id]).map((part) => nodes.get(part)!);
          if (parts.some(hasLooks)) this.#works.set(id, new Drawers(node, kind, parts, objects, old as Drawers | undefined));
          break;
        }
        case 'cloth': {
          const sheet = nodes.get(kind.sheet ?? id)!;
          if (hasLooks(sheet)) this.#works.set(id, new Cloth(node, kind, sheet, objects, still, old as Cloth | undefined));
          break;
        }
        case 'switch':
          this.#works.set(id, new Switch(node, kind.lever ? nodes.get(kind.lever) : undefined, objects, () => kind.works.flatMap((other) => {
            const work = this.#works.get(other);
            return work && !(work instanceof Switch) && !(work instanceof Cloth) ? [work] : [];
          })));
      }
    }
    this.#settle();
  }

  #kindOf(id: string): string | undefined { return this.#works.has(id) ? this.scene.nodes.find((n) => n.id === id)?.kind?.is : undefined; }
  /** Switches show at once what they work, wherever that was turned on or off. */
  #settle(): void { for (const work of this.#works.values()) if (work instanceof Switch) work.step(); }

  get active(): boolean { return [...this.#works.values()].some((w) => w.active); }

  /** Puts out again what a new colour has lit. */
  refresh(): void { for (const work of this.#works.values()) work.refresh?.(); }

  /** Puts everything back that was borrowed from the picture. */
  leave(): void { for (const work of this.#works.values()) work.leave?.(); }

  isOpen(id: string): boolean { const work = this.#works.get(id); return work instanceof Door ? !!work.angle : work instanceof Drawers && work.on; }
  isOn(id: string): boolean { return !!this.#works.get(id)?.on; }
  isSwitch(id: string): boolean { return this.#works.get(id) instanceof Switch; }
  /** The ends of the line that it turns around, in the scene. */
  lineOf(id: string): [Vector3, Vector3] | null { return this.#works.get(id)?.line?.() ?? null; }
  /** The one with this id. */
  get(id: string): Working | undefined { return this.#works.get(id); }

  has(id: string): boolean { return !!this.#works.get(id)?.verb; }

  /** Works a thing for someone at a place. Answers what has begun to open. */
  use(id: string, from: Place, pressed: readonly string[] = []): string[] {
    const work = this.#works.get(id);
    if (!work) return [];
    const opened: string[] = [];
    if (work instanceof Switch) {
      const on = !work.on;
      for (const other of new Set((this.scene.nodes.find((n) => n.id === id)!.kind as { works: string[] }).works)) {
        const one = this.#works.get(other);
        if (one && !(one instanceof Switch) && one.set(on, from)) opened.push(other);
      }
    } else if (work.use?.(from, pressed) ?? work.set(!work.on, from)) opened.push(id);
    this.#settle();
    return opened;
  }

  /** Makes way for whoever is around, once they have moved. */
  follow(seconds: number, company: Company): void { for (const work of this.#works.values()) work.follow?.(seconds, company); }

  draw(): void { for (const work of this.#works.values()) work.draw?.(); }

  /** Answers which doors have begun to open by themselves. */
  step(seconds: number, company: Company): string[] {
    return [...this.#works].flatMap(([id, work]) => (work.step?.(seconds, company) ? [id] : []));
  }

  offers(): Offer[] { return [...this.#works].flatMap(([id, { verb }]) => (verb && !(this.#joined.has(id) && this.#works.get(id) instanceof Door) ? [{ id, verb }] : [])); }

  distance(id: string, who: Upright): number {
    const work = this.#works.get(id);
    if (work?.distance) return work.distance(who);
    const at = this.objects.object(id).getWorldPosition(new Vector3());
    return at.y > who.high + 1 || at.y < who.low - 3 ? Infinity : Math.hypot(at.x - who.x, at.z - who.z) - who.radius;
  }
}

/** Whether a thing can move by itself: not while it carries the player's own object, or is carried by it. A character is the player. */
export function canWork(scene: Scene, node: SceneNode): boolean {
  const player = scene.player?.node;
  return !player || node.kind?.is === 'character' || (!withDescendants(scene, node.id).has(player) && !withDescendants(scene, player).has(node.id));
}
