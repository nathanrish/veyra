import { describe, expect, it } from 'vitest';
import { frameIn, lengthOf, playedTo, secondsIn, secondsOf, within } from '../src/stage/frames.ts';

const RATES = [24_000 / 1001, 24, 25, 30, 60];

describe('frames', () => {
  it('P17-14 P17-16 names every frame of every rate the way the artist does', () => {
    for (const fps of RATES) {
      const shot = { fps, first: 1001, last: 3400, zero: 0 };
      for (let f = shot.first; f <= shot.last; f++) {
        // Asked for by its middle, the browser shows the frame that began last, and gives the time when it began.
        const began = Math.floor(secondsIn(shot, f) * fps) / fps;
        expect(frameIn(shot, began)).toBe(f);
        expect(frameIn(shot, Number(began.toFixed(6)))).toBe(f); // Browsers round to microseconds.
        expect(Math.round(secondsOf(shot, f) * fps)).toBe(f);
        expect(secondsOf({ ...shot, clock: 24 }, f)).toBe(f / 24);
      }
      expect(lengthOf(2400 / fps, fps)).toBe(2400);
    }
  });
  it('P17-14 stays inside the range, and starts over at the end', () => {
    const shot = { fps: 24, first: -5, last: 4, zero: 0 };
    expect([within(shot, -99), within(shot, 99), within(shot, 1.4)]).toEqual([-5, 4, 1]);
    expect([0, 1 / 24, 9 / 24, 10 / 24, 21 / 24].map((s) => playedTo(shot, -5, s))).toEqual([-5, -4, 4, -5, -4]);
    expect(playedTo(shot, 4, 1 / 24)).toBe(-5);
    expect(playedTo({ fps: 24, first: 7, last: 7, zero: 0 }, 7, 3)).toBe(7);
  });
});
