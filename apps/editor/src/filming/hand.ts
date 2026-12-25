import { aroundUp, headingOf, turnedBy, twice, type Moment, type Pose, type Turn } from '@veyra/core';
import type { Move } from '@veyra/phone/words';

/** Turns what a phone does in a room into what a camera does in the scene. */

type Vec3 = [number, number, number];
export interface Place { position: Vec3; /** The compass direction of what is seen. */ heading: number }

/** How long the camera takes to find its way from where it was left to where the phone is now, in seconds. */
const SETTLE = 0.7;
/** The time between two pictures where a missing piece was cut out. */
const CUT = 1 / 30;

const near = (a: Turn, b: Turn, x: number): Turn => {
  const side = a.reduce((s, v, i) => s + v * b[i]!, 0) < 0 ? -1 : 1;
  const mix = a.map((v, i) => v * (1 - x) + b[i]! * side * x), size = Math.hypot(...mix) || 1;
  return mix.map((v) => v / size) as Turn;
};
const soft = (x: number) => x * x * (3 - 2 * x);

export function placeOf({ position, target }: Pose): Place {
  return { position: [...position], heading: Math.atan2(position[0] - target[0], position[2] - target[2]) };
}

/** Where the phone was when the camera was at a certain place. Everything after that is measured from there. */
export class Hand {
  #start: Place;
  #first: Move | null = null;
  #last: Moment | null = null;
  /** The camera as it was when the phone was lost, while it is still finding its way back. */
  #left: Moment | null = null;
  #back = 0;
  /** How much of the phone's time has been cut out. */
  #gap = 0;
  /** How far the camera goes for one metre of the phone. */
  step = 1;

  constructor(start: Place) { this.#start = start; }

  /** From now on, where the phone is means this place. */
  begin(start: Place): void { this.#start = start; this.#first = this.#left = this.#last = null; this.#gap = 0; }

  /** One metre means something else from here on, without a jump. */
  scale(step: number): void {
    if (this.#last) { this.#start = { position: this.#last.position, heading: headingOf(this.#last.turn) }; this.#first = null; }
    this.step = step;
  }

  /** The phone was gone, and may be somewhere else when it is back. The camera goes on from where it was. */
  lost(): void {
    if (!this.#last) return;
    this.#start = { position: this.#last.position, heading: headingOf(this.#last.turn) };
    this.#first = null;
    this.#left = this.#last;
  }

  move(move: Move): Moment {
    if (!this.#first) {
      this.#first = move;
      if (this.#left) { this.#gap = move.t - this.#left.t - CUT; this.#back = this.#left.t + CUT; }
    }
    const first = this.#first, around = aroundUp(this.#start.heading - headingOf(first.turn));
    const gone = turnedBy(around, move.position.map((v, i) => (v - first.position[i]!) * this.step) as Vec3);
    const t = move.t - this.#gap;
    let turn = twice(around, move.turn);
    if (this.#left) {
      const x = (t - this.#back) / SETTLE;
      if (x >= 1) this.#left = null; else turn = near(this.#left.turn, turn, soft(Math.max(x, 0)));
    }
    return this.#last = { t, position: this.#start.position.map((v, i) => v + gone[i]!) as Vec3, turn };
  }
}
