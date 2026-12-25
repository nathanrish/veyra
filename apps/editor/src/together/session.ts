import { Box3, Vector3 } from 'three';
import type { Scene } from '@veyra/core';
import { canHaveGone, changeBetween, figureIn, figureOf, GUEST_COLOURS, nameIn, type FromGuest, type People, type Size, type Someone, type Stand } from '@veyra/core/room';
import { Room, type RoomStage } from '@veyra/phone/room';
import { STILL_WORLD, type Player, type Tag } from '@veyra/player';
import { recall, remember } from '../prefs.ts';
import type { EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';

/**
 * Friends in the scene while its author builds. This browser runs the scene. It tells every guest what changed and how
 * things stand, and hears from them where they are and what they did.
 */

export interface TogetherState { stage: RoomStage; code: string | null; host: string; hidden: boolean; people: readonly Someone[] }

/** How often guests hear how things stand. */
const TELL_MS = 66;
/** With nothing new, this often is enough. */
const QUIET_MS = 1000;
/** After a change to the scene a guest may be moved out of the way, further than anyone walks. */
const PUSHED_MS = 2000, PUSHED = 40;

interface Here { name: string; at: Stand | null; /** The number of the last word on where they are. */ n: number; heard: number; sent: Set<string>; fresh: boolean }

export class Together {
  readonly #store: EditorStore;
  readonly #viewport: Viewport;
  readonly #room: Room;
  readonly #project: string;
  readonly #listeners = new Set<() => void>();
  #state: TogetherState = { stage: 'opening', code: null, host: recall('my-name') || 'Host', hidden: false, people: [] };
  #all = new Map<number, Here>();
  /** The scene as guests have it. */
  #told: Scene;
  #toldAt = 0;
  #changed = 0;
  #live: Player | null = null;
  #last = '';
  #lastAt = 0;
  #stop: (() => void)[] = [];

  constructor(store: EditorStore, viewport: Viewport) {
    this.#store = store;
    this.#viewport = viewport;
    this.#project = store.state.projectId;
    this.#told = store.state.scene;
    this.#room = new Room({
      stage: (stage, code) => { this.#set({ stage, ...(code ? { code } : {}) }); if (stage !== 'opening' && stage !== 'open') this.#end(); },
      arrived: (guest, again) => this.#arrived(guest, again),
      dropped: () => this.#people(),
      left: (guest, why) => this.#left(guest, why),
      said: (guest, words) => this.#said(guest, words),
    });
    const timer = setInterval(() => this.#tell(), TELL_MS);
    this.#stop.push(() => clearInterval(timer), store.subscribe(() => {
      // What was shared is this project and no other.
      if (store.state.projectId !== this.#project) { store.notify('The room is closed, because another project is open now.'); return this.close(); }
      // Without waiting for the next time, unless changes come one after another.
      if (store.state.scene !== this.#told && performance.now() - this.#toldAt > TELL_MS) this.#tell();
    }));
    this.#room.open();
    store.startPlay();
    store.setHands('change');
  }

  readonly subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  readonly getState = (): TogetherState => this.#state;
  #set(change: Partial<TogetherState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener();
  }
  get over(): boolean { return this.#state.stage !== 'opening' && this.#state.stage !== 'open'; }

  close(): void { if (!this.over) this.#room.close(); }
  #end(): void {
    for (const stop of this.#stop.splice(0)) stop();
    this.#all.clear();
    this.#set({ people: [] });
    this.#live?.tags([]);
    this.#live?.figures([]);
    this.#viewport.setGuests([]);
  }

  setHost(name: string): void { remember('my-name', name); this.#set({ host: name }); this.#people(); }
  hideNames(hidden: boolean): void { this.#set({ hidden }); this.#people(); }
  sendAway(guest: number): void { this.#room.sendAway(guest); }

  // Who is here

  #arrived(guest: number, again: boolean): void {
    const old = again ? this.#all.get(guest) : undefined;
    this.#all.set(guest, { name: old?.name ?? '', at: old?.at ?? null, n: -1, heard: performance.now(), sent: new Set(), fresh: true });
    if (!old) this.#viewport.setGuests([...this.#all.keys()]);
    this.#people();
  }
  #left(guest: number, why: 'left' | 'lost' | 'flood' | 'away'): void {
    const name = this.#nameOf(guest);
    this.#all.delete(guest);
    this.#viewport.setGuests([...this.#all.keys()]);
    this.#people();
    if (why === 'flood') this.#store.notify(`${name} was sent away, because their browser sent far too much.`);
  }
  #nameOf(guest: number): string { return (!this.#state.hidden && this.#all.get(guest)?.name) || `Guest ${guest}`; }
  get #host(): string { return nameIn(this.#state.host, 'Host'); }

  #people(): void {
    const all = [...this.#all.keys()].sort((a, b) => a - b).map((guest): Someone => ({ guest, name: this.#nameOf(guest), ...(this.#room.has(guest) ? {} : { away: true as const }) }));
    this.#set({ people: all });
    this.#room.say({ say: 'people', host: this.#host, all } satisfies { say: string } & People);
    this.#live?.tags(this.#tags());
  }
  #tags(): Tag[] { return this.#state.people.map(({ guest, name, away }) => ({ node: figureOf(guest), text: away ? `${name}, joining again` : name, colour: colourOf(guest) })); }

  // What they say

  #said(guest: number, words: FromGuest): void {
    const who = this.#all.get(guest);
    if (!who) return;
    const live = this.#viewport.live;
    switch (words.say) {
      case 'hello': who.name = nameIn(words.name, `Guest ${guest}`); return this.#people();
      case 'did': live?.guestDid(guest, { event: words.event }); return;
      case 'use': live?.guestDid(guest, { use: words.node }); return;
      case 'need': return this.#give(guest, who, words.file);
      case 'at': {
        if (words.n <= who.n) return; // Overtaken on its way.
        const now = performance.now(), { scene } = this.#store.state, at = { at: words.at, facing: words.facing };
        const start = figureIn(scene, guest).nodes[0]!.position, near = (p: Stand['at'], within: number) => Math.hypot(...p.map((v, i) => v - at.at[i]!)) < within;
        const fair = !who.at || canHaveGone(who.at.at, at.at, (now - who.heard) / 1000, scene.player?.speed ?? 4) || near(start, 1.5) || (now - this.#changed < PUSHED_MS && near(who.at.at, PUSHED));
        if (!fair) return this.#room.say({ say: 'back', ...who.at! }, guest);
        Object.assign(who, { n: words.n, heard: now, at });
      }
    }
  }
  /** Sends a model, once to everyone who asks. Nothing but the models of this scene can be asked for. */
  #give(guest: number, who: Here, file: string): void {
    const bytes = this.#store.state.scene.assets.some((a) => a.file === file) ? this.#store.files.get(file) : undefined;
    if (!bytes || who.sent.has(file)) return;
    who.sent.add(file);
    this.#room.send(guest, { file, size: bytes.byteLength }, new Uint8Array(bytes));
  }

  // What they hear

  #tell(): void {
    const { scene, selection } = this.#store.state, live = this.#viewport.live, now = performance.now();
    const anew = live !== this.#live;
    this.#toldAt = now;
    if (anew) { this.#live = live; live?.tags(this.#tags()); }
    if (!this.#all.size) { this.#told = scene; return; }
    if (scene !== this.#told) {
      const change = changeBetween(this.#told, scene);
      if (change) { this.#changed = now; for (const [guest, who] of this.#all) if (!who.fresh) this.#room.say({ say: 'change', change, sizes: this.#sizes(scene, this.#told) }, guest); }
      this.#told = scene;
    }
    const working = this.#store.state.running === 'play' ? null : selection;
    const stands: Record<number, number[]> = {};
    for (const [guest, { at }] of this.#all) if (at) stands[guest] = [...at.at, at.facing].map((v) => Math.round(v * 1000) / 1000);
    live?.figures([...this.#all].flatMap(([guest, { at }]) => (at ? [{ guest, ...at }] : [])));
    const rest = { at: stands, working, paused: !live || document.hidden };
    for (const [guest, who] of this.#all) {
      if (!who.fresh) continue;
      who.fresh = false;
      this.#room.say({ say: 'scene', scene, sizes: this.#sizes(scene, null), mine: who.at }, guest);
      this.#room.say({ say: 'world', all: true, world: live ? live.world(true) : STILL_WORLD, ...rest }, guest);
      this.#last = '';
    }
    const words = JSON.stringify({ world: live ? live.world(anew) : STILL_WORLD, ...rest });
    if (!anew && words === this.#last && now - this.#lastAt < QUIET_MS) return;
    this.#last = words;
    this.#lastAt = now;
    this.#room.say({ say: 'world', all: anew || !live, ...JSON.parse(words) });
  }

  /** How large the models are that came with this version, for guests who do not have them yet. */
  #sizes(scene: Scene, before: Scene | null): Record<string, Size> {
    return Object.fromEntries(scene.assets.filter((a) => !before?.assets.includes(a)).flatMap(({ id }) => {
      const root = this.#store.models.get(id)?.root;
      if (!root) return [];
      const box = new Box3().setFromObject(root);
      const three = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];
      return box.isEmpty() ? [] : [[id, { size: three(box.getSize(new Vector3())), middle: three(box.getCenter(new Vector3())) }]];
    }));
  }
}

export const colourOf = (guest: number): string => GUEST_COLOURS[(guest - 1) % GUEST_COLOURS.length]!;
