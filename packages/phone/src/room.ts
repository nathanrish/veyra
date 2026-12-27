import { Flood, MOST_GUESTS, saidByGuest, type FromGuest } from '@veyra/core/room';
import { call, CONNECT_MS, described, newCode, pause, PEER, Refused, type Call } from './link.ts';

/**
 * Joins the browsers of several people to the author's. The site passes on one message each way for every guest.
 * After that each of them talks to the author's browser directly, and never to each other.
 */

/** What the room itself says. Everything else that the author's browser says is between the two pages. */
type Welcome = { say: 'welcome'; guest: number; /** Shows who someone was, after the line has dropped. */ seat: string } | { say: 'code'; code: string } | { say: 'full' } | { say: 'away' } | { say: 'closed' } | { say: 'here' };
export type Words = { say: string } & Record<string, unknown>;

/** Long words go in pieces, since a browser may refuse a long message. */
const PIECE = 16_000;
/** This much may wait to be sent before a file goes on. */
const WAITING = 256_000;
/** After this much silence the other side is gone. */
const PULSE_MS = 1000, SILENCE_MS = 10_000;
/** The page of someone who has just come in says nothing while it makes its first picture, which takes long on a slow computer. */
const NEW_MS = 60_000, NEW_SILENCE_MS = 45_000;
/** A code is shown to the site again this often, in case someone took what was there and never answered. */
const RENEW_MS = 60_000;
/** How long someone who dropped out may come back as the same person. */
export const SEAT_LASTS_MS = 60_000;
/** How long a guest waits for the author. */
export const AUTHOR_LASTS_MS = 5 * 60_000;
/** People come in one after another. A guest waits as long as the site knows the room, and this long after it last did. */
const DOOR_MS = 15_000;
/** How often the author asks whether someone is at the door, and how often once someone is. */
const ASK_MS = 1500, ASK_SOON_MS = 400;
/** Whoever took what was there and has not answered by now has gone, and must not keep the others waiting. */
const ANSWER_MS = 8000;

const LONGEST_FILE = 200_000_000;

/** One line between two browsers: words that arrive in order, movements that may be lost, and files. */
class Line {
  readonly peer = new RTCPeerConnection(PEER);
  readonly #channels = new Map<string, RTCDataChannel>();
  #heard = performance.now();
  #timer = 0;
  #ended = false;
  readonly #first: boolean;
  onwords: (text: string) => void = () => {};
  onpiece: (piece: string | ArrayBuffer) => void = () => {};
  ongone: () => void = () => {};

  /** The author's side is the first one. */
  constructor(first: boolean) {
    this.#first = first;
    if (!first) { this.peer.ondatachannel = ({ channel }) => { if (['words', 'moves', 'files'].includes(channel.label)) this.#add(channel); }; return; }
    this.#add(this.peer.createDataChannel('words'));
    this.#add(this.peer.createDataChannel('moves', { ordered: false, maxRetransmits: 0 })); // A late movement is worth nothing.
    this.#add(this.peer.createDataChannel('files'));
  }
  #add(channel: RTCDataChannel): void {
    channel.binaryType = 'arraybuffer';
    channel.onmessage = ({ data }) => {
      this.#heard = performance.now();
      if (channel.label === 'files') this.onpiece(data); else if (typeof data === 'string') this.onwords(data);
    };
    this.#channels.set(channel.label, channel);
  }
  async open(signal: AbortSignal): Promise<void> {
    const until = performance.now() + CONNECT_MS;
    while (['words', 'moves', 'files'].some((c) => this.#channels.get(c)?.readyState !== 'open')) {
      if (performance.now() > until || this.peer.connectionState === 'failed') throw new Error('unreachable');
      await pause(30, signal);
    }
    this.#heard = performance.now();
    let last = performance.now();
    const opened = last;
    this.#timer = window.setInterval(() => {
      const now = performance.now(), slept = now - last > PULSE_MS * 3;
      last = now;
      // A page that was asleep has not listened, so the other side gets a chance to be heard.
      if (slept) this.#heard = now;
      if (now - this.#heard > (this.#first && this.#heard - opened < NEW_MS ? NEW_SILENCE_MS : SILENCE_MS) || this.peer.connectionState === 'failed' || this.#channels.get('words')!.readyState !== 'open') this.end(true);
    }, PULSE_MS);
  }
  say(text: string, channel: 'words' | 'moves' = 'words'): void {
    const to = this.#channels.get(channel);
    if (to?.readyState !== 'open' || (channel === 'moves' && to.bufferedAmount > 4000)) return; // Whatever waits in line would only arrive late.
    to.send(text);
  }
  /** A name, and then the bytes. */
  async send(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const to = this.#channels.get('files')!;
    to.bufferedAmountLowThreshold = WAITING / 2;
    if (to.readyState === 'open') to.send(name);
    for (let at = 0; at < bytes.length; at += PIECE) {
      if (to.readyState !== 'open') return;
      if (to.bufferedAmount > WAITING) await new Promise<void>((go) => { to.addEventListener('bufferedamountlow', () => go(), { once: true }); to.addEventListener('close', () => go(), { once: true }); });
      if (to.readyState === 'open') to.send(bytes.subarray(at, at + PIECE));
    }
  }
  end(gone = false): void {
    if (this.#ended) return;
    this.#ended = true;
    clearInterval(this.#timer);
    this.peer.close();
    if (gone) this.ongone();
  }
}

const inPieces = (text: string): string[] => {
  const pieces: string[] = [];
  for (let at = 0; at === 0 || at < text.length; at += PIECE) pieces.push(`${at + PIECE < text.length ? '+' : '='}${text.slice(at, at + PIECE)}`);
  return pieces;
};

export type RoomStage = 'opening' | 'open' | 'unavailable' | 'refused' | 'closed';
export interface RoomEvents {
  /** With the code of the room once it is open. A new one comes after someone was sent away. */
  stage(stage: RoomStage, code?: string): void;
  /** Someone is here, for the first time or again. */
  arrived(guest: number, again: boolean): void;
  /** The line to someone has dropped. They may come back. */
  dropped(guest: number): void;
  left(guest: number, why: 'left' | 'lost' | 'flood' | 'away'): void;
  said(guest: number, words: FromGuest): void;
}
interface Seat { guest: number; key: string; line: Line | null; flood: Flood; timer: number; files: Promise<void> }

/** The author's side. */
export class Room {
  readonly #events: RoomEvents;
  readonly #call: Call;
  #code = '';
  #seats = new Map<number, Seat>();
  #abort = new AbortController();

  constructor(events: RoomEvents, ask: Call = call) { this.#events = events; this.#call = ask; }

  open(): void {
    this.#code = newCode();
    this.#events.stage('opening');
    void this.#stand();
  }
  close(): void {
    this.#abort.abort();
    this.#forget(this.#code);
    for (const seat of this.#seats.values()) { clearTimeout(seat.timer); this.#leave(seat, { say: 'closed' }); }
    this.#seats.clear();
    this.#events.stage('closed');
  }
  /** Whether there is a line to someone now. */
  has(guest: number): boolean { return !!this.#seats.get(guest)?.line; }
  /** Says something to one guest, or to all. */
  say(words: Words, to?: number): void {
    const pieces = inPieces(JSON.stringify(words));
    for (const { guest, line } of this.#seats.values()) if (line && (to === undefined || to === guest)) for (const p of pieces) line.say(p);
  }
  /** Files go one after another, beside everything else. */
  send(to: number, words: { file: string; size: number }, bytes: Uint8Array<ArrayBuffer>): void {
    const seat = this.#seats.get(to);
    if (!seat) return;
    const { line } = seat;
    seat.files = seat.files.then(async () => { if (line && line === seat.line) await line.send(JSON.stringify(words), bytes); }).catch(() => {});
  }
  /** Sends someone away. The link they had stops working, and the others are told the new one. */
  sendAway(guest: number): void {
    const seat = this.#seats.get(guest);
    if (!seat) return;
    this.#remove(seat, 'away');
    this.#renew();
  }
  /** Tells the site that nobody waits here any more, so that whoever comes now hears so soon. */
  #forget(code: string): void { void this.#call('leave', { code }).catch(() => {}); }
  #renew(): void {
    this.#forget(this.#code);
    this.#code = newCode();
    this.#abort.abort();
    this.#abort = new AbortController();
    this.say({ say: 'code', code: this.#code });
    void this.#stand();
  }
  #remove(seat: Seat, why: 'left' | 'lost' | 'flood' | 'away'): void {
    clearTimeout(seat.timer);
    this.#seats.delete(seat.guest);
    this.#leave(seat, { say: 'away' });
    this.#events.left(seat.guest, why);
  }
  /** Gives the last words a moment to arrive. */
  #leave({ line }: Seat, words: Welcome): void {
    if (!line) return;
    line.onwords = () => {};
    line.ongone = () => {};
    line.say(`=${JSON.stringify(words)}`);
    setTimeout(() => line.end(), 500);
  }

  /** Stands at the door and lets people in, one after another. */
  async #stand(): Promise<void> {
    const { signal } = this.#abort, code = this.#code;
    let known = false, failed = 0;
    while (!signal.aborted) {
      const line = new Line(true);
      try {
        await this.#call('wait', { code, offer: await described(line.peer, await line.peer.createOffer(), signal) });
        if (signal.aborted) this.#forget(code);
        signal.throwIfAborted();
        if (!known) this.#events.stage('open', code);
        known = true;
        failed = 0;
        let answer: string | null = null;
        let until = performance.now() + RENEW_MS, taken = false;
        while (!answer && performance.now() < until) {
          await pause(taken ? ASK_SOON_MS : this.#seats.size < MOST_GUESTS ? ASK_MS : 4000, signal);
          const heard = await this.#call<{ answer: string | null; taken?: boolean }>('collect', { code, room: true }).catch((e) => { if (e instanceof Refused) throw e; return { answer: null, taken }; });
          answer = heard.answer;
          if (heard.taken && !taken) { taken = true; until = Math.min(until, performance.now() + ANSWER_MS); }
        }
        signal.throwIfAborted();
        if (!answer) { line.end(); continue; }
        void this.#let(line, answer, signal);
      } catch (e) {
        line.end();
        if (signal.aborted) return;
        if (e instanceof Refused || (!known && ++failed > 3)) return this.#events.stage(e instanceof Refused ? 'refused' : 'unavailable');
        await pause(3000, signal).catch(() => {}); // The network may come back.
      }
    }
  }

  async #let(line: Line, answer: string, signal: AbortSignal): Promise<void> {
    try {
      // The first words say who it is, so they may come before the line is known to be open.
      const hello = new Promise<Record<string, unknown>>((done) => { line.onwords = (text) => { if (text.length < 600) try { done(JSON.parse(text)); } catch { /* Not a greeting. */ } }; });
      await line.peer.setRemoteDescription({ type: 'answer', sdp: answer });
      await line.open(signal);
      const { seat: key } = await Promise.race([hello, pause(CONNECT_MS, signal).then(() => { throw new Error('silent'); })]);
      signal.throwIfAborted();
      const old = [...this.#seats.values()].find((s) => s.key === key);
      const guest = old?.guest ?? Array.from({ length: MOST_GUESTS }, (_, i) => i + 1).find((n) => !this.#seats.has(n));
      if (!guest) { line.say(`=${JSON.stringify({ say: 'full' })}`); setTimeout(() => line.end(), 1000); return; }
      old?.line?.end();
      clearTimeout(old?.timer);
      const seat: Seat = { guest, key: old?.key ?? newCode(), line, flood: new Flood(), timer: 0, files: Promise.resolve() };
      this.#seats.set(guest, seat);
      line.onwords = (text) => this.#hear(seat, text);
      line.ongone = () => this.#drop(seat);
      line.say(`=${JSON.stringify({ say: 'welcome', guest, seat: seat.key })}`);
      line.say(`=${JSON.stringify({ say: 'code', code: this.#code })}`);
      const pulse = setInterval(() => { if (this.#seats.get(guest) === seat && seat.line) line.say('={"say":"here"}'); else clearInterval(pulse); }, PULSE_MS);
      this.#events.arrived(guest, !!old);
    } catch { line.end(); }
  }
  #hear(seat: Seat, text: string): void {
    if (seat.flood.over(performance.now())) return this.#remove(seat, 'flood');
    const words = saidByGuest(text);
    if (!words || words.say === 'here') return;
    if (words.say === 'bye') return this.#remove(seat, 'left');
    this.#events.said(seat.guest, words);
  }
  #drop(seat: Seat): void {
    if (this.#seats.get(seat.guest) !== seat) return;
    seat.line = null;
    seat.timer = window.setTimeout(() => this.#remove(seat, 'lost'), SEAT_LASTS_MS);
    this.#events.dropped(seat.guest);
  }
}

export type VisitStage = 'joining' | 'joined' | 'lost' | 'full' | 'ended' | 'away' | 'unreachable' | 'unavailable';
export interface VisitEvents { stage(stage: VisitStage, guest?: number): void; said(words: Words): void; /** A name, and then bytes until all of it is there. */ piece(piece: string | ArrayBuffer): void; /** The link that works from now on. */ code(code: string): void }

/** A guest's side. */
export class Visit {
  readonly #events: VisitEvents;
  readonly #call: Call;
  #line: Line | null = null;
  #abort = new AbortController();
  #seat = '';
  #code = '';

  constructor(events: VisitEvents, ask: Call = call) { this.#events = events; this.#call = ask; }

  join(code: string): void { this.#code = code; void this.#join(false); }
  say(words: FromGuest): void { this.#line?.say(JSON.stringify(words)); }
  /** Says something that is soon out of date. */
  mention(words: FromGuest): void { this.#line?.say(JSON.stringify(words), 'moves'); }
  close(): void {
    this.say({ say: 'bye' });
    this.#abort.abort();
    const line = this.#line;
    this.#line = null;
    if (line) { line.onwords = line.ongone = () => {}; setTimeout(() => line.end(), 200); }
  }
  #end(stage: VisitStage): void { this.#abort.abort(); this.#line?.end(); this.#line = null; this.#events.stage(stage); }

  async #join(again: boolean): Promise<void> {
    this.#abort.abort();
    const { signal } = this.#abort = new AbortController();
    this.#events.stage(again ? 'lost' : 'joining');
    let ends = performance.now() + (again ? AUTHOR_LASTS_MS : DOOR_MS), unreachable = 0;
    const known = () => { if (!again) ends = performance.now() + DOOR_MS; };
    for (;;) {
      const line = new Line(false);
      try {
        const { offer } = await this.#call<{ offer: string }>('take', { code: this.#code });
        known();
        await line.peer.setRemoteDescription({ type: 'offer', sdp: offer });
        await this.#call('answer', { code: this.#code, answer: await described(line.peer, await line.peer.createAnswer(), signal) });
        await line.open(signal);
        this.#line = line;
        this.#listen(line);
        line.say(JSON.stringify({ say: 'hello', name: '', seat: this.#seat }));
        const pulse = setInterval(() => { if (this.#line === line) line.say('{"say":"here"}'); else clearInterval(pulse); }, PULSE_MS);
        return;
      } catch (e) {
        line.end();
        if (signal.aborted) return;
        if (e instanceof Refused && e.status === 409) known(); // The room is there, and someone else is just coming in.
        const lost = e instanceof Error && e.message === 'unreachable';
        if ((lost && !again && ++unreachable > 1) || performance.now() > ends) return this.#end(lost ? 'unreachable' : e instanceof Refused ? 'ended' : 'unavailable');
        try { await pause(500 + Math.random() * 1000, signal); } catch { return; }
      }
    }
  }

  #listen(line: Line): void {
    let long = '';
    line.onpiece = (piece) => this.#events.piece(piece);
    line.ongone = () => { if (this.#line === line) { this.#line = null; void this.#join(true); } };
    line.onwords = (text) => {
      long += text.slice(1);
      if (long.length > LONGEST_FILE) return this.#end('ended');
      if (text[0] === '+') return;
      const words = JSON.parse(long) as Welcome | Words;
      long = '';
      switch (words.say) {
        case 'here': return;
        case 'welcome': this.#seat = String(words.seat); return this.#events.stage('joined', Number(words.guest));
        case 'code': this.#code = String(words.code); return this.#events.code(this.#code);
        case 'full': return this.#end('full');
        case 'away': return this.#end('away');
        case 'closed': return this.#end('ended');
        default: this.#events.said(words);
      }
    };
  }
}
