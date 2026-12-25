import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { headingOf, poseFrom, turnedBy, type Turn } from '@veyra/core';
import { moveIn, packed, saidByPhone, type Move } from '@veyra/phone/words';
import { Hand, placeOf } from '../src/filming/hand.ts';
import { turnOf } from '../../playground/src/phone/motion.ts';

const turned = (yaw: number, pitch = 0, roll = 0) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw)
  .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll)).toArray() as Turn;
const at = (t: number, position: Move['position'], turn: Turn = turned(0)): Move => ({ t, position, turn });
const close = (a: readonly number[], b: readonly number[], digits = 5) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const START = placeOf({ position: [3, 1.6, 0], target: [-2, 1, 0], fov: 40 }); // Looks along -X.

describe('a phone as the camera', () => {
  it('P11-14 P11-16 walking ahead moves the camera ahead, wherever the phone began, as far as its author chose', () => {
    for (const yaw of [0, 1, -2.5, 3.1]) for (const step of [1, 5]) {
      const hand = new Hand(START), ahead = turnedBy(turned(yaw), [0, 0, -1]);
      hand.step = step;
      close(hand.move(at(0, [7, 1, 7], turned(yaw, -0.3))).position, START.position);
      const now = hand.move(at(1, [7 + ahead[0], 1.2, 7 + ahead[2]], turned(yaw, -0.3, 0.2)));
      close(now.position, [3 - step, 1.6 + 0.2 * step, 0]);
      expect(headingOf(now.turn)).toBeCloseTo(START.heading, 5);
      const pose = poseFrom(now.position, now.turn, 1, 40);
      expect(Math.asin(pose.target[1] - pose.position[1])).toBeCloseTo(-0.3, 5); // How far down it looks is what the phone does.
      expect(pose.roll).toBeCloseTo(0.2, 5);
    }
  });
  it('P11-16 another step or starting point causes no jump', () => {
    const hand = new Hand(START);
    hand.move(at(0, [0, 0, 0]));
    const before = hand.move(at(1, [0, 0, -1], turned(0.4)));
    hand.scale(10);
    const after = hand.move(at(1.01, [0, 0, -1], turned(0.4)));
    close(after.position, before.position);
    close(after.turn, before.turn);
    hand.begin({ position: [0, 5, 0], heading: 0 });
    close(hand.move(at(2, [4, 4, 4], turned(2))).position, [0, 5, 0]);
  });
  it('P11-13 a phone that comes back somewhere else goes on from where it was', () => {
    const hand = new Hand(START);
    let last = hand.move(at(0, [0, 0, 0]));
    for (let t = 1 / 60; t < 2; t += 1 / 60) last = hand.move(at(t, [0, 0, -t * 0.5], turned(t * 0.2, 0.1, 0.05)));
    hand.lost();
    let farthest = 0, sharpest = 0;
    for (let i = 0; i < 90; i++) { // Another place, another way round, and five minutes later by its clock.
      const now = hand.move(at(300 + i / 60, [9, 1, 9 - i / 120], turned(2.5, -0.5, 0)));
      expect(now.t).toBeGreaterThan(last.t);
      expect(now.t - last.t).toBeLessThan(0.05);
      farthest = Math.max(farthest, Math.hypot(...now.position.map((v, j) => v - last.position[j]!)));
      sharpest = Math.max(sharpest, new Quaternion(...now.turn).angleTo(new Quaternion(...last.turn)));
      last = now;
    }
    expect(farthest).toBeLessThan(0.02);
    expect(sharpest).toBeLessThan(0.04);
    expect(new Quaternion(...last.turn).angleTo(new Quaternion(...turned(headingOf(last.turn), -0.5)))).toBeLessThan(0.01);
  });
  it('P11-14 a phone that only knows its angles is read as it is held', () => {
    const sees = (q: Turn) => [...turnedBy(q, [0, 0, -1]), ...turnedBy(q, [0, 1, 0])];
    close(sees(turnOf(0, 90, 0, 0)), [0, 0, -1, 0, 1, 0]); // Upright, looking north.
    close(sees(turnOf(90, 90, 0, 0)), [-1, 0, 0, 0, 1, 0]); // Turned to the left, to the west.
    close(sees(turnOf(0, 0, 0, 0)), [0, -1, 0, 0, 0, -1]); // Flat on a table.
    close(sees(turnOf(0, 60, 0, 0)), [0, -0.5, -Math.sqrt(3) / 2, 0, Math.sqrt(3) / 2, -0.5]); // Looking a little down.
    close(sees(turnOf(90, 0, -90, 90)), [0, 0, -1, 0, 1, 0]); // On its left side, with the picture turned along.
  });
  it('P11-12 P11-14 a phone can say how it moves and that its button was pressed, and nothing else', () => {
    const move = at(1.5, [1, 2, 3], turned(1, 0.5, -0.2));
    const read = moveIn(packed(move))!;
    expect([read.t, read.position]).toEqual([1.5, [1, 2, 3]]);
    close(read.turn, move.turn);
    const numbers = (...v: number[]) => new Float64Array(v).buffer;
    for (const bad of ['x', null, numbers(1, 2), numbers(0, 0, 0, 0, 0, 0, 0, 0), numbers(NaN, 0, 0, 0, 0, 0, 0, 1), numbers(0, Infinity, 0, 0, 0, 0, 0, 1), numbers(0, 1e9, 0, 0, 0, 0, 0, 1)]) expect(moveIn(bad)).toBe(null);
    expect(saidByPhone('{"say":"press","scene":{}}')).toEqual({ say: 'press' });
    expect(saidByPhone('{"say":"way","way":"turns"}')).toEqual({ say: 'way', way: 'turns' });
    for (const bad of ['', '{', 'null', '[]', '{"say":"edit"}', '{"say":"scene"}', '{"say":"way","way":"flies"}', `{"say":"press","x":"${'x'.repeat(300)}"}`, new ArrayBuffer(8)]) expect(saidByPhone(bad)).toBe(null);
  });
});
