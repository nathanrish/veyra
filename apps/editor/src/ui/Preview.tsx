import { useEffect, useRef, useState } from 'react';
import { mount, type Player } from '@veyra/player';
import { messageOf, type EditorStore } from '../store.ts';

/** Runs the real player on the current scene, exactly as a published page would. */
export function Preview({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    let player: Player | undefined;
    let closed = false;
    mount(stage.current!, store.state.scene, { loadAsset: async (file) => store.files.get(file)! }).then(
      (p) => { if (closed) p.dispose(); else { player = p; p.canvas.focus(); } },
      (e) => setError(messageOf(e)),
    );
    return () => { closed = true; player?.dispose(); };
  }, [store]);
  return (
    <dialog ref={dialog} className="preview" onClose={onClose} aria-label="Preview">
      <div ref={stage} className="stage" />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" onClick={() => dialog.current?.close()}>Back to editing</button>
    </dialog>
  );
}
