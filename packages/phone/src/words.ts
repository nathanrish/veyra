import type { Turn } from '@veyra/core/take';

/** What a phone and a computer say to each other once they are joined. */

export interface Move { /** The phone's own clock, in seconds. */ t: number; position: [number, number, number]; turn: Turn }
/** How a phone moves the camera: it follows its place in the room, only turns it, or is dragged with a finger. */
export type Way = 'walks' | 'turns' | 'drags';

/** All that a phone can say, besides where it is. Nothing here reads or changes a project. */
export type FromPhone = { say: 'way'; way: Way } | { say: 'press' } | { say: 'here'; /** The computer's own time, sent straight back. */ at?: number } | { say: 'bye' };
export type FromComputer =
  /** Where to join again if the connection drops. */
  | { say: 'again'; code: string }
  | { say: 'here'; at: number }
  | { say: 'now'; filming: boolean; takes: number };

const NUMBERS = 8;
export function packed({ t, position, turn }: Move): ArrayBuffer { return new Float64Array([t, ...position, ...turn]).buffer; }

/** Reads a movement, or gives null for anything else. */
export function moveIn(data: unknown): Move | null {
  if (!(data instanceof ArrayBuffer) || data.byteLength !== NUMBERS * 8) return null;
  const [t, x, y, z, ...turn] = new Float64Array(data) as unknown as [number, number, number, number, ...Turn];
  const size = Math.hypot(...turn);
  if (![t, x, y, z, size].every(Number.isFinite) || Math.abs(size - 1) > 0.01 || Math.hypot(x, y, z) > 1000) return null;
  return { t, position: [x, y, z], turn: turn.map((v) => v / size) as Turn };
}

const WAYS: readonly unknown[] = ['walks', 'turns', 'drags'];
/** Reads what a phone said. Whatever is not in the list above is nothing. */
export function saidByPhone(data: unknown): FromPhone | null {
  if (typeof data !== 'string' || data.length > 200) return null;
  let said: Record<string, unknown> | null;
  try { said = JSON.parse(data); } catch { return null; }
  if (said?.say === 'press' || said?.say === 'bye') return { say: said.say };
  if (said?.say === 'way' && WAYS.includes(said.way)) return { say: 'way', way: said.way as Way };
  if (said?.say === 'here') return Number.isFinite(said.at) ? { say: 'here', at: said.at as number } : { say: 'here' };
  return null;
}
