import { useEffect, useRef, useState } from 'react';
import type { Scene } from '@veyra/core';
import { mount, type Player } from '@veyra/player';
import { PAGE_CSS, pageHtml } from '@veyra/player/site';
import { messageOf, type EditorStore } from '../store.ts';

/** Runs the real player inside the same HTML a published page has. */
export function Preview({ store, firstStop, onClose }: { store: EditorStore; firstStop: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    let player: Player | undefined;
    let closed = false;
    let scene: Scene;
    try { scene = store.toShow(); } catch (e) { return setError(messageOf(e)); }
    const page = stage.current!;
    page.innerHTML = pageHtml(scene); // Everything the author typed is escaped there.
    mount(page.querySelector<HTMLElement>('.veyra-scene')!, scene, { scroller: page.parentElement!, firstStop, loadAsset: async (file) => store.files.get(file)! }).then(
      (p) => { if (closed) p.dispose(); else { player = p; p.focus(); } },
      (e) => setError(messageOf(e)),
    );
    return () => { closed = true; player?.dispose(); };
  }, [store, firstStop]);
  return (
    <dialog ref={dialog} className="preview" onClose={onClose} aria-label="Preview">
      <style>{PAGE_CSS}</style>
      <div className="stage" style={{ background: store.finished.background }}><div ref={stage} className="veyra-page" /></div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" onClick={() => dialog.current?.close()}>Back to editing</button>
    </dialog>
  );
}
