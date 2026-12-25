import { poseFrom, poseInTake, secondsOf, takeOf, PER_PICTURE, type Moment, type Pose, type Shot, type Take } from '@veyra/core';
import { Host, type FromPhone, type HostStage, type Move, type Way } from '@veyra/phone';
import type { EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Hand, placeOf } from './hand.ts';

/** Filming the scene with a phone: from showing a code to a shot in the journey. */

export interface FilmState {
  stage: HostStage;
  code: string | null;
  way: Way | null;
  /** Milliseconds until the phone has answered, there and back. */
  delay: number | null;
  /** The author is looking for a place to start, and the phone waits. */
  placing: boolean;
  filming: boolean;
  /** How long this recording is. */
  seconds: number;
  step: number;
  fov: number;
  steady: number;
  /** An animation that goes along while filming. */
  along: string;
  takes: readonly Take[];
  /** The take that is looked at. */
  at: number;
  from: number;
  to: number;
  playing: boolean;
}

export const LONGEST = 60;
const MOST_TAKES = 10;
/** Shorter ones come from a press by mistake. */
const SHORTEST = 0.5;
/** How far away the point is that a filmed camera is said to look at. */
const FAR = 5;

export class Filming {
  readonly #store: EditorStore;
  readonly #viewport: Viewport;
  readonly #host: Host;
  readonly #hand: Hand;
  #state: FilmState;
  readonly #listeners = new Set<() => void>();
  #moments: Moment[] = [];
  #starts: Pose[] = [];
  #now: Moment | null = null;
  #frame = 0;
  #last = 0;
  #played = 0;
  #closed = false;
  /** An animation is being shown along with the shot. */
  #along = false;
  readonly #page = new AbortController();

  constructor(store: EditorStore, viewport: Viewport) {
    this.#store = store;
    this.#viewport = viewport;
    const view = viewport.currentView();
    this.#hand = new Hand(placeOf(view));
    this.#state = {
      stage: 'opening', code: null, way: null, delay: null, placing: false, filming: false, seconds: 0, step: 1, fov: view.fov, steady: 0.3, along: '',
      takes: [], at: 0, from: 0, to: 0, playing: false,
    };
    this.#host = new Host(viewport.picture(), { stage: (stage, code) => this.#stage(stage, code), move: (m) => this.#move(m), said: (words) => this.#said(words) });
  }

  readonly subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  readonly getState = (): FilmState => this.#state;
  #set(change: Partial<FilmState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }

  open(): void {
    this.#host.start();
    this.#frame ||= requestAnimationFrame(this.#tick);
    // Nothing is drawn in a hidden page, so a phone would show a picture that stands still.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.#viewport.refresh(); }, { signal: this.#page.signal });
  }
  close(): void {
    this.#closed = true;
    this.#page.abort();
    cancelAnimationFrame(this.#frame);
    this.#host.close();
    this.#viewport.film(null);
    this.#viewport.act(null);
  }

  // The phone

  #stage(stage: HostStage, code?: string): void {
    if (this.#closed) return;
    if (stage === 'lost') this.#hand.lost();
    // Whoever waits five minutes for a phone that does not come back wants what was filmed so far.
    if (stage === 'late' && this.#state.filming) this.#cut();
    this.#set({ stage, code: code ?? null, ...(stage === 'joined' || stage === 'lost' ? {} : { way: null, placing: false }) });
    if (stage === 'joined') { this.#tell(); this.#viewport.refresh(); }
  }
  #tell(): void { this.#host.say({ say: 'now', filming: this.#state.filming, takes: this.#state.takes.length }); }

  #said(words: FromPhone): void {
    if (words.say === 'way') this.#set({ way: words.way });
    else if (words.say === 'press') { if (this.#state.filming) this.#cut(); else this.film(); } else if (words.say === 'bye') this.anew();
  }

  #move(move: Move): void {
    if (this.#state.placing) return;
    const last = this.#now;
    this.#now = this.#hand.move(move);
    const { filming } = this.#state;
    if (filming) {
      if (last && this.#now.t <= last.t) return; // Overtaken on its way.
      this.#moments.push(this.#now);
      const seconds = this.#now.t - this.#moments[0]!.t;
      if (seconds >= LONGEST) return this.#cut();
      if (Math.floor(seconds) !== this.#state.seconds) this.#set({ seconds: Math.floor(seconds) });
    }
    if (!this.#state.playing) this.#viewport.film(this.#seen(this.#now));
  }
  #seen({ position, turn }: Moment): Pose { return poseFrom(position, turn, FAR, this.#state.fov); }

  // What the author chooses

  /** Shows a new code. */
  anew(): void { if (this.#state.filming) this.#cut(); this.#host.start(); this.#viewport.film(null); }
  setStep(step: number): void { this.#hand.scale(step); this.#set({ step }); }
  setZoom(fov: number): void { this.#set({ fov }); if (this.#now && !this.#state.playing) this.#viewport.film(this.#seen(this.#now)); }
  setAlong(along: string): void { this.#set({ along }); }

  /** Lets the author turn the view to where the next shot begins, and then goes on from there. */
  place(placing: boolean): void {
    if (placing) this.#viewport.film(null); else { this.#hand.begin(placeOf(this.#viewport.currentView())); this.#now = null; }
    this.#set({ placing, playing: false });
  }

  // Recording

  film(): void {
    const { stage, takes, placing } = this.#state;
    if (stage !== 'joined' || placing) return;
    if (takes.length >= MOST_TAKES) return this.#store.notify(`Up to ${MOST_TAKES} takes fit here. Keep one, or throw one away, and film again.`);
    this.#moments = [];
    this.#played = 0;
    this.#set({ filming: true, seconds: 0, playing: false });
    this.#tell();
  }
  /** Ends the recording. */
  stop(): void { this.#cut(); }
  #cut(): void {
    const moments = this.#moments, { takes, steady } = this.#state;
    this.#moments = [];
    if (moments.length < 2 || moments.at(-1)!.t - moments[0]!.t < SHORTEST) this.#set({ filming: false });
    else {
      const take = takeOf(moments, steady);
      this.#starts = [...this.#starts, this.#seen(moments[0]!)];
      this.#set({ filming: false, takes: [...takes, take], at: takes.length, from: 0, to: secondsOf(take) });
    }
    this.#tell();
  }

  // Looking at it

  choose(at: number): void { this.#set({ at, from: 0, to: secondsOf(this.#state.takes[at]!) }); this.play(); }
  play(): void { this.#played = this.#state.from; this.#set({ playing: true }); }
  halt(): void { this.#set({ playing: false }); this.#free(); }
  /** Without a phone to follow, the author gets the view back. */
  #free(): void { if (this.#state.stage !== 'joined' || !this.#state.way) this.#viewport.film(null); else if (this.#now) this.#viewport.film(this.#seen(this.#now)); }
  setSteady(steady: number): void { this.#set({ steady, takes: this.#state.takes.map((t) => ({ ...t, steady })) }); }
  trim(from: number, to: number, look: number): void { this.#set({ from, to, playing: false }); this.#show(look); }
  drop(): void {
    const { takes, at } = this.#state, left = takes.filter((_, i) => i !== at);
    this.#starts = this.#starts.filter((_, i) => i !== at);
    const next = Math.max(0, at - 1);
    this.#set({ takes: left, at: next, from: 0, to: left[next] ? secondsOf(left[next]) : 0, playing: false });
    this.#free();
    this.#tell();
  }

  /** The chosen take as a camera of the scene. */
  #shot(): Omit<Shot, 'id'> {
    const { takes, at, from, to } = this.#state, take = takes[at]!, start = this.#starts[at]!;
    const first = Math.round(from * take.rate), last = Math.max(first + 1, Math.round(to * take.rate));
    const moves = take.moves.slice(first * PER_PICTURE, (last + 1) * PER_PICTURE), base = moves.slice(0, 3);
    const short = (v: number) => Number(v.toFixed(4)) || 0;
    const kept: Take = { ...take, moves: moves.map((v, i) => (i % PER_PICTURE < 3 ? short(v - base[i % PER_PICTURE]!) : v)) };
    const position = base.map((v, i) => short(v + start.position[i]!)) as Shot['position'];
    const { target } = poseInTake({ position, target: [position[0], position[1], position[2] - FAR], fov: start.fov }, { ...kept, steady: 0 }, 0);
    return { position, target: target.map(short) as Shot['target'], fov: start.fov, take: kept };
  }
  keep(): void {
    this.#store.keepShot(this.#shot());
    this.drop();
  }

  #show(t: number): void {
    const { takes, at } = this.#state, take = takes[at], start = this.#starts[at];
    if (take && start) this.#viewport.film(poseInTake(start, take, t));
  }

  readonly #tick = (now: number): void => {
    this.#frame = requestAnimationFrame(this.#tick);
    const seconds = Math.min((now - this.#last) / 1000, 0.1);
    this.#last = now;
    const { filming, playing, along, from, to } = this.#state;
    if (this.#host.delay !== null) { const delay = Math.round(this.#host.delay); if (Math.abs(delay - (this.#state.delay ?? -99)) > 4) this.#set({ delay }); }
    if (!filming && !playing) { if (this.#along) { this.#along = false; this.#viewport.act(null); } return; }
    this.#played += seconds;
    const timeline = this.#store.state.scene.timelines.find((t) => t.id === along);
    this.#along = !!timeline;
    if (timeline) this.#viewport.act({ tracks: timeline.tracks, time: timeline.loop ? this.#played % timeline.duration : Math.min(this.#played, timeline.duration) });
    if (playing) { if (this.#played > to) this.#played = from; this.#show(this.#played); }
  };
}
