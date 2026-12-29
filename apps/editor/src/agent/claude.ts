import Anthropic from '@anthropic-ai/sdk';
import type { Ability, Said, Talk, Turn } from './talk.ts';
import { TalkProblem } from './talk.ts';

type Message = Anthropic.Beta.BetaMessage;
type Block = Anthropic.Beta.BetaContentBlockParam;
type Param = { role: 'user' | 'assistant'; content: string | Block[] };

/** Dollars for a million tokens at list price, December 2026: what is sent, what is stored and read again, and what comes back. */
export const MODELS = {
  'claude-opus-5-6': { name: 'Claude Opus 5.6', about: 'Best at building', sent: 4, stored: 5, again: 0.2, back: 20 },
  'claude-sonnet-5-6': { name: 'Claude Sonnet 5.6', about: 'Half the price', sent: 2, stored: 2.5, again: 0.1, back: 10 },
} as const;
export type ModelName = keyof typeof MODELS;

const BETAS = ['server-side-fallback-2026-07-01', 'thinking-display-updates-2026-08-18'];
/** An answer that arrives broken is asked for again this often. */
const RETRIES = 2;

/** A talk with Claude, from the author's browser and with the author's key. What was said is only ever added to. */
export class ClaudeTalk implements Talk {
  #client: Anthropic;
  #said: Param[] = [];
  #tools: Anthropic.Beta.BetaToolUnion[];

  constructor(private key: string, private model: ModelName, private about: string, abilities: readonly Ability[], private net?: typeof fetch) {
    this.#client = this.#open();
    this.#tools = abilities.map(({ name, description, input }) => ({ name, description, input_schema: input as Anthropic.Beta.BetaTool.InputSchema, eager_input_streaming: true }));
  }

  #open(): Anthropic {
    // The key belongs to whoever sits in front of this browser, so it is no secret from them.
    return new Anthropic({ apiKey: this.key, authToken: null, baseURL: 'https://api.anthropic.com', dangerouslyAllowBrowser: true, maxRetries: 2, ...(this.net ? { fetch: this.net } : {}) });
  }
  /** Goes on with the same talk under another key or with another model. */
  use(key: string, model: ModelName): void {
    this.model = model;
    if (key === this.key) return;
    this.key = key;
    this.#client = this.#open();
    // What the model thought is sealed for the account that it was thought in.
    this.#said = this.#said.map((m) => (typeof m.content === 'string' ? m : { ...m, content: m.content.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking') })).filter((m) => m.content.length);
  }

  async say(what: readonly Said[], signal: AbortSignal): Promise<Turn> {
    // Results have to come first. If the last thing said got no answer, this goes on from it.
    this.#said.push({ role: 'user', content: [...what].sort((a, b) => Number('answers' in b) - Number('answers' in a)).map(block) });
    const { message, cost } = await this.#answer(signal);
    const notes = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : b.type === 'thinking' ? [b.thinking] : [])).map((t) => t.trim()).filter(Boolean);
    const calls = message.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input as unknown }] : []));
    const whole = message.stop_reason === 'tool_use' || message.stop_reason === 'end_turn' || message.stop_reason === 'stop_sequence';
    // What is not whole is left out of the talk, because a call in it would wait for its result for ever.
    if (whole) this.#said.push({ role: 'assistant', content: echoed(message) });
    else if (notes.length && message.stop_reason !== 'refusal') this.#said.push({ role: 'assistant', content: notes.join('\n') });
    if (message.stop_reason === 'tool_use') return { notes, calls, end: 'asks', cost };
    return { notes, calls: [], end: whole ? 'done' : message.stop_reason === 'refusal' ? 'refused' : 'too long', cost };
  }

  async #answer(signal: AbortSignal): Promise<{ message: Message; cost: number }> {
    for (let tried = 0; ; tried++) {
      try {
        const message = await this.#client.beta.messages.stream({
          model: this.model, max_tokens: 32000, betas: BETAS, fallbacks: 'default', cache_control: { type: 'ephemeral' },
          thinking: { type: 'adaptive', display: 'updates' }, output_config: { effort: 'medium' },
          system: this.about, tools: this.#tools, messages: this.#said,
        }, { signal }).finalMessage();
        return { message, cost: costOf(message, this.model) };
      } catch (e) {
        if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
        // Not an answer of the maker's, but one that broke on its way.
        if (!(e instanceof Anthropic.APIError) && e instanceof Anthropic.AnthropicError && tried < RETRIES) continue;
        throw problemOf(e);
      }
    }
  }
}

function block(said: Said): Block {
  if (!('answers' in said)) return { type: 'text', text: said.text };
  const pictures = (said.pictures ?? []).flatMap(({ of, data }) => [
    { type: 'text' as const, text: of },
    { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: data.slice(data.indexOf(',') + 1) } },
  ]);
  return { type: 'tool_result', tool_use_id: said.answers, ...(said.failed ? { is_error: true } : {}), content: [{ type: 'text', text: said.text }, ...pictures] };
}

/** An answer as it has to be sent back. When another model stepped in half-way, what the first one thought and began does not count. */
function echoed({ content }: Message): Block[] {
  const last = content.map((b) => b.type).lastIndexOf('fallback');
  return content.filter((b, i) => i >= last || b.type === 'text' || b.type === 'fallback') as Block[];
}

function costOf({ usage }: Message, model: ModelName): number {
  const { sent, stored, again, back } = MODELS[model];
  return (usage.input_tokens * sent + (usage.cache_creation_input_tokens ?? 0) * stored + (usage.cache_read_input_tokens ?? 0) * again + usage.output_tokens * back) / 1e6;
}

function problemOf(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new TalkProblem('Anthropic does not accept this key. Check it in the Claude Console, or use another one.', true);
  if (e instanceof Anthropic.PermissionDeniedError) return new TalkProblem('This key may not use this model. Choose the other model, or another key.', true);
  if (e instanceof Anthropic.RateLimitError) return new TalkProblem('Your account has reached its limit of requests for now. Wait a minute, then go on.');
  if (e instanceof Anthropic.APIConnectionError) return new TalkProblem('Anthropic could not be reached. Check the connection, then go on.');
  if (e instanceof Anthropic.APIError) {
    const words = (e.error as { error?: { message?: string } } | undefined)?.error?.message ?? '';
    if (/credit balance|billing/i.test(words)) return new TalkProblem('Your Anthropic account has no credit left. Add some in the Claude Console, then go on.');
    if ((e.status ?? 0) >= 500) return new TalkProblem('Anthropic is too busy or has a fault right now. Go on in a moment.');
    return new TalkProblem(`Anthropic answered: ${words || `error ${e.status ?? ''}`}`);
  }
  return new TalkProblem('The answer broke off. Go on to ask again.');
}
