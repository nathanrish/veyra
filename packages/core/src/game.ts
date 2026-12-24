import type { Action, Scene } from './format.ts';

/** The rules of a game: counters, time and how it ends. Knows nothing about 3D or the page. */

export type Interaction = Scene['interactions'][number];

/** Counting that sets off more counting stops after this many changes, so no rule can freeze the page. */
const LONGEST_CHAIN = 100;

/** Whether the scene waits for Start and can end, instead of simply playing. */
export const isGame = (scene: Scene): boolean => scene.player !== undefined
  || scene.interactions.some((it) => it.do.some((a) => a.action === 'end'));

export const usesPhysics = (scene: Scene): boolean => scene.player !== undefined || scene.nodes.some((n) => n.body === 'falling' || n.kind?.is === 'car' || n.kind?.is === 'ball' || n.kind?.is === 'glass');

/** Whether anything in the scene works by itself, such as a door. */
export const hasKinds = (scene: Scene): boolean => scene.nodes.some((n) => n.kind);

export class GameRules {
  #scene: Scene;
  readonly #react: (interaction: Interaction) => void;
  #values = new Map<string, number>();
  #time = 0;
  #depth = 0;
  #changes = 0;
  ending: { result: 'win' | 'lose'; message: string } | null = null;

  constructor(scene: Scene, react: (interaction: Interaction) => void) {
    this.#scene = scene;
    this.#react = react;
    this.reset();
  }

  reset(): void {
    this.#values = new Map(this.#scene.counters.map((c) => [c.id, c.start]));
    this.#time = 0;
    this.ending = null;
  }

  /** Carries on with another version of the same rules. */
  replace(scene: Scene): void { this.#scene = scene; }

  value(counter: string): number { return this.#values.get(counter) ?? 0; }

  /** Seconds until the game ends by itself, if time is one of the rules. */
  get secondsLeft(): number | null {
    const ends = this.#scene.interactions.flatMap(({ when, do: steps }) =>
      (when.event === 'timer' && steps.some((a) => a.action === 'end') ? [when.seconds - this.#time] : []));
    return ends.length ? Math.max(0, Math.min(...ends)) : null;
  }

  /** Whether a timer has yet to go off, so time has to keep passing. */
  get waiting(): boolean {
    return !this.ending && this.#scene.interactions.some(({ when }) => when.event === 'timer' && when.seconds > this.#time);
  }

  advance(seconds: number): void {
    const before = this.#time;
    this.#time += seconds;
    for (const it of this.#scene.interactions) {
      if (this.ending) return;
      if (it.when.event === 'timer' && it.when.seconds > before && it.when.seconds <= this.#time) this.#react(it);
    }
  }

  /** Carries out the actions that are rules. Returns false for the ones that belong to someone else. */
  run(action: Action): boolean {
    if (action.action === 'end') {
      this.ending ??= { result: action.result, message: action.message };
      return true;
    }
    if (action.action !== 'count') return false;
    if (this.#depth === 0) this.#changes = 0;
    if (this.ending || this.#changes++ >= LONGEST_CHAIN) return true;
    const before = this.value(action.counter);
    const after = before + action.by;
    this.#values.set(action.counter, after);
    this.#depth++;
    for (const it of this.#scene.interactions) {
      const { when } = it;
      if (when.event !== 'counter' || when.counter !== action.counter) continue;
      const holds = (v: number) => (when.is === 'atLeast' ? v >= when.value : v <= when.value);
      if (!holds(before) && holds(after)) this.#react(it);
      if (this.ending) break;
    }
    this.#depth--;
    return true;
  }
}
