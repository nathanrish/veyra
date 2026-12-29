import type { Form, Order, Reply } from './keeper.ts';

/** The page's side of the keys. It knows which addresses have one, and never what it is. */
let worker: Worker | null = null, count = 0, accounts = 0;
const waiting = new Map<number, (reply: Reply | null) => void>();
const held = new Map<string, number>();

function keeper(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./keeper.worker.ts', import.meta.url), { type: 'module', name: 'keeper of keys' });
  worker.onmessage = (e: MessageEvent<Reply>) => waiting.get(e.data.id)?.(e.data);
  worker.onerror = () => { for (const answer of [...waiting.values()]) answer(null); };
  return worker;
}
const order = (what: Order): void => keeper().postMessage(what);

/** A number for the key of an address, another one for each key that is handed in. Null when there is none. */
export const accountAt = (address: string): number | null => held.get(address) ?? null;
export function holdKey(address: string, form: Form, key: string): void {
  order({ do: 'hold', address, form, key: key.trim() });
  held.set(address, ++accounts);
}
export function forgetKey(address: string): void {
  order({ do: 'forget', address });
  held.delete(address);
}

/** Like the browser's own fetch, but it is done where the key is, and the key is put in there. */
export const fetchWithKey: typeof fetch = async (input, init = {}) => {
  const { signal, body } = init, id = ++count;
  signal?.throwIfAborted();
  return new Promise<Response>((done, fail) => {
    const stop = () => { order({ do: 'stop', id }); end(); fail(new DOMException('Stopped', 'AbortError')); };
    const end = () => { waiting.delete(id); signal?.removeEventListener('abort', stop); };
    waiting.set(id, (reply) => {
      end();
      if (!reply || 'failed' in reply) fail(new TypeError('The request failed.'));
      else done(new Response(reply.body, { status: reply.status, headers: reply.headers }));
    });
    signal?.addEventListener('abort', stop, { once: true });
    order({ do: 'ask', id, url: input instanceof Request ? input.url : String(input), method: init.method ?? 'GET', headers: [...new Headers(init.headers)], ...(typeof body === 'string' ? { body } : {}) });
  });
};

/** How the keys of some makers begin, by the name of the service in the panel. */
const SHAPES: [string, RegExp][] = [
  ['claude', /\bsk-ant-[\w-]{16,}/], ['openrouter', /\bsk-or-[\w-]{16,}/], ['openai', /\bsk-(?:proj|svcacct|admin)-[\w-]{16,}/],
  ['gemini', /\bAIza[\w-]{30,}/], ['grok', /\bxai-[\w-]{16,}/], ['other', /\bgsk_\w{16,}/],
  // Several makers use this one.
  ['any', /\bsk-[\w-]{20,}/],
];
/** Whose key a text holds, if any. It is "any" when more than one maker has such keys. */
export const keyIn = (text: string): string | null => SHAPES.find(([, shape]) => shape.test(text))?.[0] ?? null;
