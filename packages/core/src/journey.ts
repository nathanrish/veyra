import type { Arrival, SceneEvent, Stop } from './format.ts';
import { EASE } from './playback.ts';

/** Where the picture is taken from, and the way from one place to the next. Knows nothing about drawing. */

type Vec3 = readonly [number, number, number];
export interface Pose { position: Vec3; target: Vec3; fov: number; /** How far the picture is tilted sideways, in radians. */ roll?: number }
/** What is shown, given how long it has been shown. One that moves by itself says for how long. */
export interface View { (played: number): Pose; lasts?: number }

/** A page counts as scrolled to the end just before it is, because browsers round its length. */
const NEARLY = 0.995;
const CUT: Arrival = { seconds: 0, ease: 'linear' };
const BACK_TO_PAGE: Arrival = { seconds: 0.6, ease: 'inOut' };

const mix = (a: number, b: number, x: number) => a + (b - a) * x;
const mixed = (a: Vec3, b: Vec3, x: number): Vec3 => [mix(a[0], b[0], x), mix(a[1], b[1], x), mix(a[2], b[2], x)];
const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A camera as seen from what it looks at: the compass direction, the height as an angle, and how far away. */
function orbit({ position, target }: Pose) {
  const [x, y, z] = [position[0] - target[0], position[1] - target[1], position[2] - target[2]];
  const far = Math.hypot(x, y, z);
  return { around: Math.atan2(x, z), above: far ? Math.asin(y / far) : 0, far };
}

/** How far to go around from one camera to another: the short way, or the way a move already under way has taken. */
export function turnBetween(a: Pose, b: Pose, before = 0): number {
  const turn = orbit(b).around - orbit(a).around;
  return turn + 2 * Math.PI * Math.round((before - turn) / (2 * Math.PI));
}

/**
 * A camera part of the way from one to another. It circles what both look at, and goes straight
 * when they look at things far apart. The horizon stays level, because it only ever turns
 * around and tilts, so even opposite cameras are joined without a flip.
 */
export function between(a: Pose, b: Pose, x: number, turn = turnBetween(a, b)): Pose {
  if (x <= 0) return a;
  if (x >= 1) return b;
  const from = orbit(a), to = orbit(b);
  const around = from.around + turn * x;
  const above = mix(from.above, to.above, x);
  const far = mix(from.far, to.far, x);
  const away: Vec3 = [Math.sin(around) * Math.cos(above) * far, Math.sin(above) * far, Math.cos(around) * Math.cos(above) * far];

  const targets = apart(a.target, b.target), places = apart(a.position, b.position);
  const straight = targets + places ? targets / (targets + places) : 0;
  const middle = mixed(a.target, b.target, x);
  const circling: Vec3 = [middle[0] + away[0], middle[1] + away[1], middle[2] + away[2]];
  const position = mixed(circling, mixed(a.position, b.position, x), straight);
  const lean = (b.roll ?? 0) - (a.roll ?? 0);
  const roll = (a.roll ?? 0) + (lean - 2 * Math.PI * Math.round(lean / (2 * Math.PI))) * x;
  return {
    position, fov: mix(a.fov, b.fov, x), ...(roll && { roll }),
    target: [position[0] - away[0], position[1] - away[1], position[2] - away[2]],
  };
}

/** A way between two cameras that remembers which way round it goes, so a moving target cannot turn it back. */
function path(): (a: Pose, b: Pose, x: number) => Pose {
  let turn: number | undefined;
  return (a, b, x) => between(a, b, x, turn = turnBetween(a, b, turn));
}

/** Decides what the picture shows now, and joins one view to the next. */
export class Director {
  readonly #calm: boolean;
  #home: View;
  #to: View;
  #from: Pose | null = null;
  #way = path();
  #arrive: Arrival = CUT;
  #time = 0;
  /** How long the move to the view takes. */
  #moving = 0;
  #back: number | null = null;
  #now: Pose | null = null;

  constructor(home: View, calm: boolean) {
    this.#home = this.#to = home;
    this.#calm = calm;
  }

  /** Whether the view changes by itself as time passes. */
  get active(): boolean { return this.#from !== null || this.#back !== null || (!this.#calm && this.#played < (this.#to.lasts ?? 0)); }

  /** For how long the view has been there. A move towards it does not count. */
  get #played(): number { return Math.max(this.#time - this.#moving, 0); }

  /** Shows something else for a while, or until something else is shown. */
  show(view: View, arrive: Arrival, back?: number): void {
    // A move that starts during another one sets off from where the picture is, not from where it was going.
    const cut = this.#calm || arrive.seconds === 0 || !this.#now;
    this.#from = cut ? null : this.#now;
    this.#to = view;
    this.#way = path();
    this.#arrive = arrive;
    this.#time = 0;
    this.#moving = cut ? 0 : arrive.seconds;
    this.#back = back === undefined ? null : this.#moving + back;
  }

  /** Changes what "back" and showHome mean, and goes there. */
  settle(home: View, arrive: Arrival): void { this.#home = home; this.show(home, arrive); }

  showHome(arrive: Arrival): void { this.show(this.#home, arrive); }

  /** Swaps the usual view for one in the same place, without disturbing a move that is under way. */
  carryOn(home: View): void {
    if (this.#to !== this.#home && this.#back === null) return this.settle(home, BACK_TO_PAGE);
    if (this.#to === this.#home) {
      this.#to = home;
      if (!this.#from) this.#time = this.#moving = 0;
    }
    this.#home = home;
  }

  advance(seconds: number): void {
    this.#time += seconds;
    if (this.#from && this.#time >= this.#arrive.seconds) this.#from = null;
    if (this.#back !== null && this.#time >= this.#back) this.showHome(this.#arrive);
  }

  pose(): Pose {
    const to = this.#to(this.#calm ? 0 : this.#played); // With reduced motion, a filmed shot is a still picture.
    this.#now = this.#from ? this.#way(this.#from, to, EASE[this.#arrive.ease](this.#time / this.#arrive.seconds)) : to;
    return this.#now;
  }
}

/** Something a visitor did: an event of the scene, or a tap anywhere in the picture. */
export type Happening = SceneEvent | { event: 'tap' };

export interface JourneyOptions {
  stops: readonly Stop[];
  director: Director;
  look: (camera: string, played: number) => Pose;
  /** How long a filmed camera moves by itself. */
  lasts?: (camera: string) => number;
  calm: boolean;
  /** What a counter shows now. */
  value: (counter: string) => number;
  /** Set when the journey leads somewhere, as the opening of a game does. Otherwise the last stop is where it stays. */
  onEnd?: () => void;
}

/** Goes from stop to stop. The first one is simply there: a scene has nothing before it to come from. */
export class Journey {
  readonly #options: JourneyOptions;
  #at: number;
  #clock = 0;
  #page = 0;
  #over = false;

  constructor(options: JourneyOptions, first = 0) {
    this.#options = options;
    this.#at = Math.min(first, options.stops.length - 1);
    this.#go(this.#at, CUT);
  }

  /** The stop being shown, counted from zero. */
  get at(): number { return this.#at; }

  /** What leads on from here, or null where the journey ends. */
  get next(): Stop['next'] | null {
    const { stops, onEnd } = this.#options;
    return this.#over || (this.#at === stops.length - 1 && !onEnd) ? null : stops[this.#at]!.next;
  }

  /** Whether time alone will lead on. */
  get active(): boolean { return this.next?.event === 'after'; }

  advance(seconds: number): void {
    this.#clock += seconds;
    // Several short stops can fall into one slow frame. Each is passed at most once.
    for (let i = 0; i < this.#options.stops.length; i++) {
      const { next } = this;
      if (next?.event === 'after') {
        const left = this.#clock - this.#arrival(this.#at).seconds - next.seconds;
        if (left < 0) return;
        this.#lead();
        this.#clock = left;
        this.#options.director.advance(left);
      } else if (next?.event === 'counter' && this.#counted(next)) this.#lead();
      else return;
    }
  }

  /** Leads on if this is what the stop was waiting for. */
  trigger(event: Happening): void {
    const { next } = this;
    if (!next || next.event !== event.event || next.event === 'scroll') return;
    if ('node' in next && next.node !== (event as typeof next).node) return;
    if ('key' in next && next.key !== (event as typeof next).key) return;
    this.#lead();
  }

  /** Goes on whatever the stop was waiting for. */
  skip(): void { if (this.next) this.#lead(); }

  /** Follows the page. Its length is shared out evenly between the stops that wait for scrolling. */
  scroll(progress: number): void {
    const { stops } = this.#options;
    this.#page = progress;
    while (this.next?.event === 'scroll' && this.#passed(this.#at) >= NEARLY) this.#lead(true);
    while (this.#at > 0 && !this.#over && stops[this.#at - 1]!.next.event === 'scroll' && this.#passed(this.#at - 1) < NEARLY) {
      this.#at--;
      this.#go(this.#at, CUT, true);
    }
  }

  /** How far down the page a stop belongs, for starting in the middle. */
  pageAt(stop: number): number {
    const { stops } = this.#options;
    const scrolled = (list: readonly Stop[]) => list.filter((s, i) => s.next.event === 'scroll' && this.#leads(i)).length;
    return scrolled(stops) ? scrolled(stops.slice(0, stop)) / scrolled(stops) : 0;
  }

  /** How far the page has gone through a stop's share of it, from 0 to 1. */
  #passed(stop: number): number {
    const { stops } = this.#options;
    const shares = stops.filter((s, i) => s.next.event === 'scroll' && this.#leads(i)).length;
    const before = stops.slice(0, stop).filter((s) => s.next.event === 'scroll').length;
    return Math.min(Math.max(this.#page * shares - before, 0), 1);
  }

  #leads(stop: number): boolean { return stop < this.#options.stops.length - 1 || !!this.#options.onEnd; }

  #counted({ counter, is, value }: Extract<Stop['next'], { event: 'counter' }>): boolean {
    const now = this.#options.value(counter);
    return is === 'atLeast' ? now >= value : now <= value;
  }

  #arrival(stop: number): Arrival { return stop === 0 || this.#options.calm ? CUT : this.#options.stops[stop]!.arrive; }

  #lead(scrolled = false): void {
    if (this.#at === this.#options.stops.length - 1) {
      this.#over = true;
      this.#options.onEnd!();
      return;
    }
    this.#at++;
    this.#go(this.#at, scrolled ? CUT : this.#arrival(this.#at), scrolled);
  }

  #go(stop: number, arrive: Arrival, scrolled = false): void {
    // A page moved the picture here already, so there is no move left to wait for.
    this.#clock = scrolled ? this.#arrival(stop).seconds : 0;
    const view = this.#view(stop);
    if (scrolled) this.#options.director.carryOn(view); else this.#options.director.settle(view, arrive);
  }

  /** What a stop shows. One that waits for scrolling is on its way to the next as far as the page has gone. */
  #view(stop: number): View {
    const { stops, look, calm, lasts } = this.#options;
    const here = stops[stop]!, there = stops[stop + 1];
    const plain: View = Object.assign((played: number) => look(here.camera, played), { lasts: lasts?.(here.camera) ?? 0 });
    if (here.next.event !== 'scroll' || !there) return plain;
    const way = path();
    return Object.assign((played: number) => {
      const x = this.#passed(stop);
      if (calm || there.arrive.seconds === 0) return x < 0.5 ? plain(played) : look(there.camera, 0);
      return way(plain(played), look(there.camera, 0), EASE[there.arrive.ease](x));
    }, { lasts: plain.lasts });
  }
}
