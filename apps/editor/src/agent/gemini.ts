import { Broken, plain, post, problemOf, Refused, type Net } from './post.ts';
import { SERVICES } from './services.ts';
import { TalkProblem, type Ability, type Call, type Said, type Talk, type Turn } from './talk.ts';

interface Part { text?: string; thought?: boolean; thoughtSignature?: string; functionCall?: { id?: string; name: string; args?: unknown }; [more: string]: unknown }
interface Content { role: 'user' | 'model'; parts: Part[] }
interface Answer {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}
interface Detail { '@type'?: string; reason?: string; retryDelay?: string; violations?: { quotaId?: string }[] }

const WHO = 'Google';
/** An answer that arrives broken is asked for again this often. */
const RETRIES = 2;
const CUT = ['MAX_TOKENS', 'CONTINUATION'];
/** The model tried to call an action and did not manage to. Asked again, it mostly does. */
const BROKEN = ['MALFORMED_FUNCTION_CALL', 'UNEXPECTED_TOOL_CALL', 'TOO_MANY_TOOL_CALLS', 'MALFORMED_RESPONSE', 'FINISH_REASON_UNSPECIFIED'];

/** A talk with Gemini, from the author's browser. The key is put in on the way. What was said is only ever added to. */
export class GeminiTalk implements Talk {
  #said: Content[] = [];
  /** The calls that wait for their results, as the model made them. */
  #asked = new Map<string, { id?: string; name: string }>();
  #count = 0;
  #account = 0;
  #tools: unknown[];

  constructor(private address: string, private model: string, private about: string, abilities: readonly Ability[], private net: Net) {
    this.#tools = [{ functionDeclarations: abilities.map(({ name, description, input }) => ({ name, description, parametersJsonSchema: plain(input) })) }];
  }

  use(account: number, model: string): void {
    if (account === this.#account && model === this.model) return;
    this.#account = account; this.model = model;
    // What a model thought is signed. Google asks for it only within one request, and another model may not read it.
    this.#said = this.#said.map((c) => ({ ...c, parts: c.parts.map(({ thoughtSignature: _, ...part }) => part) }));
  }

  async say(what: readonly Said[], signal: AbortSignal, waiting?: (why: string) => void): Promise<Turn> {
    const results = what.flatMap((s) => ('answers' in s ? [this.#result(s)] : [])), words = what.flatMap((s) => ('answers' in s ? [] : [{ text: s.text }]));
    // Results have to follow their calls directly, and with nothing else among them.
    if (results.length) this.#said.push({ role: 'user', parts: results });
    if (words.length) this.#said.push({ role: 'user', parts: words });
    const { parts, finish, ...spent } = await this.#answer(signal, waiting);
    const notes = parts.filter((p) => p.text && !p.thought).map((p) => p.text!.trim()).filter(Boolean);
    const whole = finish === 'STOP';
    // What is not whole is left out of the talk, because a call in it would wait for its result for ever.
    if (whole && parts.length) this.#said.push({ role: 'model', parts });
    else if (CUT.includes(finish) && notes.length) this.#said.push({ role: 'model', parts: [{ text: notes.join('\n') }] });
    if (!whole) return { notes, calls: [], end: CUT.includes(finish) ? 'too long' : 'refused', ...spent };
    const calls = parts.flatMap(({ functionCall: f }): Call[] => {
      if (!f) return [];
      const id = `call-${++this.#count}`;
      this.#asked.set(id, { name: f.name, ...(f.id ? { id: f.id } : {}) });
      return [{ id, name: f.name, input: f.args ?? {} }];
    });
    return { notes, calls, end: calls.length ? 'asks' : 'done', ...spent };
  }

  /** Pictures go beside the words and are named by their order. Google's way to refer to them by name fails for some, so it is not used. */
  #result({ answers, text, failed, pictures = [] }: Extract<Said, { answers: string }>): Part {
    const call = this.#asked.get(answers);
    this.#asked.delete(answers);
    return { functionResponse: {
      ...call, response: { [failed ? 'error' : 'output']: text, ...(pictures.length ? { pictures: pictures.map(({ of }, i) => `${i + 1}. ${of}`) } : {}) },
      ...(pictures.length ? { parts: pictures.map(({ data }) => ({ inlineData: { mimeType: 'image/jpeg', data: data.slice(data.indexOf(',') + 1) } })) } : {}),
    } };
  }

  async #answer(signal: AbortSignal, waiting?: (why: string) => void): Promise<{ parts: Part[]; finish: string; cost: number | null; tokens: number }> {
    let tokens = 0, cost: number | null = 0;
    for (let tried = 0; ; tried++) {
      try {
        const { candidates, promptFeedback, usageMetadata: used = {} } = await post({
          url: `${this.address}/models/${encodeURIComponent(this.model)}:generateContent`, signal, net: this.net, who: WHO, after, waiting,
          body: { systemInstruction: { parts: [{ text: this.about }] }, tools: this.#tools, contents: this.#said, generationConfig: { maxOutputTokens: 32000 } },
        }) as Answer;
        const sent = used.promptTokenCount ?? 0, again = used.cachedContentTokenCount ?? 0, back = (used.candidatesTokenCount ?? 0) + (used.thoughtsTokenCount ?? 0);
        const price = (SERVICES.gemini.models as Record<string, { price: { sent: number; again: number; back: number } }>)[this.model]?.price;
        tokens += sent + back;
        cost = price && cost !== null ? cost + ((sent - again) * price.sent + again * price.again + back * price.back) / 1e6 : null;
        const answer = candidates?.[0], parts = answer?.content?.parts ?? [];
        if (!answer && promptFeedback?.blockReason) return { parts: [], finish: 'SAFETY', cost, tokens };
        if (!answer?.finishReason || BROKEN.includes(answer.finishReason)) throw new Broken();
        // Now and then nothing comes back. If it stays that way, the model has nothing more to say.
        if (answer.finishReason === 'STOP' && !parts.some((p) => p.functionCall || p.text?.trim()) && tried < RETRIES) throw new Broken();
        return { parts, finish: answer.finishReason, cost, tokens };
      } catch (e) {
        if (e instanceof Broken && tried < RETRIES) continue;
        throw googles(e, this.model);
      }
    }
  }
}

const detailsOf = (e: Refused): Detail[] => (e.data as { error?: { details?: Detail[] } } | null)?.error?.details ?? [];
/** Keys without billing have a limit for a minute, which is worth waiting for, and one for a day, which is not. */
function after(e: Refused): number | undefined | null {
  if (detailsOf(e).some((d) => d.violations?.some((v) => /PerDay/i.test(v.quotaId ?? '')))) return null;
  const wait = detailsOf(e).map((d) => parseFloat(d.retryDelay ?? '')).find((s) => s >= 0);
  return wait === undefined ? undefined : wait + 1;
}
function googles(e: unknown, model: string): Error {
  if (e instanceof Refused) {
    if (e.status === 400 && (detailsOf(e).some((d) => d.reason === 'API_KEY_INVALID') || /API key/i.test(e.message))) return new TalkProblem('Google does not accept this key. Check it in Google AI Studio, or use another one.', true);
    if (e.status === 429 && after(e) === null) return new TalkProblem(`Your key has used up what Google allows for ${model} in a day. Choose another model, turn on billing in Google AI Studio, or go on tomorrow.`, true);
    if (e.status === 404) return new TalkProblem(`Google has no model “${model}” for this key. Choose another one.`, true);
  }
  return problemOf(e, WHO);
}

/** The names of the models that can hold a talk. */
export async function geminiModels(address: string, net: Net): Promise<string[]> {
  try {
    const { models = [] } = await post({ url: `${address}/models?pageSize=1000`, signal: AbortSignal.timeout(20000), net, who: WHO }) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    return models.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace('models/', '')).sort();
  } catch (e) { throw googles(e, ''); }
}
