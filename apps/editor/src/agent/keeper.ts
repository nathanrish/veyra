/**
 * Holds the author's keys, in a worker of its own. The page can hand in a key and have it used, but there is no way to
 * get one out: not by a question, not in an answer, not in an error. A key only ever goes to the address that it was
 * handed in for, and there only to the few paths that a talk needs. Nothing is stored, so a key is gone with the page.
 */
export type Form = 'claude' | 'gemini' | 'open';
export type Order =
  | { do: 'hold'; address: string; form: Form; key: string }
  | { do: 'forget'; address: string }
  | { do: 'ask'; id: number; url: string; method: string; headers: [string, string][]; body?: string }
  | { do: 'stop'; id: number };
export type Reply = { id: number; status: number; headers: [string, string][]; body: string } | { id: number; failed: true };

const FORMS: Record<Form, { paths: RegExp; head: (key: string) => Record<string, string> }> = {
  claude: { paths: /^\/v1\/messages(\?beta=true)?$/, head: (key) => ({ 'x-api-key': key }) },
  gemini: { paths: /^\/models(\?pageSize=1000|\/[\w.%-]+:generateContent)$/, head: (key) => ({ 'x-goog-api-key': key }) },
  open: { paths: /^\/(models|chat\/completions)$/, head: (key): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {}) },
};
/** What the page may say in the head of a request. Everything about keys is said here and not there. */
const PASSED = /^(content-type|accept|anthropic-(version|beta|dangerous-direct-browser-access))$/;
const BACK = ['content-type', 'retry-after', 'x-should-retry', 'request-id'];

export class Keeper {
  #keys = new Map<string, { form: Form; key: string }>();
  #running = new Map<number, AbortController>();
  constructor(private reply: (reply: Reply) => void, private net: typeof fetch = (...given) => fetch(...given)) {}

  async take(order: Order): Promise<void> {
    if (order.do === 'hold') this.#keys.set(order.address, { form: order.form, key: order.key });
    else if (order.do === 'forget') this.#keys.delete(order.address);
    else if (order.do === 'stop') this.#running.get(order.id)?.abort();
    else await this.#ask(order);
  }

  async #ask({ id, url, method, headers, body }: Extract<Order, { do: 'ask' }>): Promise<void> {
    const stop = new AbortController();
    this.#running.set(id, stop);
    try {
      const [address, { form, key }] = [...this.#keys].find(([address, { form }]) => url.startsWith(address) && FORMS[form].paths.test(url.slice(address.length))) ?? fail();
      const response = await this.net(url, {
        method, ...(body === undefined ? {} : { body }), signal: stop.signal,
        headers: { ...Object.fromEntries(headers.filter(([name]) => PASSED.test(name.toLowerCase()))), ...FORMS[form].head(key) },
        // A redirect could take the key to another address.
        redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      });
      // Some services repeat the key when they refuse it.
      const clean = (text: string): string => (key.length > 7 ? text.replaceAll(key, '(your key)') : text), text = clean(await response.text());
      if (this.#keys.get(address)?.key !== key) fail(); // Forgotten meanwhile.
      this.reply({ id, status: response.status, headers: BACK.flatMap((name): [string, string][] => { const value = response.headers.get(name); return value === null ? [] : [[name, clean(value)]]; }), body: text });
    } catch { this.reply({ id, failed: true }); } // The reason stays here, since it could name what was sent.
    finally { this.#running.delete(id); }
  }
}
const fail = (): never => { throw new Error('No key was handed in for this address.'); };
