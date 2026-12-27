import { Box3 } from 'three';
import { parseScene, type Scene } from '@veyra/core';
import { asGuest, changed, figureOf, GUEST_COLOURS, kept, standingIn, type Change, type People, type Size, type Stand } from '@veyra/core/room';
import type { Visit } from '@veyra/phone/room';
import { mount, worldIn, type Player, type Tag, type World } from '@veyra/player';
import { readModel, type Model } from '@veyra/player/models';
import { SceneView } from '@veyra/player/view';

/** The scene of someone else, as a guest sees it and walks in it. */

/** How often the author's browser hears where this guest is. */
const TELL_MS = 50;
const LARGEST_FILE = 200_000_000;

export interface Shown { ending: World['ending']; paused: boolean; /** Models that are still on their way. */ waiting: number }

export class Visited {
  readonly #room: Visit;
  readonly #box: HTMLElement;
  readonly #onShown: (shown: Shown) => void;
  #me = 0;
  /** As the author has it. Everything shown is made from this. */
  #scene: Scene | null = null;
  #people: People = { host: 'Host', all: [] };
  #sizes: Record<string, Size> = {};
  #models = new Map<string, Model>();
  /** Files that were asked for. */
  #asked = new Set<string>();
  #file: { name: string; size: number; got: number; pieces: ArrayBuffer[] } | null = null;
  #drawn: Scene | null = null;
  #view: SceneView | null = null;
  #player: Player | null = null;
  #starting: Promise<void> | null = null;
  #world: World | null = null;
  #others: { guest: number; at: Stand }[] = [];
  #working: string | null = null;
  #mine: Stand | null = null;
  #n = 0;
  #told = '';
  #toldAt = 0;
  #timer = 0;
  #shown = '';
  #over = false;

  constructor(room: Visit, box: HTMLElement, onShown: (shown: Shown) => void) {
    this.#room = room;
    this.#box = box;
    this.#onShown = onShown;
    this.#timer = window.setInterval(() => this.#tell(), TELL_MS);
  }

  /** For the browser tests. */
  get player(): Player | null { return this.#player; }
  get scene(): Scene | null { return this.#scene; }
  get people(): People { return this.#people; }

  /** The room let us in, for the first time or again. */
  joined(guest: number): void {
    this.#me = guest;
    this.#asked.clear();
    this.#file = null;
  }
  /** Without a line nothing can be told, so the scene holds still. */
  hold(still: boolean): void { if (this.#player) { this.#player.speed = still ? 0 : 1; this.#player.listening = !still; } }
  focus(): void { this.#player?.focus(); }

  /** Takes in what the author's browser said. Fails on a scene that is not one. */
  said(words: Record<string, unknown>): void {
    switch (words.say) {
      case 'scene':
        this.#scene = parseScene(words.scene);
        this.#sizes = sizesIn(words.sizes);
        if (isStand(words.mine)) this.#mine = words.mine;
        return this.#show();
      case 'change':
        if (!this.#scene) return;
        this.#scene = changed(this.#scene, words.change as Change);
        Object.assign(this.#sizes, sizesIn(words.sizes));
        return this.#show();
      case 'people': {
        const { host, all } = words as unknown as People;
        this.#people = { host: String(host).slice(0, 40), all: (Array.isArray(all) ? all : []).filter((p) => Number.isInteger(p?.guest)).map((p) => ({ guest: p.guest, name: String(p.name).slice(0, 40), ...(p.away ? { away: true } : {}) })) };
        return this.#show();
      }
      case 'world': {
        const all = !!words.all;
        this.#world = worldIn(words.world);
        this.#others = Object.entries((words.at ?? {}) as Record<string, unknown>).flatMap(([guest, at]) => (Array.isArray(at) && at.length === 4 && at.every(Number.isFinite) && Number(guest) !== this.#me
          ? [{ guest: Number(guest), at: { at: at.slice(0, 3) as Stand['at'], facing: at[3] as number } }] : []));
        const working = typeof words.working === 'string' ? words.working : null;
        if (working !== this.#working) { this.#working = working; this.#tag(); }
        this.#player?.setWorld(this.#world, { all });
        this.#player?.figures(this.#others.map(({ guest, at }) => ({ guest, ...at })));
        this.#paused = !!words.paused;
        return this.#say();
      }
      case 'back': if (isStand(words)) this.#player?.putAt({ at: words.at, facing: words.facing });
    }
  }
  #paused = false;
  #say(): void {
    const shown: Shown = { ending: this.#world?.ending ?? null, paused: this.#paused, waiting: this.#missing.size }, now = JSON.stringify(shown);
    if (now !== this.#shown) { this.#shown = now; this.#onShown(shown); }
  }

  get #missing(): Set<string> { return new Set(this.#scene?.assets.filter((a) => !this.#models.has(a.id)).map((a) => a.id)); }

  /** Brings the picture in line with what is known now. */
  #show(): void {
    const scene = this.#scene;
    if (!scene || this.#over) return;
    const missing = this.#missing, others = this.#people.all.map((p) => p.guest).filter((g) => g !== this.#me);
    for (const { id, file } of scene.assets) if (missing.has(id) && !this.#asked.has(file)) { this.#asked.add(file); this.#room.say({ say: 'need', file }); }
    const seen = standingIn(scene, missing, this.#sizes);
    this.#drawn = kept(this.#drawn, asGuest(seen, this.#me, others, this.#lowest()));
    if (this.#player) this.#player.update(this.#drawn); else this.#starting ??= this.#start();
    this.#tag();
    this.#say();
  }
  /** The ground goes under everything there is. */
  #lowest(): number {
    if (!this.#view || !this.#scene) return 0;
    const box = new Box3();
    for (const n of this.#scene.nodes) if (n.shape || n.asset) try { box.expandByObject(this.#view.object(n.id)); } catch { /* New, and counted the next time. */ }
    return box.isEmpty() ? 0 : Math.round(box.min.y * 100) / 100;
  }

  async #start(): Promise<void> {
    const first = this.#drawn!;
    this.#view = new SceneView(this.#box, first, this.#models, () => this.#view?.draw());
    this.#view.canvas.setAttribute('role', 'img');
    this.#view.canvas.setAttribute('aria-label', first.name || 'A scene');
    this.#view.canvas.style.touchAction = 'none';
    const player = await mount(this.#box, first, {
      inside: { view: this.#view, models: this.#models, draw: () => this.#view!.draw() },
      guest: { did: (event) => { if (event.event === 'touch' || event.event === 'click' || event.event === 'key') this.#room.say({ say: 'did', event }); }, use: (node) => this.#room.say({ say: 'use', node }) },
    });
    if (this.#over) return player.dispose();
    this.#player = player;
    this.#show(); // With the ground where it belongs, and whatever came meanwhile.
    if (this.#mine) player.putAt(this.#mine);
    if (this.#world) player.setWorld(this.#world, { all: true, once: true });
    player.figures(this.#others.map(({ guest, at }) => ({ guest, ...at })), true);
    player.focus();
  }

  #tag(): void {
    const { host, all } = this.#people, player = this.#scene?.player?.node, hosts = '#ececec';
    const tags: Tag[] = all.filter((p) => p.guest !== this.#me).map(({ guest, name, away }) => ({ node: figureOf(guest), text: away ? `${name}, joining again` : name, colour: GUEST_COLOURS[(guest - 1) % GUEST_COLOURS.length]! }));
    if (this.#working && this.#working !== player) tags.push({ node: this.#working, text: `${host} is working here`, colour: hosts, outlined: true });
    if (player) tags.push({ node: player, text: host, colour: hosts });
    this.#player?.tags(tags);
  }

  #tell(): void {
    const stand = this.#player?.speed ? this.#player.stand : null;
    if (!stand) return;
    const at = stand.at.map((v) => Math.round(v * 1000) / 1000) as Stand['at'], facing = Math.round(stand.facing * 1000) / 1000, now = performance.now(), words = `${at} ${facing}`;
    if (words === this.#told && now - this.#toldAt < 500) return;
    this.#told = words;
    this.#toldAt = now;
    this.#room.mention({ say: 'at', n: ++this.#n, at, facing });
  }

  // Models on their way

  piece(piece: string | ArrayBuffer): void {
    if (typeof piece === 'string') {
      const { file, size } = JSON.parse(piece) as { file: unknown; size: unknown };
      this.#file = typeof file === 'string' && this.#asked.has(file) && typeof size === 'number' && size > 0 && size <= LARGEST_FILE ? { name: file, size, got: 0, pieces: [] } : null;
      return;
    }
    const coming = this.#file;
    if (!coming) return;
    coming.pieces.push(piece);
    coming.got += piece.byteLength;
    if (coming.got < coming.size) return;
    this.#file = null;
    void new Blob(coming.pieces).arrayBuffer().then((bytes) => this.#arrived(coming.name, bytes));
  }
  async #arrived(file: string, bytes: ArrayBuffer): Promise<void> {
    let model: Model;
    try { model = await readModel(bytes, file); } catch (e) { return console.warn(`Veyra: ${file} could not be read`, e); } // Its stand-in stays.
    if (this.#over) return;
    for (const a of this.#scene?.assets ?? []) if (a.file === file && !this.#models.has(a.id)) this.#models.set(a.id, model);
    this.#show();
  }

  close(): void {
    this.#over = true;
    clearInterval(this.#timer);
    this.#player?.dispose();
    this.#view?.dispose();
  }
}

const isStand = (v: unknown): v is Stand => { const s = v as Stand | null; return typeof s === 'object' && !!s && Array.isArray(s.at) && s.at.length === 3 && s.at.every(Number.isFinite) && Number.isFinite(s.facing); };
const isThree = (v: unknown): v is Size['size'] => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const sizesIn = (v: unknown): Record<string, Size> => Object.fromEntries(Object.entries((v ?? {}) as Record<string, Size>).filter(([, s]) => isThree(s?.size) && s.size.every((x) => x > 0) && isThree(s.middle)));
