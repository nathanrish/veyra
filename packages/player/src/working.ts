import { Quaternion, Vector3, type Object3D } from 'three';
import type { Kind } from '@veyra/core';
import type { Stage } from './physics.ts';

/** What everything that works by itself has in common. */

export type KindOf<Is extends Kind['is']> = Extract<Kind, { is: Is }>;
export type Objects = Pick<Stage, 'object'>;
export interface Place { x: number; y: number; z: number }

/** Someone or something standing upright: the player, or a stretch of a car. */
export interface Upright { x: number; z: number; radius: number; low: number; high: number }
/** A ball, as whatever it runs into sees it. */
export interface Round extends Place { radius: number }

/** Who and what is around in one step. */
export interface Company {
  /** Whoever doors open for. */
  visitor: Upright | null;
  /** Others in the same scene, from other browsers. Doors open for them too. */
  others?: Upright[];
  /** Everyone that nothing may push. */
  inTheWay: Upright[];
  balls: Round[];
}

/** What a visitor could do with a thing now, in words for a button. */
export interface Offer { id: string; verb: string }

/** Something that works without physics. */
export interface Working {
  /** What using it would do now, in a word. Nothing, if it cannot be used. */
  readonly verb: string | null;
  /** Whether it still moves by itself. */
  readonly active: boolean;
  /** Whether it is turned on, or open. */
  readonly on: boolean;
  /** Turns it on or off, or opens or shuts it, for someone at a place. Answers whether it has begun to open. */
  set(on: boolean, from: Place): boolean;
  /** Works it by hand. "Pressed" are the nodes under the visitor's finger. */
  use?(from: Place, pressed: readonly string[]): boolean;
  /** Goes on by itself for a while. Answers whether it has begun to open. */
  step?(seconds: number, company: Company): boolean;
  /** Makes way for whoever is around, once they have moved. */
  follow?(seconds: number, company: Company): void;
  /** Brings the picture up to date, before it is drawn. */
  draw?(): void;
  distance?(who: Upright): number;
  /** The ends of the line that it turns around, in the scene. */
  line?(): [Vector3, Vector3];
  /** Shows again how it stands, after its author changed how it looks. */
  refresh?(): void;
  /** Puts back what it borrowed from the picture. */
  leave?(): void;
}

/** A direction of a thing, as whatever a part of it is inside of sees it. */
export function directionIn(parent: Object3D, thing: Object3D, direction: Vector3): Vector3 {
  const turned = parent.getWorldQuaternion(new Quaternion()).invert().multiply(thing.getWorldQuaternion(new Quaternion()));
  return direction.clone().applyQuaternion(turned);
}
