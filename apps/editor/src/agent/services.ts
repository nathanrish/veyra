import type { Ability, Talk } from './talk.ts';
import { ClaudeTalk } from './claude.ts';
import { GeminiTalk, geminiModels } from './gemini.ts';
import { fetchWithKey } from './keys.ts';
import type { Form } from './keeper.ts';
import { NET, type Net } from './post.ts';
import { OpenTalk, openModels } from './open.ts';

/** Dollars for a million tokens at list price: what is sent, what is stored to be read again, what is read again, and what comes back. */
export interface Price { sent: number; stored?: number; again: number; back: number }
export interface Model { name: string; about: string; price: Price }
export interface Service {
  name: string;
  /** Who gets the requests and sends the bill. */
  maker: string;
  /** The key goes here and nowhere else. Empty where the author types it. */
  address: string;
  /** How it is spoken to. */
  form: Form;
  /** Where an author makes a key. */
  keys?: string;
  /** What an author should know before using it. */
  note?: string;
  /** Models that were chosen for this work, with their prices of December 2026. Others are typed in by name. */
  models: Readonly<Record<string, Model>>;
  talk(address: string, model: string, about: string, abilities: readonly Ability[]): Talk;
  /** The names of all models that the key may use. Not there when only the ones above work. */
  list?(address: string, net: Net): Promise<string[]>;
}

const open = { form: 'open' as const, models: {}, talk: (address: string, model: string, about: string, abilities: readonly Ability[]) => new OpenTalk(address, model, about, abilities, NET), list: openModels };

export const SERVICES = {
  claude: {
    form: 'claude', name: 'Claude', maker: 'Anthropic', address: 'https://api.anthropic.com', keys: 'https://platform.claude.com/settings/keys',
    models: {
      'claude-opus-5-6': { name: 'Claude Opus 5.6', about: 'best at building', price: { sent: 4, stored: 5, again: 0.2, back: 20 } },
      'claude-sonnet-5-6': { name: 'Claude Sonnet 5.6', about: 'half the price', price: { sent: 2, stored: 2.5, again: 0.1, back: 10 } },
    },
    talk: (_, model, about, abilities) => new ClaudeTalk(model, about, abilities, fetchWithKey),
  },
  gemini: {
    form: 'gemini', name: 'Gemini', maker: 'Google', address: 'https://generativelanguage.googleapis.com/v1beta', keys: 'https://aistudio.google.com/api-keys',
    note: 'With a key without billing, Google may use what you send to improve its products, and allows few answers a day. One request here takes many answers.',
    models: {
      'gemini-4-hydrogen': { name: 'Gemini 4 Hydrogen', about: 'fast, has a free tier', price: { sent: 1.5, again: 0.075, back: 7.5 } },
      'gemini-4-neon': { name: 'Gemini 4 Neon', about: 'stronger, needs billing', price: { sent: 3, again: 0.15, back: 15 } },
      'gemini-4-carbon': { name: 'Gemini 4 Carbon', about: 'strongest, needs billing', price: { sent: 4, again: 0.2, back: 20 } },
      // The price from January 2027 on. It is half of that until then.
      'gemini-3.8-flash': { name: 'Gemini 3.8 Flash', about: 'older, has a free tier', price: { sent: 1.5, again: 0.15, back: 7.5 } },
      'gemini-3.5-flash-lite': { name: 'Gemini 3.5 Flash-Lite', about: 'cheapest, has a free tier', price: { sent: 0.3, again: 0.03, back: 2.5 } },
    },
    talk: (address, model, about, abilities) => new GeminiTalk(address, model, about, abilities, NET), list: geminiModels,
  },
  openai: { ...open, name: 'OpenAI', maker: 'OpenAI', address: 'https://api.openai.com/v1', keys: 'https://platform.openai.com/api-keys' },
  openrouter: { ...open, name: 'OpenRouter', maker: 'OpenRouter', address: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys', note: 'One key for models of many makers. OpenRouter passes your requests on to the maker of the model.' },
  grok: { ...open, name: 'Grok', maker: 'xAI', address: 'https://api.x.ai/v1', keys: 'https://console.x.ai' },
  other: { ...open, name: 'Other, or this computer', maker: 'that service', address: '', note: 'Anything that speaks OpenAI’s chat format works, also Ollama or LM Studio on this computer. It has to allow calls from this page, and the model has to be able to use tools.' },
} satisfies Record<string, Service>;
export type ServiceName = keyof typeof SERVICES;
export const serviceOf = (name: string | null): ServiceName => (name && Object.hasOwn(SERVICES, name) ? name as ServiceName : 'claude');

/** An address as an author types it, made fit for use. Says what is wrong with it otherwise. */
export function addressOf(typed: string): { address: string } | { wrong: string } {
  let url: URL;
  try { url = new URL(typed.trim()); } catch { return { wrong: 'Write the whole address, such as http://localhost:11434/v1' }; }
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password) return { wrong: 'Leave the name and password out of the address.' };
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && here)) return { wrong: 'The address has to begin with https://, or your key could be read on its way.' };
  return { address: `${url.origin}${url.pathname}`.replace(/\/+$/, '').replace(/\/chat\/completions$/, '') };
}
