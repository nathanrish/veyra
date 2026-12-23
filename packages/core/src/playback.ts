import type { Key, Scene, Timeline, Track } from './format.ts';

export const EASE: Record<Key['ease'], (x: number) => number> = {
  linear: (x) => x,
  in: (x) => x * x * x,
  out: (x) => 1 - (1 - x) ** 3,
  inOut: (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2),
  hold: () => 0,
};

function mixColor(a: string, b: string, x: number): string {
  const channel = (at: number) => {
    const from = parseInt(a.slice(at, at + 2), 16);
    const to = parseInt(b.slice(at, at + 2), 16);
    return Math.round(from + (to - from) * x).toString(16).padStart(2, '0');
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** The track's value at a time. Before the first key and after the last, it holds that key's value. */
export function sampleTrack(track: Track, time: number): number | string {
  const { keys } = track;
  const first = keys[0]!;
  const last = keys.at(-1)!;
  if (time <= first.t) return first.v;
  if (time >= last.t) return last.v;
  let i = 1;
  while (keys[i]!.t <= time) i++;
  const from = keys[i - 1]!;
  const to = keys[i]!;
  const x = EASE[from.ease]((time - from.t) / (to.t - from.t));
  return typeof from.v === 'string'
    ? mixColor(from.v, to.v as string, x)
    : from.v + ((to.v as number) - from.v) * x;
}

export type ApplyValue = (track: Track, value: number | string) => void;

/**
 * Runs timelines without knowing anything about 3D. The editor and the player share it, so what
 * an author previews is what a visitor sees. When two timelines drive one property, the one
 * started last wins.
 */
export class Playback {
  #timelines: Map<string, Timeline>;
  #time = new Map<string, number>();
  /** Insertion order is start order. */
  #playing = new Set<string>();
  #apply: ApplyValue;

  constructor(scene: Scene, apply: ApplyValue) {
    this.#timelines = new Map(scene.timelines.map((t) => [t.id, t]));
    this.#apply = apply;
  }

  get active(): boolean { return this.#playing.size > 0; }
  isPlaying(id: string): boolean { return this.#playing.has(id); }
  timeOf(id: string): number { return this.#time.get(id) ?? 0; }

  /** Starts or resumes. A finished timeline starts over; one already playing carries on. */
  play(id: string): void {
    const timeline = this.#get(id);
    if (this.#playing.has(id)) return;
    if (this.timeOf(id) >= timeline.duration) this.#time.set(id, 0);
    this.#playing.add(id);
  }

  /** Carries on with another version of the same animations. */
  replace(scene: Scene): void {
    this.#timelines = new Map(scene.timelines.map((t) => [t.id, t]));
    for (const id of [...this.#playing]) if (!this.#timelines.has(id)) this.#playing.delete(id);
  }

  /** Forgets everything played so far. */
  reset(): void { this.#playing.clear(); this.#time.clear(); }

  pause(id: string): void { this.#playing.delete(this.#get(id).id); }

  seek(id: string, time: number): void {
    const timeline = this.#get(id);
    this.#time.set(id, Math.min(Math.max(time, 0), timeline.duration));
    this.#applyAll(timeline);
  }

  advance(seconds: number): void {
    for (const id of [...this.#playing]) {
      const timeline = this.#get(id);
      let time = this.timeOf(id) + seconds;
      if (time >= timeline.duration) {
        if (timeline.loop) time %= timeline.duration;
        else { time = timeline.duration; this.#playing.delete(id); }
      }
      this.#time.set(id, time);
      this.#applyAll(timeline);
    }
  }

  #applyAll(timeline: Timeline): void {
    const time = this.timeOf(timeline.id);
    for (const track of timeline.tracks) this.#apply(track, sampleTrack(track, time));
  }

  #get(id: string): Timeline {
    const timeline = this.#timelines.get(id);
    if (!timeline) throw new Error(`No timeline "${id}" in this scene`);
    return timeline;
  }
}
