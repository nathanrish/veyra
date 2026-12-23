import { useEffect, useState } from 'react';
import { LAST_STEP, STEP_COUNT, whatNext } from '../guide.ts';
import type { EditorState } from '../store.ts';

/** A card that leads through a first game, one thing at a time. */
export function Guide({ state, previewing, onClose, onPublish }: { state: EditorState; previewing: boolean; onClose: () => void; onPublish: () => void }) {
  const { step, prompt: { title, text, mark } } = whatNext(state);
  const [played, setPlayed] = useState(false);
  useEffect(() => { if (previewing && step === LAST_STEP) setPlayed(true); }, [previewing, step]);
  useEffect(() => {
    // On a phone the control can be further down the page.
    const control = mark && document.querySelector(mark);
    if (!control) return;
    const { top, bottom } = control.getBoundingClientRect();
    if (top < 0 || bottom > innerHeight * 0.8) control.scrollIntoView({ block: 'center' });
  }, [mark]);
  const finished = played && step === LAST_STEP && !previewing;
  return (
    <aside className="guide" aria-label="Your first game">
      {mark && !finished && <style>{`${mark} { animation: marked 1.6s ease-in-out infinite; box-shadow: inset 0 0 0 2px var(--mark) }`}</style>}
      <div role="status">
        <small>{finished ? 'Done' : `Step ${step + 1} of ${STEP_COUNT}`}</small>
        <h2>{finished ? 'You made a game' : title}</h2>
        <p>{finished ? 'Everything in it can still be changed. Add more to find, put things in the way, or publish it and send someone the link.' : text}</p>
      </div>
      <progress aria-label="Steps done" max={STEP_COUNT} value={finished ? STEP_COUNT : step} />
      <div className="row">
        {finished && <button className="primary" onClick={() => { onClose(); onPublish(); }}>Publish it</button>}
        <button onClick={onClose}>{finished ? 'Keep building' : 'Close the guide'}</button>
      </div>
    </aside>
  );
}
