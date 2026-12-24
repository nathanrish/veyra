import { Things } from '@veyra/player/things';
import type { SceneView } from '@veyra/player/view';
import { withDescendants, type Kind, type Scene } from '@veyra/core';
import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3, type PerspectiveCamera } from 'three';
import { takenOut } from './recognise/apply.ts';

/** How near a finger or a pointer has to be to take hold of a line, in pixels. */
const REACH = 14;
const COLOR = 0xf2b84b;

interface Line {
  /** What turns around it, and what choosing this line says about that. */
  id: string;
  change: Partial<Kind>;
  now: boolean;
  /** Its ends, as the thing itself sees them. */
  ends: [Vector3, Vector3];
}

/** The scene with only some of its things at work. */
export function onlyAtWork(scene: Scene, ids: ReadonlySet<string>, change?: Partial<Kind>): Scene {
  return { ...scene, nodes: scene.nodes.map(({ kind, ...node }) => (kind && ids.has(node.id) ? { ...node, kind: { ...kind, ...change } as Kind } : node)) };
}
/** A thing, and every thing that is a part of the same model. */
export const worksIn = (scene: Scene, id: string): Set<string> => new Set([id, ...takenOut(scene, id).map((n) => n.id)].filter((x) => scene.nodes.find((n) => n.id === x)?.kind));

/** Shows the line that a door or a fan turns around, and lets it be dragged to one of the others it could have. */
export class TurningView {
  readonly #group = new Group();
  readonly #rod = new CylinderGeometry(1, 1, 1, 12);
  readonly #knob = new SphereGeometry(1, 16, 12);
  readonly #bright = new MeshBasicMaterial({ color: COLOR, depthTest: false, transparent: true, toneMapped: false });
  readonly #faint = new MeshBasicMaterial({ color: COLOR, depthTest: false, transparent: true, opacity: 0.35, toneMapped: false });
  #lines: Line[] = [];
  #drawn: { line: Line; group: Group }[] = [];
  /** The one it would turn around if it were let go now. */
  #aimed: Line | null = null;
  #held: string | null = null;

  constructor(parent: { add(o: Group): unknown }, private view: () => SceneView) { this.#group.renderOrder = 10; parent.add(this.#group); }

  get held(): boolean { return this.#held !== null; }

  show(scene: Scene, selection: string): void {
    this.#lines = [];
    this.#held = this.#aimed = null;
    for (const id of worksIn(scene, selection)) {
      const kind = scene.nodes.find((n) => n.id === id)!.kind!;
      const changes: Partial<Kind>[] = kind.is === 'door' ? (['left', 'right'] as const).map((hinge) => ({ hinge })) : kind.is === 'fan' ? (['x', 'y', 'z'] as const).map((axle) => ({ axle })) : [];
      for (const change of changes) {
        const things = new Things(onlyAtWork(scene, new Set([id]), change), this.view(), { still: true }), ends = things.lineOf(id);
        things.leave();
        if (ends) this.#lines.push({ id, change, now: Object.entries(change).every(([k, v]) => kind[k as keyof Kind] === v), ends: ends.map((e) => this.view().object(id).worldToLocal(e)) as [Vector3, Vector3] });
      }
    }
    this.#draw();
  }
  hide(): void { if (this.#lines.length) { this.#lines = []; this.#held = this.#aimed = null; this.#draw(); } }

  #draw(): void {
    this.#group.clear();
    this.#drawn = this.#lines.filter((l) => (this.#held ? l.id === this.#held : l.now)).map((line) => {
      const group = new Group(), material = line === this.#aimed || (!this.#held && line.now) ? this.#bright : this.#faint;
      group.add(new Mesh(this.#rod, material), new Mesh(this.#knob, material), new Mesh(this.#knob, material));
      for (const o of group.children) o.renderOrder = 10;
      this.#group.add(group);
      return { line, group };
    });
  }

  #ends({ id, ends }: Line): [Vector3, Vector3] {
    const object = this.view().object(id);
    object.updateWorldMatrix(true, false);
    return ends.map((e) => object.localToWorld(e.clone())) as [Vector3, Vector3];
  }

  /** Puts every line where its thing is now, as thick as ever, however far away. */
  place(camera: PerspectiveCamera): void {
    for (const { line, group } of this.#drawn) {
      const [a, b] = this.#ends(line), [rod, one, other] = group.children as [Mesh, Mesh, Mesh];
      const thick = camera.position.distanceTo(a.clone().lerp(b, 0.5)) * Math.tan((camera.fov * Math.PI) / 360) * 0.007;
      rod.position.copy(a).lerp(b, 0.5);
      rod.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
      rod.scale.set(thick * 0.7, a.distanceTo(b), thick * 0.7);
      one.position.copy(a);
      other.position.copy(b);
      for (const knob of [one, other]) knob.scale.setScalar(thick * 2.4);
    }
  }

  /** How far a place on the screen is from a line, in pixels. */
  #away(line: Line, x: number, y: number, camera: PerspectiveCamera, box: DOMRect): number {
    const [a, b] = this.#ends(line).map((p) => p.project(camera)).map((p) => (p.z < 1 ? { x: box.left + ((p.x + 1) / 2) * box.width, y: box.top + ((1 - p.y) / 2) * box.height } : null));
    if (!a || !b) return Infinity;
    const long = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, along = long ? Math.min(Math.max(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / long, 0), 1) : 0;
    return Math.hypot(a.x + along * (b.x - a.x) - x, a.y + along * (b.y - a.y) - y);
  }
  #nearest(lines: Line[], x: number, y: number, camera: PerspectiveCamera, box: DOMRect): { line: Line; away: number } | null {
    return lines.map((line) => ({ line, away: this.#away(line, x, y, camera, box) })).sort((a, b) => a.away - b.away)[0] ?? null;
  }

  under(x: number, y: number, camera: PerspectiveCamera, box: DOMRect): boolean {
    const found = this.#nearest(this.#lines.filter((l) => l.now), x, y, camera, box);
    return !!found && found.away <= REACH;
  }
  /** Takes hold of the line there, and shows where else it could be. */
  take(x: number, y: number, camera: PerspectiveCamera, box: DOMRect): boolean {
    if (!this.under(x, y, camera, box)) return false;
    this.#aimed = this.#nearest(this.#lines.filter((l) => l.now), x, y, camera, box)!.line;
    this.#held = this.#aimed.id;
    this.#draw();
    return true;
  }
  aim(x: number, y: number, camera: PerspectiveCamera, box: DOMRect): void {
    const next = this.#nearest(this.#lines.filter((l) => l.id === this.#held), x, y, camera, box)?.line;
    if (next && next !== this.#aimed) { this.#aimed = next; this.#draw(); }
  }
  /** Lets go. Answers what has changed, if anything has. */
  drop(): { id: string; change: Partial<Kind> } | null {
    const aimed = this.#aimed;
    this.#held = this.#aimed = null;
    this.#draw();
    return aimed && !aimed.now ? aimed : null;
  }

  dispose(): void {
    this.hide();
    this.#group.removeFromParent();
    for (const it of [this.#rod, this.#knob, this.#bright, this.#faint]) it.dispose();
  }
}

const NOBODY = { visitor: null, inTheWay: [], balls: [] };
/** Shows once how something moves, without playing the scene. */
export class TryOut {
  #things: Things;
  #ids: string[];
  #was: Map<string, boolean>;
  #time = 0;
  #back = false;

  constructor(scene: Scene, view: SceneView, id: string, private from: Vector3) {
    const own = worksIn(scene, id), works = scene.nodes.filter((n) => own.has(n.id)).flatMap((n) => (n.kind?.is === 'switch' ? n.kind.works : []));
    this.#things = new Things(onlyAtWork(scene, new Set([...own, ...works])), view, { still: true });
    this.#ids = [...own].filter((x) => this.#things.get(x));
    this.#was = new Map(this.#ids.map((x) => [x, this.#things.isOn(x)]));
    this.#turn();
  }

  #turn(): void {
    for (const id of this.#ids) if (this.#things.isSwitch(id)) this.#things.use(id, this.from); else this.#things.get(id)!.set(this.#back ? this.#was.get(id)! : !this.#was.get(id), this.from);
  }

  /** Goes on for a while. Answers whether there is more to see. */
  step(seconds: number): boolean {
    this.#time += seconds;
    this.#things.step(seconds, NOBODY);
    this.#things.draw();
    if (!this.#back && this.#time > 1.6) { this.#back = true; this.#turn(); }
    return this.#time < 1.7 || (this.#things.active && this.#time < 5);
  }

  stop(): void { this.#things.leave(); }
}

/** Whether there is something to see in trying it out: what needs physics has to be played. */
export const canTry = (scene: Scene, id: string): boolean => [...worksIn(scene, id)].some((x) => ['door', 'drawer', 'fan', 'lamp', 'switch'].includes(scene.nodes.find((n) => n.id === x)!.kind!.is))
  && (!scene.player || !withDescendants(scene, id).has(scene.player.node));
