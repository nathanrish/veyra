import { LoopRepeat, type AnimationAction, type AnimationClip, type KeyframeTrack } from 'three';
import type { KindOf } from './working.ts';
import type { ModelClips } from './view.ts';

/** Someone with a skeleton, who stands and walks with the clips that came with the model. */

const WALKS = [/^(?!.*(back|side|strafe|left|right|crouch|stop|start)).*walk/i, /walk/i, /jog|run/i];
const RUNS = [/^(?!.*(back|side|strafe|left|right|stop|start|jump)).*(jog|run|sprint)/i];
const STANDS = [/idle/i, /stand|breath|wait|rest/i];
/** From here on, in units a second, someone who can run does. */
const RUNNING = 3.2;
/** How quickly one way of moving becomes another. */
const CHANGE = 9;

const find = (clips: readonly AnimationClip[], words: readonly RegExp[]) => words.map((w) => clips.find((c) => w.test(c.name))).find(Boolean);
/** The clips that someone would stand and walk with, unless they were told others. */
export function clipsFor(clips: readonly AnimationClip[], kind: KindOf<'character'>): { stand?: AnimationClip; walk?: AnimationClip; run?: AnimationClip } {
  const named = (name: string | undefined) => (name === undefined ? undefined : clips.find((c) => c.name === name));
  const walk = named(kind.walk) ?? find(clips, WALKS);
  return { walk, stand: named(kind.stand) ?? find(clips, STANDS), run: kind.walk === undefined ? find(clips, RUNS) : undefined };
}

export class Actor {
  #entry: ModelClips;
  #stand: AnimationAction | null;
  #walk: AnimationAction | null = null;
  #run: AnimationAction | null = null;
  /** How many units a second the legs were drawn for, if the clip says. */
  #strides = new Map<AnimationAction, number>();

  constructor(entry: ModelClips, kind: KindOf<'character'>, size: number) {
    this.#entry = entry;
    const { stand, walk, run } = clipsFor(entry.clips, kind);
    const action = (clip: AnimationClip | undefined): AnimationAction | null => {
      if (!clip) return null;
      const { inPlace, stride } = standingStill(clip);
      const made = entry.mixer.clipAction(inPlace);
      made.setLoop(LoopRepeat, Infinity).setEffectiveWeight(0).play();
      if (stride * size > 0.2) this.#strides.set(made, stride * size);
      return made;
    };
    this.#walk = action(walk);
    this.#run = run && run !== walk ? action(run) : null;
    this.#stand = action(stand);
    // With nothing to stand with, it stops in the middle of a step, which looks better than arms held out.
    this.#stand?.setEffectiveWeight(1);
    if (!this.#stand) this.#walk?.setEffectiveWeight(1).setEffectiveTimeScale(0);
    if (this.#stand || this.#walk) entry.playing++;
  }

  /** What it does now, for tests. */
  get doing(): string | null {
    const all = [this.#stand, this.#walk, this.#run].filter((a) => a !== null);
    const [most] = all.sort((a, b) => b.getEffectiveWeight() - a.getEffectiveWeight());
    return most && (most.getEffectiveTimeScale() || most === this.#stand) ? most.getClip().name : null;
  }

  step(seconds: number, speed: number): void {
    const going = speed > 0.15, running = going && speed > RUNNING && this.#run !== null;
    const way = running ? this.#run : going ? this.#walk ?? this.#run : this.#stand;
    const share = 1 - Math.exp(-CHANGE * seconds);
    for (const action of [this.#stand, this.#walk, this.#run]) {
      if (!action) continue;
      if (way) action.setEffectiveWeight(action.getEffectiveWeight() + (Number(action === way) - action.getEffectiveWeight()) * share);
      if (action !== this.#stand) action.setEffectiveTimeScale(going ? Math.min(Math.max(speed / (this.#strides.get(action) ?? speed), 0.5), 2.5) : way ? action.getEffectiveTimeScale() : 0);
    }
  }

  leave(): void {
    if (this.#stand || this.#walk || this.#run) this.#entry.playing = Math.max(0, this.#entry.playing - 1);
    for (const action of [this.#stand, this.#walk, this.#run]) if (action) { action.stop(); this.#entry.mixer.uncacheAction(action.getClip()); }
  }
}

const changed = new WeakMap<AnimationClip, { inPlace: AnimationClip; stride: number }>();
/** A walk that leaves its place, made to stay there: moving is up to the player. "Stride" is how fast it went. */
function standingStill(clip: AnimationClip): { inPlace: AnimationClip; stride: number } {
  const known = changed.get(clip);
  if (known) return known;
  let stride = 0;
  const inPlace = clip.clone();
  for (const track of inPlace.tracks as KeyframeTrack[]) {
    if (!/\.position$/.test(track.name) || track.times.length < 2) continue;
    const { values, times } = track, end = values.length - 3, first = times[0]!, long = times.at(-1)! - first;
    const [dx, dy, dz] = [0, 1, 2].map((a) => values[end + a]! - values[a]!) as [number, number, number];
    const far = Math.hypot(dx, dy, dz);
    // Limbs come back to where they began. What does not is the whole body on its way.
    if (far < 0.3 || long <= 0) continue;
    const most = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
    const drift = [dx, dy, dz].map((d) => (Math.abs(d) > most * 0.2 ? d : 0));
    for (let i = 0; i < times.length; i++) for (let a = 0; a < 3; a++) values[i * 3 + a] = values[i * 3 + a]! - (drift[a]! * (times[i]! - first)) / long;
    stride = Math.max(stride, far / long);
  }
  const result = { inPlace, stride };
  changed.set(clip, result);
  return result;
}
