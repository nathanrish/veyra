import type { KindName } from '@veyra/core';
import { recall, remember } from '../prefs.ts';
import { ask, type Guess, type Model } from './index.ts';
import type { Vec3 } from './outline.ts';

/** An imported model, with the file as it was before anything was split. */
export class Imported {
  guesses: readonly Guess[] = [];
  /** What it was made into, in terms of that file. */
  now: Guess | null = null;
  #hash = '';
  #looked: Promise<this> | null = null;

  /** The asset that holds the file as it was. */
  constructor(readonly asset: string, readonly model: Model) {}

  look(): Promise<this> {
    return this.#looked ??= ask('look', this.model).then(({ guesses, hash }) => { this.guesses = guesses; this.#hash = hash; return this; });
  }
  choose(is: KindName): Promise<Guess | string> { return ask('choose', this.model, is); }
  press(guess: Guess, at: Vec3): Promise<Guess | string> { return ask('press', this.model, guess, at); }
  /** The same guess for a file in which every part is a thing of its own. The file is null when they all were already. */
  async apart(guess: Guess): Promise<{ guess: Guess; bytes: ArrayBuffer | null } | string> {
    return guess.parts.some((p) => p.pieces) ? ask('split', this.model, guess) : { guess, bytes: null };
  }

  /** What somebody said that this file is, on this device: null for just a model, and undefined when nobody did. */
  get told(): Guess | null | undefined {
    try {
      const said = JSON.parse(recall(`model-${this.#hash}`) ?? '') as Guess | null;
      return said && !Array.isArray(said.parts) ? undefined : said;
    } catch { return undefined; }
  }
  tell(guess: Guess | null): void {
    this.now = guess;
    if (this.#hash) remember(`model-${this.#hash}`, JSON.stringify(guess));
  }
}
