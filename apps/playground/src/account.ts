export type Status = 'waiting' | 'approved' | 'declined';
export type Me = { signedIn: false } | { signedIn: true; login: string; status: Status; admin: boolean };
export interface Person { id: number; login: string; status: Status; askedAt: string; answeredAt: string | null }

/** Calls the sign-in service. The error's message is one of the problems below. */
export async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (!response?.ok || !data) throw new Error(data?.problem ?? 'unavailable');
  return data as T;
}

export const PROBLEMS: Record<string, string> = {
  setup: 'Signing in is not set up on this site yet. The playground works without it.',
  unavailable: 'Signing in is not working right now. Try again in a few minutes. The playground works without it.',
  expired: 'That sign-in took too long or was already used. Please try again.',
  cancelled: 'You did not finish signing in. You can try again.',
  admin: 'Only the person who runs this site can open this page.',
};
export const explain = (problem: string): string => PROBLEMS[problem] ?? PROBLEMS.unavailable!;
