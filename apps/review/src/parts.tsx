import { useCallback, useEffect, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react';
import { said, type Decision, type Item, type Track } from './api.ts';

/** The page is told where it is by its address: project, item, track, version, or a sequence to play. */
export type Place = Partial<Record<'project' | 'item' | 'track' | 'version' | 'cut' | 'comment', string>>;
export const address = (place: Place): string => {
  const query = new URLSearchParams(Object.entries(place).filter(([, v]) => v) as [string, string][]).toString().replaceAll('+', '%20');
  return `/review/${query && `?${query}`}`;
};
export const here = (): Place => Object.fromEntries(new URLSearchParams(location.search)) as Place;
export function go(place: Place, replace = false): void {
  history[replace ? 'replaceState' : 'pushState'](null, '', address(place));
  dispatchEvent(new PopStateEvent('popstate'));
}
/** An ordinary link, that does not load the page again. */
export function Link({ to, ...rest }: { to: Place } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...rest} href={address(to)} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); scrollTo(0, 0); }} />;
}

/** Something from the service, asked again whenever somebody comes back to the page. */
export function useAsked<T>(asking: () => Promise<T>, on: unknown[]) {
  const [state, setState] = useState<{ data: T | null; problem: unknown }>({ data: null, problem: null });
  const turn = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    try { const data = await asking(); if (mine === turn.current) setState({ data, problem: null }); } catch (problem) { if (mine === turn.current) setState((s) => ({ ...s, problem })); }
  }, on);
  useEffect(() => {
    setState({ data: null, problem: null });
    void reload();
    const again = () => { if (document.visibilityState === 'visible') void reload(); };
    document.addEventListener('visibilitychange', again);
    return () => { turn.current++; document.removeEventListener('visibilitychange', again); };
  }, [reload]);
  return { ...state, reload };
}

/** Runs something that can go wrong, one at a time, and keeps what went wrong to be read. */
export function useDoing() {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true); setProblem('');
    try { await work(); return true; } catch (e) { setProblem(said(e)); return false; } finally { setBusy(false); }
  };
  return { busy, problem, setProblem, run };
}

export type State = 'progress' | 'review' | Decision;
export const STATES: Record<State, string> = { progress: 'In progress', review: 'In review', changes: 'Changes needed', approved: 'Approved' };
export const stateOf = (newest: { decision: Decision | null } | null): State => (newest ? newest.decision ?? 'review' : 'progress');
export const Chip = ({ state, children }: { state: State; children?: ReactNode }) => <span className={`chip ${state}`}>{children ?? STATES[state]}</span>;
export const TRACKS: Record<Track, string> = { '3d': '3D', render: 'Render' };
/** A shot is done when its render is. A model has nothing beyond its 3D, unless someone sent a picture of it. */
export const finished = ({ kind, tracks }: Pick<Item, 'kind' | 'tracks'>): boolean => tracks[kind === 'shot' ? 'render' : '3d']?.decision === 'approved';

const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function When({ at }: { at: string }) {
  const minutes = (new Date(at).getTime() - Date.now()) / 60_000;
  const text = minutes > -1 ? 'just now' : minutes > -60 ? ago.format(Math.round(minutes), 'minute') : minutes > -1440 ? ago.format(Math.round(minutes / 60), 'hour') : new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' });
  return <time dateTime={at} title={new Date(at).toLocaleString()}>{text}</time>;
}
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A window over the page, closed by Escape. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onKeyDown={(e) => e.stopPropagation()}>
      <header><h2>{title}</h2><button className="plain" aria-label="Close" onClick={() => ref.current?.close()}>✕</button></header>
      {children}
    </dialog>
  );
}
/** Deleting asks once more, in place. */
export function Sure({ label, warning, onYes }: { label: string; warning: string; onYes: () => void }) {
  const [asked, setAsked] = useState(false);
  return asked
    ? <span className="sure" role="group" aria-label={warning}><span>{warning}</span><button className="danger" autoFocus onClick={() => { setAsked(false); onYes(); }}>Yes, {label.toLowerCase()}</button><button onClick={() => setAsked(false)}>Keep it</button></span>
    : <button className="danger" onClick={() => setAsked(true)}>{label}</button>;
}
