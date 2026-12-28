import { useEffect, useState } from 'react';
import type { Stage } from './stage/stage.ts';

/** Play, step, jump, and see where the comments are. */
export function Timeline({ stage, marks }: { stage: Stage; marks: { id: string; frame: number; label: string }[] }) {
  const { manifest: { first, last, fps }, frame, playing } = stage;
  const [typed, setTyped] = useState<string | null>(null);
  const step = (by: number) => { stage.pause(); stage.show(stage.frame + by); };
  const toggle = () => (playing ? stage.pause() : stage.play());
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      const at = e.target as HTMLElement;
      if (at.matches('input:not([type=range]), textarea, select') || (e.key === ' ' && at.matches('button, a, summary'))) return;
      if (e.key === ' ') toggle(); else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'Home') { stage.pause(); stage.show(first); } else if (e.key === 'End') { stage.pause(); stage.show(last); } else return;
      e.preventDefault();
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  });
  if (first === last) return null;
  return (
    <div className="timeline" role="group" aria-label="Time">
      <button className="plain" aria-label="Previous frame" onClick={() => step(-1)}>⏮</button>
      <button className="plain" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? '⏸' : '▶'}</button>
      <button className="plain" aria-label="Next frame" onClick={() => step(1)}>⏭</button>
      <span className="track">
        <input type="range" aria-label="Frame" min={first} max={last} step={1} value={frame} onChange={(e) => { stage.pause(); stage.show(Number(e.target.value)); }} />
        {marks.map((m) => <i key={m.id} title={m.label} style={{ left: `calc(8px + (100% - 16px) * ${(m.frame - first) / (last - first)})` }} />)}
      </span>
      <input className="frame" aria-label="Frame number" inputMode="numeric" value={typed ?? frame} onFocus={(e) => { stage.pause(); e.target.select(); }} onChange={(e) => setTyped(e.target.value)}
        onBlur={() => { if (typed?.trim() && Number.isFinite(Number(typed))) stage.show(Number(typed)); setTyped(null); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <span className="quiet">of {last}, {Number(fps.toFixed(3))} fps</span>
    </div>
  );
}
