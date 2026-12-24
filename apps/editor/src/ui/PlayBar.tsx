import { useEffect, useState } from 'react';
import { isUsingKeys } from '@veyra/player/game';
import type { EditorStore } from '../store.ts';

/** Who has the presses and the keys while the scene runs in the studio, and the way to change that. */
export function PlayBar({ store, running }: { store: EditorStore; running: 'play' | 'change' }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const look = () => setBusy(isUsingKeys(document.activeElement));
    look();
    // A field that loses the keyboard still has it while it is told so.
    const later = () => setTimeout(look);
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
    return () => { document.removeEventListener('focusin', later); document.removeEventListener('focusout', later); };
  }, []);
  const says = running === 'change' ? 'It runs on. Keys go to the studio.' : busy ? 'Keys go to the studio. Press the picture to play on.' : 'Keys go to the game.';
  return (
    <div className="banner running" role="group" aria-label="Playing here">
      <button aria-pressed={running === 'play'} onClick={() => store.setHands('play')}>Play it</button>
      <button aria-pressed={running === 'change'} onClick={() => store.setHands('change')}>Change it</button>
      <p role="status">{says}</p>
    </div>
  );
}
