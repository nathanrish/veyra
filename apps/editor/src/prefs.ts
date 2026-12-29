/** Small choices remembered in this browser. Without storage they last until the page closes. */
type Choice = 'welcomed' | 'exact-numbers' | 'guide' | 'my-name' | 'agent-service' | 'agent-address' | `agent-model-${string}` | 'agent-most' | 'agent-most-tokens' | `model-${string}`;
const kept = new Map<string, string>();

export function recall(choice: Choice): string | null {
  try { return localStorage.getItem(`veyra-${choice}`); } catch { return kept.get(choice) ?? null; }
}
export function remember(choice: Choice, value: string): void {
  kept.set(choice, value);
  try { localStorage.setItem(`veyra-${choice}`, value); } catch { /* Kept above. */ }
}
