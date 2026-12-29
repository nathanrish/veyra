import { fetchWithKey } from './keys.ts';
import { TalkProblem, type Ability } from './talk.ts';

/** How the adapters without a library of their own reach a service. The tests put their own in place. */
export interface Net { fetch: typeof fetch; pause: (seconds: number, signal: AbortSignal) => Promise<void> }
export const NET: Net = {
  fetch: fetchWithKey,
  pause: (seconds, signal) => new Promise((done, fail) => {
    const stopped = () => { clearTimeout(timer); fail(new DOMException('Stopped', 'AbortError')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stopped); done(); }, seconds * 1000);
    if (signal.aborted) stopped(); else signal.addEventListener('abort', stopped, { once: true });
  }),
};

/** The service answered, but not with what it was asked for. */
export class Refused extends Error { constructor(readonly status: number, message: string, readonly data: unknown) { super(message); } }
/** The answer broke on its way, or makes no sense. It is worth asking again. */
export class Broken extends Error {}

export interface Post {
  url: string; body?: unknown; signal: AbortSignal; net: Net;
  /** The service, as its author knows it. */
  who: string;
  /** Seconds after which a refusal for too many requests may be over. Null when waiting is of no use. */
  after?: (refused: Refused) => number | undefined | null;
  waiting?: ((why: string) => void) | undefined;
}
/** Waits for too many requests this often in one answer, for faults this often, and never longer than this many seconds. */
const WAITS = 10, FAULTS = 2, LONGEST = 90;

/** Asks a service, and waits where that helps. Fails with Refused, TalkProblem, or as stopped. */
export async function post({ url, body, signal, net, who, after = () => undefined, waiting }: Post): Promise<unknown> {
  for (let faults = 0, waits = 0; ;) {
    try {
      const response = await net.fetch(url, { signal, ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
      const text = await response.text();
      let data: unknown;
      try { data = JSON.parse(text); } catch { if (response.ok) throw new Broken(); }
      if (response.ok) return data;
      throw new Refused(response.status, wordsOf(data), data);
    } catch (e) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      if (e instanceof Refused) {
        const seconds = e.status === 429 ? after(e) : null;
        if (e.status === 429 && seconds !== null && waits < WAITS) {
          const wait = Math.min(LONGEST, seconds ?? 5 * 2 ** Math.min(waits, 4));
          waits++;
          waiting?.(`Waiting ${Math.ceil(wait)} s, because ${who} allows no more requests right now`);
          await net.pause(wait, signal);
          continue;
        }
        if ((e.status < 500 && e.status !== 408) || faults >= FAULTS) throw e;
      } else {
        if (faults >= FAULTS) throw e instanceof Broken ? e : new TalkProblem(`${who} could not be reached. Check the connection${body ? ', then go on' : ''}. It may also not allow calls from a browser.`);
      }
      await net.pause(2 * 2 ** faults++, signal);
    }
  }
}

/** What a service says about a failure. They put it in different places. */
function wordsOf(data: unknown): string {
  const { error, message, detail } = ((Array.isArray(data) ? data[0] : data) ?? {}) as Record<string, unknown>;
  const words = typeof error === 'string' ? error : (error as { message?: unknown } | undefined)?.message ?? message ?? detail;
  return typeof words === 'string' ? words.slice(0, 300) : '';
}

/** What is left to say when nothing else explains a failure. */
export function problemOf(e: unknown, who: string): Error {
  if (e instanceof TalkProblem || (e instanceof DOMException && e.name === 'AbortError')) return e;
  if (!(e instanceof Refused)) return new TalkProblem('The answer broke off. Go on to ask again.');
  if (e.status === 401) return new TalkProblem(`${who} does not accept this key. Check it, or use another one.`, true);
  if (e.status === 402 || /insufficient_quota|credit balance|billing|payment/i.test(`${e.message} ${codeOf(e)}`)) return new TalkProblem(`Your account at ${who} has no credit left, or no billing. Change that there, then go on.`);
  if (e.status === 403) return new TalkProblem(`This key may not do that at ${who}${e.message ? `: ${e.message}` : '.'}`, true);
  if (e.status === 429) return new TalkProblem(`Your account has reached its limit of requests at ${who} for now. Go on later.`);
  if (e.status >= 500) return new TalkProblem(`${who} is too busy or has a fault right now. Go on in a moment.`);
  return new TalkProblem(`${who} answered: ${e.message || `error ${e.status}`}`);
}
export const codeOf = (e: Refused): string => String((e.data as { error?: { code?: unknown; type?: unknown } } | null)?.error?.code ?? '');

/**
 * An action's form in the words of JSON Schema that every service knows. What is left out is still checked before
 * anything is done. Each fixed list here holds things of one kind, so it can be said as a list of a fixed length.
 */
export function plain(input: Ability['input']): Record<string, unknown> {
  const go = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(go);
    if (!v || typeof v !== 'object') return v;
    const { prefixItems, pattern, minLength, maxLength, items, ...rest } = v as Record<string, unknown>;
    const all = Object.fromEntries(Object.entries(rest).map(([k, x]) => [k, go(x)]));
    if (Array.isArray(prefixItems)) return { ...all, items: go(prefixItems[0]), minItems: prefixItems.length, maxItems: prefixItems.length };
    return items === undefined ? all : { ...all, items: go(items) };
  };
  return go(input) as Record<string, unknown>;
}
