import { Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three';
import type { SceneNode } from '@veyra/core';
import { boxOf, meshesOf } from './space.ts';
import { placeObject } from './view.ts';
import type { Company, KindOf, Objects, Place, Upright, Working } from './working.ts';

const RAD = Math.PI / 180;

/** A door opens for someone this near, and shuts once they are this much further away. */
const NEAR = 1.3;
const AWAY = 0.5;
/** Degrees a second. */
const SWING = 200;

export class Door implements Working {
  angle = 0;
  wanted = false;
  /** Which way round it opens, chosen as it sets off from being shut. */
  way = 1;
  #near = false;
  #leaf: Object3D;
  #rest: Vector3;
  #restTurn: Quaternion;
  /** In the space the leaf is in: the hinge, along the leaf from it, upwards, and across. */
  #hinge = new Vector3();
  #along: Vector3;
  #up: Vector3;
  #width: number;
  #thick: number;
  #low: number;
  #high: number;

  constructor(readonly node: SceneNode, readonly kind: KindOf<'door'>, leafNode: SceneNode, objects: Objects, before?: Door, /** Works only by a switch. */ private locked = false) {
    const leaf = this.#leaf = objects.object(leafNode.id);
    placeObject(leaf, { ...leafNode, visible: leaf.visible }); // Measured shut.
    this.#rest = leaf.position.clone();
    this.#restTurn = leaf.quaternion.clone();
    leaf.updateWorldMatrix(true, true);
    const parent = leaf.parent!;
    const toParent = parent.matrixWorld.clone().invert();
    const turned = parent.getWorldQuaternion(new Quaternion()).invert().multiply(objects.object(node.id).getWorldQuaternion(new Quaternion()));
    const axis = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(turned);
    // Handles stick out, but they do not make a leaf thicker.
    const box = boxOf(leafNode.shape ? [leaf as Mesh] : meshesOf(leaf, new Set()), new Matrix4().makeRotationFromQuaternion(turned.clone().invert()).multiply(toParent));
    const size = box.getSize(new Vector3()), middle = box.getCenter(new Vector3());
    const sideways = size.z > size.x; // Built facing the X axis.
    this.#up = axis(0, 1, 0);
    const right = sideways ? axis(0, 0, -1) : axis(1, 0, 0);
    this.#along = this.kind.hinge === 'left' ? right : right.clone().negate();
    const wide = sideways ? size.z : size.x;
    this.#thick = Math.min(sideways ? size.x : size.z, wide / 4);
    this.#width = wide - this.#thick / 2;
    // Half its thickness in from the edge, so the leaf turns within its opening and never into the frame.
    this.#hinge.copy(middle).applyQuaternion(turned).addScaledVector(this.#along, -wide / 2 + this.#thick / 2);
    this.#low = -size.y / 2;
    this.#high = size.y / 2;
    if (before) { this.angle = Math.min(before.angle, kind.widest); this.wanted = before.wanted; this.way = before.way; this.#near = before.#near; }
    this.pose();
  }

  get verb(): string | null { return this.locked ? null : this.wanted ? 'Shut' : 'Open'; }
  get on(): boolean { return this.wanted; }
  get active(): boolean { return this.angle !== (this.wanted ? this.kind.widest : 0); }

  /** Someone's place as the door sees it: along the leaf, across it, and whether they are at its height. */
  #seen({ x, z, low, high }: Upright): { along: number; across: number; level: boolean; size: number } {
    const world = this.#leaf.parent!.matrixWorld;
    const hinge = this.#hinge.clone().applyMatrix4(world);
    const size = new Vector3().setFromMatrixColumn(world, 0).length();
    const along = this.#along.clone().transformDirection(world), up = this.#up.clone().transformDirection(world);
    const to = new Vector3(x, (low + high) / 2, z).sub(hinge);
    const height = to.dot(up), half = (high - low) / 2;
    return { along: to.dot(along), across: to.dot(up.cross(along)), size, level: height + half > this.#low * size && height - half < this.#high * size };
  }

  distance(who: Upright): number {
    const { along, across, level, size } = this.#seen(who);
    return level ? Math.hypot(Math.max(0, -along, along - this.#width * size), across) - who.radius : Infinity;
  }

  line(): [Vector3, Vector3] {
    const beyond = 0.06 * (this.#high - this.#low);
    return [this.#low - beyond, this.#high + beyond].map((up) => this.#leaf.parent!.localToWorld(this.#hinge.clone().addScaledVector(this.#up, up))) as [Vector3, Vector3];
  }

  /** How deep someone would stand in the leaf at an angle. */
  #depth(who: Upright, angle: number): number {
    const { along, across, level, size } = this.#seen(who);
    if (!level) return -Infinity;
    const cos = Math.cos(angle * this.way * RAD), sin = Math.sin(angle * this.way * RAD);
    const out = along * cos + across * sin, aside = Math.abs(across * cos - along * sin);
    const half = (this.#thick / 2) * size;
    return who.radius + 0.02 - Math.hypot(Math.max(0, -half - out, out - this.#width * size), Math.max(0, aside - half));
  }

  /** Sets off, away from whoever opens it. */
  open(from: Place): boolean {
    const shut = this.angle === 0;
    if (shut) this.way = this.#seen({ x: from.x, z: from.z, low: from.y, high: from.y, radius: 0 }).across > 0 ? -1 : 1;
    this.wanted = true;
    return shut;
  }

  set(on: boolean, from: Place): boolean {
    if (on) return this.open(from);
    this.wanted = false;
    return false;
  }

  /** Answers whether it has begun to open. */
  step(seconds: number, { visitor: one, others = [], inTheWay }: Company): boolean {
    let opened = false;
    const [visitor = null] = [...(one ? [one] : []), ...others].sort((a, b) => this.distance(a) - this.distance(b));
    const gap = visitor && !this.locked ? this.distance(visitor) : Infinity;
    if (!this.#near && gap < NEAR) {
      this.#near = true;
      opened = !this.wanted && this.open({ ...visitor!, y: (visitor!.low + visitor!.high) / 2 });
    } else if (this.#near && gap > NEAR + AWAY) {
      this.#near = false;
      this.wanted = false;
    }
    const left = (this.wanted ? this.kind.widest : 0) - this.angle;
    if (left) {
      const by = Math.min(Math.abs(left), Math.max(15, Math.min(SWING, Math.abs(left) * 7)) * seconds);
      const next = this.angle + Math.sign(left) * by;
      // It waits for whoever stands in its way, and never pushes them.
      const blocked = inTheWay.some((who) => { const depth = this.#depth(who, next); return depth > 0 && depth > this.#depth(who, this.angle) - 1e-6; });
      if (!blocked) { this.angle = Math.abs(left) - by < 1e-4 ? (this.wanted ? this.kind.widest : 0) : next; this.pose(); }
    }
    return opened;
  }

  pose(): void {
    const by = new Quaternion().setFromAxisAngle(this.#up, this.angle * this.way * RAD);
    this.#leaf.position.copy(this.#rest).sub(this.#hinge).applyQuaternion(by).add(this.#hinge);
    this.#leaf.quaternion.copy(by).multiply(this.#restTurn);
  }
}
