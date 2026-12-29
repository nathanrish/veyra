import { Broken, codeOf, plain, post, problemOf, Refused, type Net } from './post.ts';
import { TalkProblem, type Ability, type Call, type Said, type Talk, type Turn } from './talk.ts';

type Bit = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
interface Message { role: 'system' | 'user' | 'assistant' | 'tool'; content: string | Bit[] | null; tool_calls?: ToolCall[]; tool_call_id?: string; [more: string]: unknown }
interface Answer {
  choices?: { message?: Partial<Message>; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number } | null;
}
/** An answer that arrives broken is asked for again this often. */
const RETRIES = 2;
/** What of an answer is sent back. Some services want to see again what the model thought, and refuse other extras. */
const KEPT = ['content', 'tool_calls', 'reasoning_content', 'reasoning_details'];
const BLIND = 'This model cannot see pictures. Measure with check instead.';

/** A talk in OpenAI's chat format, which many services and local programs understand. What was said is only ever added to. */
export class OpenTalk implements Talk {
  #said: Message[];
  #tools: unknown[];
  /** Whether the model turned out not to see pictures. */
  #blind = false;
  /** Some models take actions here only when they are told not to think. */
  #thoughtless = false;
  #who: string;
  #account = 0;

  constructor(private address: string, private model: string, about: string, abilities: readonly Ability[], private net: Net) {
    this.#said = [{ role: 'system', content: about }];
    this.#tools = abilities.map(({ name, description, input }) => ({ type: 'function', function: { name, description, parameters: plain(input) } }));
    this.#who = new URL(address).host;
  }

  use(account: number, model: string): void {
    if (account === this.#account && model === this.model) return;
    this.#account = account; this.model = model;
    this.#blind = this.#thoughtless = false;
    // Another model cannot use what this one thought.
    this.#said = this.#said.map(({ reasoning_content: _, reasoning_details: __, ...message }) => message as Message);
  }

  async say(what: readonly Said[], signal: AbortSignal, waiting?: (why: string) => void): Promise<Turn> {
    // Every call needs its result before anything else is said, and a result can only hold words.
    for (const s of what) if ('answers' in s) this.#said.push({ role: 'tool', tool_call_id: s.answers, content: s.failed ? `This failed: ${s.text}` : s.text });
    const pictures = what.flatMap((s) => ('answers' in s ? s.pictures ?? [] : []));
    if (pictures.length) this.#said.push({ role: 'user', content: [{ type: 'text', text: 'The pictures that you took:' }, ...pictures.flatMap(({ of, data }): Bit[] => [{ type: 'text', text: of }, { type: 'image_url', image_url: { url: data } }])] });
    for (const s of what) if (!('answers' in s)) this.#said.push({ role: 'user', content: s.text });

    const { message, finish, calls, ...spent } = await this.#answer(signal, waiting);
    const text = typeof message.content === 'string' ? message.content : (message.content ?? []).map((b) => (b.type === 'text' ? b.text : '')).join('\n'), notes = text.trim() ? [text.trim()] : [];
    const whole = finish !== 'length' && finish !== 'content_filter';
    // What is not whole is left out of the talk, because a call in it would wait for its result for ever.
    if (whole) this.#said.push({ content: '', ...Object.fromEntries(KEPT.filter((k) => message[k] != null).map((k) => [k, message[k]])), role: 'assistant' });
    else if (finish === 'length' && notes.length) this.#said.push({ role: 'assistant', content: text });
    if (!whole) return { notes, calls: [], end: finish === 'length' ? 'too long' : 'refused', ...spent };
    return { notes, calls, end: calls.length ? 'asks' : 'done', ...spent };
  }

  async #answer(signal: AbortSignal, waiting?: (why: string) => void): Promise<{ message: Partial<Message>; finish: string; calls: Call[]; cost: number | null; tokens: number }> {
    let tokens = 0, cost: number | null = 0;
    for (let tried = 0; ;) {
      const messages = this.#blind ? this.#said.map(blinded) : this.#said;
      try {
        const { choices, usage } = await post({
          url: `${this.address}/chat/completions`, signal, net: this.net, who: this.#who, after, waiting,
          body: { model: this.model, messages, tools: this.#tools, ...(this.#thoughtless ? { reasoning_effort: 'none' } : {}) },
        }) as Answer;
        tokens += (usage?.prompt_tokens ?? 0) + (usage?.completion_tokens ?? 0);
        // Only some services say what an answer cost.
        cost = typeof usage?.cost === 'number' && cost !== null ? cost + usage.cost : null;
        const choice = choices?.[0], message = choice?.message, finish = choice?.finish_reason;
        if (!message || !finish || finish === 'error') throw new Broken();
        const whole = finish !== 'length' && finish !== 'content_filter';
        return { message, finish, calls: whole ? (message.tool_calls ?? []).map(callOf) : [], cost, tokens };
      } catch (e) {
        if (e instanceof Broken && tried++ < RETRIES) continue;
        if (e instanceof Refused && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) {
          // A model says only now what it cannot do. Two of these things can be done without.
          if (!this.#thoughtless && /reasoning_effort/.test(e.message)) { this.#thoughtless = true; continue; }
          if (!this.#blind && /image|vision|multimodal|modalit/i.test(e.message) && this.#said.some((m) => blinded(m) !== m)) { this.#blind = true; continue; }
          if (/tool|function/i.test(e.message)) throw new TalkProblem(`“${this.model}” cannot use tools, so it cannot build here. Choose another model. ${this.#who} answered: ${e.message}`, true);
        }
        throw this.#problem(e);
      }
    }
  }
  #problem(e: unknown): Error {
    if (e instanceof Refused && (e.status === 404 || codeOf(e) === 'model_not_found')) return new TalkProblem(`${this.#who} has no model “${this.model}” for this key, or the address is wrong.${e.message ? ` It answered: ${e.message}` : ''}`, true);
    return problemOf(e, this.#who);
  }
}

/** No waiting helps an account that is empty. */
const after = (e: Refused): undefined | null => (/insufficient_quota|billing|credit|per day|daily/i.test(`${codeOf(e)} ${e.message}`) ? null : undefined);
const blinded = (m: Message): Message => (Array.isArray(m.content) && m.content.some((b) => b.type === 'image_url') ? { ...m, content: BLIND } : m);
function callOf({ id, function: { name, arguments: input } }: ToolCall): Call {
  try { return { id, name, input: input?.trim() ? JSON.parse(input) as unknown : {} }; } catch { throw new Broken(); }
}

/** The names of all models of a service. */
export async function openModels(address: string, net: Net): Promise<string[]> {
  const who = new URL(address).host;
  try {
    const { data = [] } = await post({ url: `${address}/models`, signal: AbortSignal.timeout(20000), net, who }) as { data?: { id: string }[] };
    return data.map((m) => m.id).sort();
  } catch (e) { throw problemOf(e, who); }
}
