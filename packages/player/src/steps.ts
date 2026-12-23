/** Cuts uneven time between frames into even steps. */
export class Steps {
  #left = 0;
  constructor(readonly length: number) {}

  reset(): void { this.#left = 0; }

  /** Runs the steps that are due until one returns false. Answers how far the next one has come, from 0 to 1. */
  run(seconds: number, step: () => boolean): number {
    this.#left += seconds;
    // A little early is better than a missed step when rounding puts the time a hair short.
    while (this.#left >= this.length - 1e-6) {
      this.#left -= this.length;
      if (!step()) { this.#left = 0; break; }
    }
    return Math.min(Math.max(this.#left / this.length, 0), 1);
  }
}
