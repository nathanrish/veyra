import { parseStyle, type Style } from '@veyra/core/style';

export interface Kept { id: string; style: Style }
export interface Shelf { styles: readonly Kept[]; /** The one being looked at and tried. */ open: Kept | null; /** The one that everything new gets. */ fresh: Kept | null }

const KEY = 'veyra-styles';

/** The author's styles, in this browser and nowhere else. Without storage they last until the page closes. */
export class StyleShelf {
  #listeners = new Set<() => void>();
  state: Shelf = read();
  getState = (): Shelf => this.state;
  subscribe = (listener: () => void): (() => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };

  add(style: Style): void {
    const names = this.state.styles.map((s) => s.style.name);
    let { name } = style;
    for (let n = 2; names.includes(name); n++) name = `${style.name.slice(0, 55)} ${n}`;
    const kept = { id: crypto.randomUUID(), style: { ...style, name } };
    this.#set({ ...this.state, styles: [...this.state.styles, kept], open: kept });
  }
  open(id: string): void { this.#set({ ...this.state, open: this.state.styles.find((s) => s.id === id) ?? null }); }
  /** Changes the open style. */
  change(style: Style): void {
    const { styles, open, fresh } = this.state;
    if (!open) return;
    const next = { ...open, style };
    this.#set({ styles: styles.map((s) => (s === open ? next : s)), open: next, fresh: fresh === open ? next : fresh });
  }
  useForNew(on: boolean): void { this.#set({ ...this.state, fresh: on ? this.state.open : null }); }
  /** Deletes the open style for good. */
  remove(): void {
    const { styles, open, fresh } = this.state, left = styles.filter((s) => s !== open);
    this.#set({ styles: left, open: left[0] ?? null, fresh: fresh === open ? null : fresh });
  }

  #set(state: Shelf): void {
    this.state = state;
    const { styles, open, fresh } = state;
    try { if (styles.length) localStorage.setItem(KEY, JSON.stringify({ styles, open: open?.id, fresh: fresh?.id })); else localStorage.removeItem(KEY); } catch { /* It lasts until the page closes. */ }
    for (const listener of this.#listeners) listener();
  }
}

function read(): Shelf {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { styles?: { id: string; style: unknown }[]; open?: string; fresh?: string };
    const styles = (saved.styles ?? []).flatMap(({ id, style }) => { try { return [{ id: String(id), style: parseStyle(style) }]; } catch { return []; } });
    const by = (id?: string) => styles.find((s) => s.id === id) ?? null;
    return { styles, open: by(saved.open) ?? styles[0] ?? null, fresh: by(saved.fresh) };
  } catch { return { styles: [], open: null, fresh: null }; }
}
