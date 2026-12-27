import { moveIn, packed, saidByPhone, type FromComputer, type FromPhone, type Move } from './words.ts';

export * from './words.ts';

/**
 * Joins a phone and a computer. The site passes on one message each way, and then the two talk directly:
 * the picture goes to the phone, and the phone's movement comes back.
 */

/** Asks the site something. Throws a Refused when it says no, and anything else when it cannot be reached. */
export type Call = <T>(path: 'wait' | 'collect' | 'take' | 'answer' | 'leave', body: object) => Promise<T>;
export class Refused extends Error { constructor(readonly status: number) { super(`refused with ${status}`); } }

export const call: Call = async (path, body) => {
  const response = await fetch(`/api/phone/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (response.status >= 500) throw new Error('unavailable');
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Refused(response.status);
  return response.json();
};

/** They only tell each side its own address, which two devices need to find each other through some routers. */
export const PEER: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }] };
/** How long to look for ways to be reached before going on with those found. */
export const SEARCH_MS = 1500;
/** How long two devices that have found each other may take to connect. */
export const CONNECT_MS = 10_000;
/** After this much silence the other side is gone. Each says something every half second. */
const SILENCE_MS = 3000, PULSE_MS = 500;
export const CODE_LASTS_MS = 5 * 60_000;
/** A phone that took what the computer said and then lost its way needs something new to take. */
const RENEW_MS = 20_000;

export const newCode = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

export const pause = (ms: number, signal: AbortSignal) => new Promise<void>((done, stop) => {
  signal.throwIfAborted();
  const timer = setTimeout(done, ms);
  signal.addEventListener('abort', () => { clearTimeout(timer); stop(signal.reason); }, { once: true });
});

/** Resolves once every way to be reached is known, or enough time has gone. They are then all in the description. */
export async function described(peer: RTCPeerConnection, description: RTCSessionDescriptionInit, signal: AbortSignal): Promise<string> {
  await peer.setLocalDescription(description);
  const known = new Promise<void>((done) => { peer.addEventListener('icegatheringstatechange', () => { if (peer.iceGatheringState === 'complete') done(); }); });
  await Promise.race([known, pause(SEARCH_MS, signal)]);
  return peer.localDescription!.sdp;
}

/** What both sides have in common: two channels, and knowing when the other one has gone. */
class Line<Out extends object> {
  readonly #peer: RTCPeerConnection;
  words: RTCDataChannel | null = null;
  moves: RTCDataChannel | null = null;
  heard = performance.now();
  #timer = 0;
  constructor(peer: RTCPeerConnection) { this.#peer = peer; }
  say(words: Out): void { if (this.words?.readyState === 'open') this.words.send(JSON.stringify(words)); }
  /** Resolves when both can talk. */
  async open(signal: AbortSignal): Promise<void> {
    const until = performance.now() + CONNECT_MS;
    while (this.words?.readyState !== 'open' || this.moves?.readyState !== 'open') {
      if (performance.now() > until || this.#peer.connectionState === 'failed') throw new Error('unreachable');
      await pause(30, signal);
    }
    this.heard = performance.now();
  }
  /** Keeps saying that this side is here, until the other one no longer does. */
  untilGone(pulse: () => Out, gone: () => void): void {
    this.#timer = window.setInterval(() => {
      const silent = performance.now() - this.heard;
      // A page that was asleep has not listened, so the other side gets a chance to be heard.
      if (silent > SILENCE_MS && silent < SILENCE_MS * 2) { this.close(); gone(); } else if (silent >= SILENCE_MS * 2) this.heard = performance.now() - SILENCE_MS + PULSE_MS * 2;
      this.say(pulse());
    }, PULSE_MS);
  }
  close(): void { clearInterval(this.#timer); this.#peer.close(); }
}

export type HostStage = 'opening' | 'code' | 'joined' | 'lost' | 'late' | 'unreachable' | 'refused' | 'unavailable';
export interface HostEvents {
  /** With a code to show when the stage is "code". */
  stage(stage: HostStage, code?: string): void;
  move(move: Move): void;
  said(words: FromPhone): void;
}

/** The computer's side. It shows a code, sends its picture, and joins again by itself when the phone comes back. */
export class Host {
  readonly #events: HostEvents;
  readonly #picture: MediaStream;
  readonly #call: Call;
  #line: Line<FromComputer> | null = null;
  #abort = new AbortController();
  /** How long the phone takes to answer, in milliseconds. */
  delay: number | null = null;

  constructor(picture: MediaStream, events: HostEvents, ask: Call = call) { this.#picture = picture; this.#events = events; this.#call = ask; }

  /** Shows a new code. Whoever was joined is let go. */
  start(): void { void this.#wait(newCode(), false); }
  say(words: FromComputer): void { this.#line?.say(words); }
  close(): void { this.#abort.abort(); this.#line?.close(); this.#line = null; }

  async #wait(code: string, again: boolean): Promise<void> {
    this.close();
    const { signal } = this.#abort = new AbortController();
    this.#events.stage(again ? 'lost' : 'opening');
    const ends = performance.now() + CODE_LASTS_MS;
    try {
      while (performance.now() < ends) {
        const peer = new RTCPeerConnection(PEER);
        const line: Line<FromComputer> = this.#line = new Line(peer);
        line.words = peer.createDataChannel('words');
        line.moves = peer.createDataChannel('moves', { ordered: false, maxRetransmits: 0 }); // A late movement is worth nothing.
        line.moves.binaryType = 'arraybuffer';
        for (const track of this.#picture.getTracks()) peer.addTrack(track, this.#picture);
        for (const sender of peer.getSenders()) void clear(sender);
        this.#listen(line);
        try {
          await this.#call('wait', { code, offer: await described(peer, await peer.createOffer(), signal) });
          signal.throwIfAborted();
          if (!again) this.#events.stage('code', code);
          let answer: string | null = null;
          const until = again ? Math.min(ends, performance.now() + RENEW_MS) : ends;
          while (!answer && performance.now() < until) {
            await pause(1000, signal);
            // The network may be what has just gone away, so one failed question changes nothing.
            answer = (await this.#call<{ answer: string | null }>('collect', { code }).catch((e) => { if (e instanceof Refused) throw e; return { answer: null }; })).answer;
          }
          if (!answer) { line.close(); continue; }
          await peer.setRemoteDescription({ type: 'answer', sdp: answer });
          await line.open(signal);
        } catch (e) {
          if (signal.aborted) return;
          peer.close();
          if (!again || e instanceof Refused) throw e;
          await pause(1000, signal);
          continue;
        }
        const next = newCode();
        line.say({ say: 'again', code: next });
        this.#events.stage('joined');
        line.untilGone(() => ({ say: 'here', at: performance.now() }), () => void this.#wait(next, true));
        return;
      }
      this.#events.stage('late');
    } catch (e) {
      if (signal.aborted) return;
      this.close();
      this.#events.stage(e instanceof Refused ? 'refused' : e instanceof Error && e.message === 'unreachable' ? 'unreachable' : 'unavailable');
    }
  }

  #listen(line: Line<FromComputer>): void {
    line.moves!.onmessage = ({ data }) => {
      const move = moveIn(data);
      if (!move) return;
      line.heard = performance.now();
      this.#events.move(move);
    };
    line.words!.onmessage = ({ data }) => {
      const words = saidByPhone(data);
      if (!words) return;
      line.heard = performance.now();
      if (words.say === 'here') { if (words.at !== undefined) this.delay = performance.now() - words.at; } else this.#events.said(words);
    };
  }
}

/** Prefers many pictures over sharp ones, and no more of them than a phone can show. */
async function clear(sender: RTCRtpSender): Promise<void> {
  const settings = sender.getParameters(), { height = 720 } = sender.track!.getSettings();
  settings.degradationPreference = 'maintain-framerate';
  for (const e of settings.encodings) { e.maxBitrate = 5_000_000; e.scaleResolutionDownBy = Math.max(1, height / 720); }
  await sender.setParameters(settings).catch(() => {}); // Only an improvement.
}

export type GuestStage = 'joining' | 'joined' | 'lost' | 'refused' | 'unreachable' | 'unavailable' | 'ended';
export interface GuestEvents { stage(stage: GuestStage): void; picture(stream: MediaStream): void; said(words: FromComputer): void; /** Where to join if this page is opened again. */ next(code: string): void }

/** The phone's side. */
export class Guest {
  readonly #events: GuestEvents;
  readonly #call: Call;
  #line: Line<FromPhone> | null = null;
  #abort = new AbortController();
  #next: string | null = null;

  constructor(events: GuestEvents, ask: Call = call) { this.#events = events; this.#call = ask; }

  /** With "again", the computer may not have noticed yet that the phone was gone, so it is asked for longer. */
  async join(code: string, again = false): Promise<void> {
    this.#line?.close();
    this.#abort.abort();
    const { signal } = this.#abort = new AbortController();
    this.#events.stage(again ? 'lost' : 'joining');
    const ends = performance.now() + (again ? CODE_LASTS_MS : 0);
    for (;;) {
      const peer = new RTCPeerConnection(PEER);
      try {
        const { offer } = await this.#call<{ offer: string }>('take', { code });
        const line: Line<FromPhone> = this.#line = new Line(peer);
        peer.ondatachannel = ({ channel }) => { if (channel.label === 'words') { line.words = channel; this.#listen(line, channel); } else if (channel.label === 'moves') line.moves = channel; };
        peer.ontrack = ({ streams: [stream], receiver }) => { if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 0; if (stream) this.#events.picture(stream); };
        await peer.setRemoteDescription({ type: 'offer', sdp: offer });
        await this.#call('answer', { code, answer: await described(peer, await peer.createAnswer(), signal) });
        await line.open(signal);
        this.#events.stage('joined');
        line.untilGone(() => ({ say: 'here' }), () => { if (this.#next) void this.join(this.#next, true); else this.#events.stage('unreachable'); });
        return;
      } catch (e) {
        peer.close();
        if (signal.aborted) return;
        if (performance.now() > ends) return this.#events.stage(again ? 'ended' : e instanceof Refused ? 'refused' : e instanceof Error && e.message === 'unreachable' ? 'unreachable' : 'unavailable');
        try { await pause(1000, signal); } catch { return; }
      }
    }
  }

  send(move: Move): void {
    const channel = this.#line?.moves;
    // Whatever waits in line would only arrive late.
    if (channel?.readyState === 'open' && channel.bufferedAmount < 1000) channel.send(packed(move));
  }
  say(words: FromPhone): void { this.#line?.say(words); }
  close(): void { this.say({ say: 'bye' }); this.#abort.abort(); this.#line?.close(); }

  #listen(line: Line<FromPhone>, channel: RTCDataChannel): void {
    channel.onmessage = ({ data }) => {
      line.heard = performance.now();
      const words = JSON.parse(data) as FromComputer; // The computer is trusted: the code came from its screen.
      if (words.say === 'here') line.say(words); else if (words.say === 'again') this.#events.next(this.#next = words.code); else this.#events.said(words);
    };
  }
}
