/** The author's key for a model's maker. It lives in this page, and in the browser's storage only when the author asks for that. */
const PLACE = 'veyra-anthropic-key';
let held = '';

export function heldKey(): string {
  if (!held) try { held = localStorage.getItem(PLACE) ?? ''; } catch { /* No storage here. */ }
  return held;
}
export function holdKey(key: string, remember: boolean): void {
  held = key.trim();
  try { if (remember && held) localStorage.setItem(PLACE, held); else localStorage.removeItem(PLACE); } catch { /* Held above, until the page closes. */ }
}
export const forgetKey = (): void => holdKey('', false);
export function isRemembered(): boolean { try { return localStorage.getItem(PLACE) !== null; } catch { return false; } }
