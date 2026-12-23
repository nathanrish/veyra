/** The playhead. Kept apart from the rest of the state because it changes on every frame. */
export class Clock {
  #time = 0;
  #playing = false;
  #frame = 0;
  #listeners = new Set<() => void>();

  get time(): number { return this.#time; }
  get playing(): boolean { return this.#playing; }
  /** One value that changes whenever the clock does, for React. */
  snapshot = (): string => `${this.#time}|${this.#playing}`;
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  seek(time: number): void { this.#set(time, this.#playing); }

  pause(): void {
    cancelAnimationFrame(this.#frame);
    if (this.#playing) this.#set(this.#time, false);
  }

  play(settings: () => { duration: number; loop: boolean } | null): void {
    const start = settings();
    if (!start || this.#playing) return;
    this.#set(this.#time >= start.duration ? 0 : this.#time, true);
    let last = performance.now();
    const tick = (now: number) => {
      const current = settings();
      if (!current) return this.pause();
      const time = this.#time + Math.max(0, now - last) / 1000;
      last = now;
      if (time >= current.duration && !current.loop) return this.#set(current.duration, false);
      this.#set(time % current.duration, true);
      this.#frame = requestAnimationFrame(tick);
    };
    this.#frame = requestAnimationFrame(tick);
  }

  #set(time: number, playing: boolean): void {
    if (time === this.#time && playing === this.#playing) return;
    this.#time = time;
    this.#playing = playing;
    for (const listener of this.#listeners) listener();
  }
}
