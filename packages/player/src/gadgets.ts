import { Box3, Matrix4, Quaternion, Vector3, type BufferGeometry, type Mesh, type MeshStandardMaterial, type Object3D, type PointLight } from 'three';
import { withDescendants, type Scene, type SceneNode } from '@veyra/core';
import { boxOf, cornersOf, meshesOf } from './space.ts';
import { placeObject } from './view.ts';
import { directionIn, type Company, type KindOf, type Objects, type Place, type Upright, type Working } from './working.ts';

// Lamps

/** Lights up a lamp's bulbs and glowing parts, or puts them out. */
export function showLamp(scene: Scene, id: string, objects: Objects, on: boolean): void {
  const inside = withDescendants(scene, id);
  for (const { id: part, light, shape } of scene.nodes) {
    if (!inside.has(part)) continue;
    // Its strength rather than its visibility: fewer lamps would mean building every material again.
    if (light?.type === 'lamp') (objects.object(part) as PointLight).intensity = on ? light.intensity : 0;
    if (shape?.glow) ((objects.object(part) as Mesh).material as MeshStandardMaterial).emissiveIntensity = on ? shape.glow : 0;
  }
}

export class Lamp implements Working {
  readonly active = false;
  constructor(private scene: Scene, private id: string, private objects: Objects, public on: boolean) { this.refresh(); }

  get verb(): string { return this.on ? 'Turn off' : 'Turn on'; }
  set(on: boolean): boolean { this.on = on; this.refresh(); return false; }
  refresh(): void { showLamp(this.scene, this.id, this.objects, this.on); }
}

// Switches

/** Degrees that a lever tips over to either side. */
const TIP = 14;

/** Works other things, and shows whether any of them is on. */
export class Switch implements Working {
  readonly active = false;
  #lever: Object3D | null;
  #rest = new Quaternion();
  #around = new Vector3();
  #tipped: boolean | null = null;

  constructor(node: SceneNode, lever: SceneNode | undefined, objects: Objects, private joined: () => Working[]) {
    this.#lever = lever ? objects.object(lever.id) : null;
    if (!this.#lever || !lever) return;
    placeObject(this.#lever, { ...lever, visible: this.#lever.visible });
    this.#rest.copy(this.#lever.quaternion);
    this.#around = directionIn(this.#lever.parent!, objects.object(node.id), new Vector3(1, 0, 0));
  }

  get on(): boolean { return this.joined().some((t) => t.on); }
  get verb(): string | null { return this.joined().length ? 'Press' : null; }
  set(): boolean { return false; }
  /** Follows what it works, whoever turned that on or off. */
  step(): boolean {
    const { on } = this;
    if (!this.#lever || on === this.#tipped) return false;
    this.#tipped = on;
    this.#lever.quaternion.setFromAxisAngle(this.#around, ((on ? 1 : -1) * TIP * Math.PI) / 180).multiply(this.#rest);
    return false;
  }
}

// Fans

/** Seconds to get up to speed, and longer to run down. */
const START = 0.7;
const STOP = 1.8;

export class Fan implements Working {
  on: boolean;
  /** How fast it goes now, as a share of its speed. */
  pace: number;
  angle = 0;
  #blades: Object3D;
  #rest: Vector3;
  #restTurn: Quaternion;
  #middle: Vector3;
  #around: Vector3;

  constructor(node: SceneNode, readonly kind: KindOf<'fan'>, bladesNode: SceneNode, objects: Objects, still: boolean, before?: Fan) {
    const blades = this.#blades = objects.object(bladesNode.id);
    placeObject(blades, { ...bladesNode, visible: blades.visible }); // Measured before it has turned.
    blades.updateWorldMatrix(true, true);
    this.#rest = blades.position.clone();
    this.#restTurn = blades.quaternion.clone();
    this.#around = directionIn(blades.parent!, objects.object(node.id), new Vector3(Number(kind.axle === 'x'), Number(kind.axle === 'y'), Number(kind.axle === 'z')));
    this.#middle = balanceOf(meshesOf(blades, new Set()), blades.parent!.matrixWorld.clone().invert()) ?? this.#rest.clone();
    const goesOn = before && before.kind.on === kind.on;
    this.on = goesOn ? before.on : kind.on && !still;
    this.pace = goesOn ? before.pace : this.on ? 1 : 0;
    this.angle = before?.angle ?? 0;
    this.#show();
  }

  get active(): boolean { return this.on || this.pace > 0; }
  get verb(): string { return this.on ? 'Turn off' : 'Turn on'; }
  set(on: boolean): boolean { this.on = on; return false; }

  line(): [Vector3, Vector3] {
    const parent = this.#blades.parent!, box = boxOf(meshesOf(this.#blades, new Set()), parent.matrixWorld.clone().invert());
    const half = 0.4 * box.getSize(new Vector3()).length();
    return [-half, half].map((by) => parent.localToWorld(this.#middle.clone().addScaledVector(this.#around, by))) as [Vector3, Vector3];
  }

  step(seconds: number): boolean {
    if (!this.active) return false;
    this.pace = Math.min(Math.max(this.pace + (this.on ? seconds / START : -seconds / STOP), 0), 1);
    this.angle = (this.angle + this.kind.speed * this.pace * seconds * 2 * Math.PI) % (2 * Math.PI);
    this.#show();
    return false;
  }

  #show(): void {
    const by = new Quaternion().setFromAxisAngle(this.#around, this.angle);
    this.#blades.position.copy(this.#rest).sub(this.#middle).applyQuaternion(by).add(this.#middle);
    this.#blades.quaternion.copy(by).multiply(this.#restTurn);
  }
}

/** The point that a surface would balance on. The middle of the box around three blades is not where they turn. */
function balanceOf(meshes: Mesh[], to: Matrix4): Vector3 | null {
  const sum = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3(), side = new Vector3(), other = new Vector3();
  let all = 0;
  for (const mesh of meshes) {
    const corners = cornersOf(mesh, to), index = (mesh.geometry as BufferGeometry).getIndex();
    const at = (i: number) => (index ? index.getX(i) : i) * 3;
    const count = index?.count ?? corners.length / 3;
    for (let i = 0; i + 2 < count; i += 3) {
      a.fromArray(corners, at(i)); b.fromArray(corners, at(i + 1)); c.fromArray(corners, at(i + 2));
      const area = side.subVectors(b, a).cross(other.subVectors(c, a)).length();
      sum.addScaledVector(a.add(b).add(c), area / 3);
      all += area;
    }
  }
  return all ? sum.divideScalar(all) : null;
}

// Drawers

/** Seconds that a drawer takes to come out. */
const SLIDE = 0.45;
const FRONTS = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0] } as const;

interface Drawer {
  id: string;
  object: Object3D;
  rest: Vector3;
  /** All the way out, in the space it is in. */
  way: Vector3;
  /** Its box when shut and its way out, in the thing's own directions and the world's units. */
  box: Box3;
  out: Vector3;
  wanted: boolean;
  /** From shut to all the way out. */
  share: number;
}

export class Drawers implements Working {
  #drawers: Drawer[];
  #thing: Object3D;

  constructor(node: SceneNode, kind: KindOf<'drawer'>, parts: SceneNode[], objects: Objects, before?: Drawers) {
    const thing = this.#thing = objects.object(node.id);
    for (const part of parts) { const o = objects.object(part.id); placeObject(o, { ...part, visible: o.visible }); } // Measured shut.
    thing.updateWorldMatrix(true, true);
    const own = this.#own();
    const front = new Vector3(...FRONTS[kind.front]);
    this.#drawers = parts.flatMap((part) => {
      const object = objects.object(part.id);
      const box = boxOf(meshesOf(object, new Set()), own);
      if (box.isEmpty()) return [];
      const size = box.getSize(new Vector3());
      const out = front.clone().multiplyScalar(kind.reach * Math.abs(size.dot(front)));
      const parent = object.parent!;
      const toParent = new Matrix4().extractRotation(thing.matrixWorld).premultiply(parent.matrixWorld.clone().invert());
      const way = out.clone().applyMatrix4(toParent.setPosition(0, 0, 0));
      const old = before ? before.#drawers.find((d) => d.id === part.id) : undefined;
      return [{ id: part.id, object, rest: object.position.clone(), way, box, out, wanted: old?.wanted ?? false, share: old?.share ?? 0 }];
    });
    this.#show();
  }

  /** From the world to the thing's own directions, leaving out its size. */
  #own(): Matrix4 {
    const { matrixWorld } = this.#thing;
    return new Matrix4().extractRotation(matrixWorld).setPosition(new Vector3().setFromMatrixPosition(matrixWorld)).invert();
  }

  get active(): boolean { return this.#drawers.some((d) => d.share !== Number(d.wanted)); }
  get on(): boolean { return this.#drawers.some((d) => d.wanted); }
  get verb(): string { return this.#drawers.every((d) => d.wanted) ? 'Shut' : 'Open'; }

  set(on: boolean): boolean {
    const opens = on && this.#drawers.some((d) => !d.share);
    for (const d of this.#drawers) d.wanted = on;
    return opens;
  }

  /** The one that is pressed. Without a finger on one they open one after another, and then shut together. */
  use(_: Place, pressed: readonly string[]): boolean {
    const one = this.#drawers.find((d) => pressed.includes(d.id)) ?? this.#drawers.find((d) => !d.wanted);
    if (!one) return this.set(false);
    one.wanted = !one.wanted;
    return one.wanted && !one.share;
  }

  step(seconds: number, { inTheWay }: Company): boolean {
    if (!this.active) return false;
    const people = inTheWay.map((who) => ({ who, at: new Vector3(who.x, (who.low + who.high) / 2, who.z).applyMatrix4(this.#own()) }));
    for (const d of this.#drawers) {
      const left = Number(d.wanted) - d.share;
      if (!left) continue;
      const by = Math.min(Math.abs(left), Math.max(0.25, Math.min(1, Math.abs(left) * 3)) * (seconds / SLIDE));
      const next = Math.abs(left) - by < 1e-5 ? Number(d.wanted) : d.share + Math.sign(left) * by;
      // Like a door, it waits for whoever stands in its way.
      const depth = (share: number, { who, at }: typeof people[number]) => {
        const box = d.box.clone().translate(d.out.clone().multiplyScalar(share));
        if (at.y + (who.high - who.low) / 2 < box.min.y || at.y - (who.high - who.low) / 2 > box.max.y) return -Infinity;
        return who.radius + 0.02 - box.distanceToPoint(at.setY(Math.min(Math.max(at.y, box.min.y), box.max.y)));
      };
      if (people.some((p) => { const deep = depth(next, p); return deep > 0 && deep > depth(d.share, p) - 1e-6; })) continue;
      d.share = next;
    }
    this.#show();
    return false;
  }

  #show(): void { for (const d of this.#drawers) d.object.position.copy(d.rest).addScaledVector(d.way, d.share); }

  distance(who: Upright): number {
    const at = new Vector3(who.x, (who.low + who.high) / 2, who.z).applyMatrix4(this.#own());
    const half = (who.high - who.low) / 2;
    return Math.min(...this.#drawers.map(({ box, out, share }) => {
      const now = box.clone().translate(out.clone().multiplyScalar(share));
      if (at.y + half < now.min.y - 0.3 || at.y - half > now.max.y + 1) return Infinity;
      return now.distanceToPoint(at.clone().setY(Math.min(Math.max(at.y, now.min.y), now.max.y))) - who.radius;
    }));
  }
}
