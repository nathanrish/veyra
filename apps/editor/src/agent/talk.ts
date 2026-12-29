/** All that the agent's loop knows of a model. Another maker's model is one more class with these few things. */

/** Something that the model can do. Its input is described as JSON Schema. */
export interface Ability { name: string; description: string; input: Record<string, unknown> }
export interface Picture { /** What it is of, in words. */ of: string; /** A JPEG as a data address. */ data: string }
/** What is said to the model: words, or how something that it asked for has ended. */
export type Said = { text: string } | { answers: string; text: string; failed?: boolean; pictures?: readonly Picture[] };
export interface Call { id: string; name: string; input: unknown }
export interface Turn {
  /** Remarks for the author, in order. */
  notes: string[];
  /** What it wants done. Empty unless the answer is whole. */
  calls: Call[];
  end: 'asks' | 'done' | 'too long' | 'refused';
  /** About what this answer has cost, in dollars at list price. Null when nobody said the price. */
  cost: number | null;
  /** What was sent and what came back, in tokens. */
  tokens: number;
}
export interface Talk {
  /** Says something and waits for the answer. When it fails, nothing of the answer counts, and more can be said later. */
  say(what: readonly Said[], signal: AbortSignal, waiting?: (why: string) => void): Promise<Turn>;
  /** Goes on with the same talk under another account or with another model of the same service. An account is a number, since the key itself is not known here. */
  use(account: number, model: string): void;
}
/** What went wrong with the model's maker, in words for the author. */
export class TalkProblem extends Error { constructor(message: string, /** Another key may help. */ readonly key = false) { super(message); } }
