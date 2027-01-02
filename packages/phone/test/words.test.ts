import { describe, expect, it } from 'vitest';
import { moveIn, packed, saidByPhone } from '../src/words.ts';

const turn = [0, 0, 0, 1] as [number, number, number, number];

describe('phone messages', () => {
  it('reads what a phone may say, and nothing else', () => {
    expect(saidByPhone(JSON.stringify({ say: 'press' }))).toEqual({ say: 'press' });
    expect(saidByPhone(JSON.stringify({ say: 'bye' }))).toEqual({ say: 'bye' });
    expect(saidByPhone(JSON.stringify({ say: 'way', way: 'walks' }))).toEqual({ say: 'way', way: 'walks' });
    expect(saidByPhone(JSON.stringify({ say: 'way', way: 'turns' }))).toEqual({ say: 'way', way: 'turns' });
    expect(saidByPhone(JSON.stringify({ say: 'way', way: 'drags' }))).toEqual({ say: 'way', way: 'drags' });
    expect(saidByPhone(JSON.stringify({ say: 'here' }))).toEqual({ say: 'here' });
    expect(saidByPhone(JSON.stringify({ say: 'here', at: 12 }))).toEqual({ say: 'here', at: 12 });
    expect(saidByPhone(JSON.stringify({ say: 'here', at: 'now' }))).toEqual({ say: 'here' });
    for (const bad of ['', '{', '{"say":"jump"}', '{"say":"way","way":"flies"}', JSON.stringify({ say: 'press', extra: true }).padEnd(201, ' '), 7, { say: 'press' }]) {
      expect(saidByPhone(bad)).toBeNull();
    }
  });

  it('packs a movement and reads it back, and refuses anything else', () => {
    const move = { t: 1.5, position: [0.2, 1.4, -0.3] as [number, number, number], turn };
    expect(moveIn(packed(move))).toEqual(move);
    expect(moveIn(packed({ ...move, turn: [0, 0, 0, 1.005] }))!.turn[3]).toBeCloseTo(1);
    expect(moveIn(new ArrayBuffer(8))).toBeNull();
    expect(moveIn('not a buffer')).toBeNull();
    expect(moveIn(packed({ ...move, position: [2000, 0, 0] }))).toBeNull();
    expect(moveIn(packed({ ...move, turn: [0, 0, 0, 0] }))).toBeNull();
    const nan = packed(move);
    new Float64Array(nan)[0] = Number.NaN;
    expect(moveIn(nan)).toBeNull();
  });
});
