import { Quaternion, Vector3 } from 'three';
import type { EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { turned, way, type Lengths, type Pose } from './body.ts';
import { lengthsOf, levelFrom, Network, poseFrom, type Seen } from './lift.ts';
import type { Actor } from './perform.ts';
import { findSkeleton, type Found, type Role } from './skeleton.ts';
import { actorOf, asRecorded, finished, patched, play, poseAt, show, type Edits, type Take } from './take.ts';
import weights from './depth.bin?url';
import type { Asked, Told } from './worker.ts';

/** Someone acting for a character: from asking for the webcam to an animation that can be kept. */

export type Stage =
  /** The model has joints, and some must be pointed out. */
  | 'joints'
  /** Nothing in it could act. */
  | 'nobody'
  | 'opening' | 'refused'
  /** The webcam is on, and nothing is being recorded. */
  | 'ready'
  /** They have pressed Record and walk to where they can be seen. */
  | 'placing' | 'counting' | 'recording' | 'working' | 'review';

export interface ActState {
  stage: Stage;
  found: Found;
  /** Why it does not work, in words for the author. */
  why: string;
  /** What to change before the picture is good enough, or an empty text. */
  advice: string;
  /** Counts down before a recording, up while recording, and in parts of a hundred while working. */
  count: number;
  /** How many pictures a second are followed. */
  rate: number;
  seconds: number;
  take: Take | null;
  edits: Edits | null;
  /** The part of the take that is being acted again. */
  again: Again | null;
  playing: boolean;
}
export interface Again { from: number; to: number; arms: boolean }

export const COUNTDOWN = 3, LONGEST = 60;
/** Slower than this, pictures are kept while recording and looked at afterwards. */
const LIVE = 12;
const WIDE = 640;

/** What a picture lacks for a recording. */
export function adviceOn(seen: Seen | null, light: number): string {
  if (light < 38) return 'It is too dark. Turn on a light in front of you.';
  if (!seen) return 'Step into the picture.';
  const at = (i: number) => ({ x: seen.image[i * 3]!, y: seen.image[i * 3 + 1]!, sure: seen.image[i * 3 + 2]! });
  const feet = [27, 28, 31, 32].map(at), rest = [0, 11, 12, 15, 16, 23, 24].map(at);
  const cut = (p: { x: number; y: number }) => p.x < 0.005 || p.x > 0.995 || p.y < 0.005 || p.y > 0.995;
  if (feet.some((p) => p.y > 0.995) || feet.slice(0, 2).every((p) => p.sure < 0.35)) return 'Step back until your feet are in the picture.';
  if (rest.some((p) => p.y < 0.005)) return 'Tilt the webcam up, or step back, until your head is in the picture.';
  if ([...feet, ...rest].some(cut)) return 'Move to the middle, so that all of you is in the picture.';
  const tall = Math.max(...feet.map((p) => p.y)) - at(0).y;
  if (tall < 0.3) return 'Come a little closer.';
  return '';
}

/** Whether both legs are straight and under the body, so that they show which way is up. */
const stands = (pose: Pose) => (['L', 'R'] as const).every((s) => {
  const upper = way(pose, `upperLeg.${s}`), lower = way(pose, `lowerLeg.${s}`);
  return upper.angleTo(lower) < 0.3 && upper.angleTo(way(pose, 'chest.up').negate()) < 0.35;
});

const whyNot = (e: unknown) => {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError') return 'The browser may not use the webcam. Press the camera sign beside the address, allow it for this page, and try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || !navigator.mediaDevices) return 'No webcam was found. Connect one and try again.';
  if (name === 'NotReadableError') return 'Another program is using the webcam. Close it and try again.';
  return `The webcam could not start. ${e instanceof Error ? e.message : ''}`.trim();
};

/** Turns what was seen into poses, all for the same body, standing upright. */
export function posesFrom(network: Network, seen: readonly Seen[], lengths: Lengths, level: Quaternion, aspect: number): Pose[] {
  const from = seen[0]!.t;
  return seen.map((s) => ({ ...turned(poseFrom(network, seen, s.t, lengths, aspect), level), t: s.t - from }));
}

export class Acting {
  readonly #store: EditorStore;
  readonly #viewport: Viewport;
  readonly #node: string;
  #state: ActState;
  readonly #listeners = new Set<() => void>();

  #worker: Worker | null = null;
  #network: Network | null = null;
  #stream: MediaStream | null = null;
  readonly video = document.createElement('video');
  readonly #small = Object.assign(document.createElement('canvas'), { width: 32, height: 24 });
  readonly #page = new AbortController();

  #told: Partial<Record<Role, string>> = {};
  #busy = false;
  #light = 128;
  /** When the light was last looked at. */
  #lit = 0;
  /** What was seen lately, and what was seen in this recording. */
  #recent: Seen[] = [];
  #recorded: Seen[] = [];
  /** For a slow computer: the pictures of a recording, small enough to keep. */
  #kept: { t: number; picture: Blob }[] | null = null;
  #standing: Pose[] = [];
  #level = new Quaternion();
  #stands: Actor | null = null;
  #times: number[] = [];
  #began = 0;
  #goodSince = 0;
  #timer = 0;
  /** The points found in the last picture, to be drawn over it. */
  seen: Seen | null = null;

  constructor(store: EditorStore, viewport: Viewport, node: string) {
    this.#store = store;
    this.#viewport = viewport;
    this.#node = node;
    const found = findSkeleton(viewport.atRest(node));
    this.#state = {
      stage: found.skeleton ? 'opening' : found.jointed ? 'joints' : 'nobody', found, why: '', advice: '', count: 0, rate: 0, seconds: 10,
      take: null, edits: null, again: null, playing: true,
    };
    this.video.muted = true;
    this.video.playsInline = true;
    // They will watch from the other end of the room.
    viewport.focus(node);
  }

  readonly subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  readonly getState = (): ActState => this.#state;
  #set(change: Partial<ActState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
  get #done(): boolean { return this.#page.signal.aborted; }

  /** Lets go of the webcam and of the character. */
  close(): void {
    this.#page.abort();
    cancelAnimationFrame(this.#timer);
    this.#off();
    this.#worker?.terminate();
    this.#other?.terminate();
    this.#kept = null;
    this.#viewport.act(null);
  }
  #off(): void {
    for (const track of this.#stream?.getTracks() ?? []) track.stop();
    this.#stream = null;
    this.video.srcObject = null;
  }

  /** The author has pressed a joint and said what it is. */
  point(role: Role, name: string): void {
    this.#told = { ...this.#told, [role]: name };
    const found = findSkeleton(this.#viewport.atRest(this.#node), this.#told);
    this.#set({ found, ...(found.skeleton ? { stage: 'opening' } : {}) });
    if (found.skeleton) void this.open();
  }

  // Seeing

  async open(): Promise<void> {
    this.#set({ stage: 'opening', why: '' });
    try {
      if (!navigator.mediaDevices) throw new DOMException('', 'NotFoundError');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: WIDE }, height: { ideal: 480 }, frameRate: { ideal: 30 } } });
      if (this.#done) { for (const t of stream.getTracks()) t.stop(); return; }
      this.#stream = stream;
      stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (this.#stream === stream) { this.#off(); this.#set({ stage: 'refused', why: 'The webcam was disconnected.' }); } });
      this.video.srcObject = stream;
      await this.video.play();
    } catch (e) {
      if (!this.#done) { this.#off(); this.#set({ stage: 'refused', why: whyNot(e) }); }
      return;
    }
    try { await this.#prepare(); } catch (e) {
      if (!this.#done) { this.#off(); this.#set({ stage: 'refused', why: `Veyra could not load what it needs to follow you. ${e instanceof Error ? e.message : ''}`.trim() }); }
      return;
    }
    if (this.#done) return;
    this.#set({ stage: this.#state.take ? 'review' : 'ready', advice: 'Looking for you…' });
    this.#timer = requestAnimationFrame(this.#tick);
  }

  async #prepare(): Promise<void> {
    this.#network ??= new Network(await (await get(weights)).arrayBuffer());
    if (this.#worker) return;
    try { this.#worker = await this.#hire(hasChip()); } catch { this.#worker = await this.#hire(false); }
    if (this.#done) this.#worker.terminate();
  }
  /** Starts a worker and waits until it can look at pictures, with the graphics chip or without. */
  async #hire(chip: boolean): Promise<Worker> {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    try {
      await new Promise<void>((done, failed) => {
        worker.onmessage = ({ data }: MessageEvent<Told>) => { if ('ready' in data) done(); else failed(new Error('failed' in data ? data.failed : '')); };
        worker.onerror = (e) => failed(new Error(e.message));
        worker.postMessage({ model: new URL('acting/pose.task', document.baseURI).href, chip } satisfies Asked);
      });
    } catch (e) { worker.terminate(); throw e; }
    worker.onmessage = ({ data }: MessageEvent<Told>) => {
      if ('slow' in data) { if (chip) this.#hire(false).then((other) => { if (this.#done) other.terminate(); else this.#other = other; }, () => {}); return; }
      if (worker !== this.#worker) return;
      this.#busy = false;
      if ('failed' in data) this.#fail(data.failed); else if ('seen' in data) this.#saw(data.t, data.seen);
    };
    worker.onerror = (e) => { if (worker === this.#worker) this.#fail(e.message); };
    return worker;
  }
  /** One that turned out to be needed, waiting for the other to finish its picture. */
  #other: Worker | null = null;
  #fail(why: string): void {
    if (this.#done) return;
    this.#waiting?.(null);
    this.#worker?.terminate();
    this.#worker = null;
    this.#busy = false;
    this.#off();
    this.#set({ stage: 'refused', why: `Following you stopped working. ${why}`.trim() });
  }

  readonly #tick = (): void => {
    if (this.#done || !this.#stream) return;
    this.#timer = requestAnimationFrame(this.#tick);
    const now = performance.now() / 1000;
    this.#clock(now);
    if (this.#other && !this.#busy && !this.#waiting) {
      this.#worker?.terminate();
      this.#worker = this.#other;
      this.#other = null;
      this.#times = [];
    }
    const { stage } = this.#state;
    if (stage === 'working' || stage === 'review' || this.video.readyState < 2 || !this.#stream) return;
    if (stage === 'recording' && this.#kept) return this.#keep(now);
    if (this.#busy || !this.#worker) return;
    this.#busy = true;
    createImageBitmap(this.video).then((picture) => {
      if (this.#done || !this.#worker) return picture.close();
      this.#worker.postMessage({ picture, t: now } satisfies Asked, [picture]);
    }, () => { this.#busy = false; });
  };

  #saw(t: number, seen: Seen | null): void {
    if (this.#waiting) return this.#waiting(seen);
    if (this.#done || !this.#stream) return;
    this.seen = seen;
    this.#times = [...this.#times.filter((x) => t - x < 2), t];
    const rate = this.#times.length > 3 ? (this.#times.length - 1) / Math.max(0.05, t - this.#times[0]!) : 0;
    if (Math.abs(t - this.#lit) > 0.25) { this.#light = this.#lightOf(); this.#lit = t; }
    const advice = adviceOn(seen, this.#light), { stage } = this.#state;
    if (advice) this.#goodSince = 0; else this.#goodSince ||= t;
    if (seen) {
      this.#recent = [...this.#recent.filter((s) => t - s.t < 3), seen];
      if (stage === 'recording') this.#recorded.push(seen);
      this.#follow(advice === '');
    }
    this.#set({ rate: Math.round(rate), advice });
  }
  /** How light the picture is, from 0 to 255. */
  #lightOf(): number {
    const { width, height } = this.#small, to = this.#small.getContext('2d', { willReadFrequently: true })!;
    to.drawImage(this.video, 0, 0, width, height);
    const { data } = to.getImageData(0, 0, width, height);
    let all = 0;
    for (let i = 0; i < data.length; i += 4) all += data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11;
    return all / (width * height);
  }
  get #aspect(): number { return this.video.videoWidth / Math.max(1, this.video.videoHeight) || 4 / 3; }

  /** The character does what was seen just now. */
  #follow(whole: boolean): void {
    const { skeleton } = this.#state.found;
    if (!skeleton || !this.#network) return;
    const lengths = lengthsOf(this.#recent), now = poseFrom(this.#network, this.#recent.slice(-24), this.#recent.at(-1)!.t, lengths, this.#aspect);
    // While they get ready, they stand straight now and then. That shows how the webcam is tilted, and where the floor is.
    if (whole && stands(now) && (this.#state.stage !== 'recording' || this.#standing.length < 5)) {
      this.#standing = [...this.#standing.slice(-39), now];
      this.#level = levelFrom(this.#standing);
      if (this.#level.angleTo(new Quaternion()) > 0.6) this.#level.identity();
      this.#stands = actorOf(this.#standing.map((p) => turned(p, this.#level)), legsOf(lengths));
    }
    const pose = turned(now, this.#level), actor = this.#stands ?? actorOf([pose], legsOf(lengths));
    const [performance] = play(skeleton, [pose], actor);
    this.#viewport.act({ pose: () => show(skeleton, performance!) });
  }

  // Recording

  setSeconds(seconds: number): void { this.#set({ seconds }); }

  record(again: Again | null = null): void {
    if (!this.#stream) return;
    this.#goodSince = 0;
    this.#recent = [];
    this.#times = [];
    // The webcam's browser permission for sound comes with this press.
    this.#sound ??= typeof AudioContext === 'undefined' ? null : new AudioContext();
    this.#set({ stage: 'placing', again, playing: false, count: 0 });
  }
  /** Goes back to where they can choose, or ends a recording early. */
  stop(): void {
    const { stage, take } = this.#state;
    if (stage === 'recording') return void this.#finish();
    if (stage === 'placing' || stage === 'counting') this.#calm(take);
  }
  #calm(take: Take | null): void {
    this.#set({ stage: take ? 'review' : 'ready', again: null, playing: true });
    if (take) this.#preview();
  }

  #sound: AudioContext | null = null;
  /** They stand too far away to read, so it is heard as well. */
  #beep(high: boolean): void {
    const at = this.#sound;
    if (!at) return;
    const tone = at.createOscillator(), loud = at.createGain();
    tone.frequency.value = high ? 880 : 440;
    loud.gain.setValueAtTime(0.12, at.currentTime);
    loud.gain.exponentialRampToValueAtTime(0.001, at.currentTime + 0.25);
    tone.connect(loud).connect(at.destination);
    tone.start();
    tone.stop(at.currentTime + 0.25);
  }

  #clock(now: number): void {
    const { stage, count, seconds, again, rate } = this.#state;
    if (stage === 'placing' && this.#goodSince && now - this.#goodSince > 0.8) {
      this.#began = now;
      this.#beep(false);
      this.#set({ stage: 'counting', count: COUNTDOWN });
    } else if (stage === 'counting') {
      const left = Math.ceil(COUNTDOWN - (now - this.#began));
      if (left <= 0) {
        this.#beep(true);
        this.#began = now;
        this.#recorded = [];
        this.#kept = rate < LIVE ? [] : null;
        this.#set({ stage: 'recording', count: 0 });
      } else if (left !== count) { this.#beep(false); this.#set({ count: left }); }
    } else if (stage === 'recording') {
      const most = again ? again.to - again.from : seconds, gone = now - this.#began;
      if (gone >= most) { this.#beep(true); void this.#finish(); } else if (Math.floor(gone * 10) !== Math.floor(count * 10)) this.#set({ count: gone });
    } else if (stage === 'review' && this.#state.playing) this.#preview();
  }

  #keeping = false;
  #keep(now: number): void {
    const kept = this.#kept!;
    if (this.#keeping || now - (kept.at(-1)?.t ?? 0) < 1 / 16) return;
    this.#keeping = true;
    const { videoWidth: width, videoHeight: height } = this.video, picture = document.createElement('canvas');
    picture.width = Math.min(WIDE, width);
    picture.height = Math.round((picture.width * height) / width);
    picture.getContext('2d')!.drawImage(this.video, 0, 0, picture.width, picture.height);
    picture.toBlob((blob) => { if (blob) kept.push({ t: now, picture: blob }); this.#keeping = false; }, 'image/jpeg', 0.85);
  }

  #waiting: ((seen: Seen | null) => void) | null = null;
  async #finish(): Promise<void> {
    const again = this.#state.again, kept = this.#kept;
    this.#set({ stage: 'working', count: 0 });
    if (kept) {
      // A picture may still be on its way there and back.
      while (this.#busy && !this.#done) await new Promise((done) => setTimeout(done, 20));
      for (const [i, { t, picture }] of kept.entries()) {
        const image = await createImageBitmap(picture);
        if (this.#done || !this.#worker) return image.close();
        const seen = await new Promise<Seen | null>((done) => { this.#waiting = done; this.#worker!.postMessage({ picture: image, t } satisfies Asked, [image]); });
        this.#waiting = null;
        if (this.#state.stage !== 'working') return;
        if (seen) this.#recorded.push(seen);
        if (i % 5 === 0) this.#set({ count: (i / kept.length) * 100 });
      }
      this.#kept = null;
    }
    // A moment for the page to say that it is working.
    await new Promise((done) => setTimeout(done, 30));
    if (this.#done) return;
    const seen = this.#recorded, before = this.#state.take, whole = seen.length > 5 && seen.at(-1)!.t - seen[0]!.t > 0.5;
    this.#recorded = [];
    if (!whole) {
      this.#store.notify('You were not seen for long enough. Make sure that all of you stays in the picture, and try again.');
      return this.#calm(before);
    }
    const lengths = lengthsOf(seen), poses = posesFrom(this.#network!, seen, lengths, this.#level, this.#aspect);
    const take = again && before ? patched(before, poses, again.from, again.arms) : { poses, actor: actorOf(poses, legsOf(lengths)) };
    const edits = again && this.#state.edits ? { ...this.#state.edits, to: Math.min(this.#state.edits.to, take.poses.at(-1)!.t) } : asRecorded(take);
    this.#set({ stage: 'review', take, edits, again: null, playing: true });
    this.#work();
  }

  // Changing

  #tracks: { tracks: ReturnType<typeof finished>['tracks']; duration: number } | null = null;
  #from = 0;
  #later = 0;
  edit(change: Partial<Edits>): void {
    const { edits } = this.#state;
    if (!edits) return;
    this.#set({ edits: { ...edits, ...change }, playing: true });
    clearTimeout(this.#later);
    this.#later = window.setTimeout(() => this.#work(), 120);
  }
  #work(): void {
    const { take, edits, found } = this.#state;
    if (this.#done || !take || !edits || !found.skeleton) return;
    clearTimeout(this.#later);
    // Worked out from how the model stands, not from where the last look left it.
    this.#viewport.atRest(this.#node);
    this.#tracks = finished(found.skeleton, this.#node, take, edits);
    this.#from = performance.now() / 1000;
    this.#preview();
  }
  #preview(): void {
    if (!this.#tracks) return;
    const { tracks, duration } = this.#tracks, gone = performance.now() / 1000 - this.#from;
    // A moment's rest shows where it ends, unless it goes on for ever.
    this.#viewport.act({ tracks, time: this.#state.edits?.loop ? gone % duration : Math.min(gone % (duration + 0.6), duration) });
  }
  /** Shows one moment of the recording while its ends are chosen. */
  look(t: number): void {
    const { take, found } = this.#state;
    if (!take || !found.skeleton) return;
    const [performance] = play(found.skeleton, [poseAt(take.poses, t)], take.actor), { skeleton } = found;
    this.#set({ playing: false });
    this.#viewport.act({ pose: () => show(skeleton, performance!) });
  }
  playOn(): void { this.#from = performance.now() / 1000; this.#set({ playing: true }); }

  keep(): void {
    this.#work();
    const kept = this.#tracks, { edits } = this.#state;
    if (!kept) return;
    this.#viewport.act(null);
    this.#store.keepTake(this.#node, kept.tracks, kept.duration, edits!.loop);
  }
}

const legsOf = (lengths: Lengths) => ({ upper: (lengths['upperLeg.L'] + lengths['upperLeg.R']) / 2, lower: (lengths['lowerLeg.L'] + lengths['lowerLeg.R']) / 2 });

/** Whether there is a graphics chip, and not a program that stands in for one. */
function hasChip(): boolean {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2'), says = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl ? String(gl.getParameter(says ? says.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'none';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return !/none|swiftshader|llvmpipe|software|basic render/i.test(name);
}

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}
