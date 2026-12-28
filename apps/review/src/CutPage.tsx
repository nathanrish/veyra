import { useEffect, useRef, useState } from 'react';
import { ask, said, type Item, type Project } from './api.ts';
import { Link, TRACKS, useAsked } from './parts.tsx';
import { RenderStage } from './stage/RenderStage.ts';
import type { Stage } from './stage/stage.ts';
import { openStage } from './useStage.ts';

const LENGTH = 48; // Of a shot that nobody has said anything about.
interface Piece { shot: Item; track: 'render' | '3d' | null; first: number; last: number; fps: number }

/** What stands for a shot in the cut: the render, or else the 3D, or else as much empty time. */
export function pieceOf(shot: Item, fps: number): Piece {
  const track = shot.tracks.render ? 'render' : shot.tracks['3d'] ? '3d' : null, manifest = track && shot.tracks[track]!.manifest;
  // A single picture is held for as long as the shot is.
  if (manifest && manifest.last > manifest.first) return { shot, track, first: manifest.first, last: manifest.last, fps: manifest.fps };
  const first = shot.first ?? 1;
  return { shot, track, first, last: shot.last !== null && shot.last > first ? shot.last : first + LENGTH - 1, fps: shot.tracks['3d']?.manifest.fps ?? fps };
}

/** Plays the shots of a sequence one after the other. */
export function CutPage({ project: id, sequence }: { project: string; sequence: string }) {
  const { data: project, problem } = useAsked(() => ask<Project>(`projects/${id}`), [id]);
  const [at, setAt] = useState(0), [playing, setPlaying] = useState(false), [frame, setFrame] = useState<number | null>(null), [wrong, setWrong] = useState('');
  const holder = useRef<HTMLDivElement>(null);
  /** The shot on show, and the next one, opened ahead so that the pause between them is short. */
  const stages = useRef(new Map<string, Promise<Stage | null>>());
  const shots = project?.items.filter((i) => i.kind === 'shot' && i.sequence === sequence) ?? [];
  const usual = shots.flatMap((s) => s.tracks['3d']?.manifest.fps ?? s.tracks.render?.manifest.fps ?? [])[0] ?? 24;
  const pieces = shots.map((s) => pieceOf(s, usual)), piece = pieces[at];
  const live = useRef({ playing, at }); live.current = { playing, at };

  const open = (p: Piece | undefined): Promise<Stage | null> => {
    const version = p?.track && p.shot.tracks[p.track];
    if (!p || !version) return Promise.resolve(null);
    if (!stages.current.has(p.shot.id)) stages.current.set(p.shot.id, openStage(id, version, { moved() {}, drawn() {} }));
    return stages.current.get(p.shot.id)!;
  };
  useEffect(() => { document.title = `${sequence} - Veyra review`; }, [sequence]);
  useEffect(() => () => { for (const s of stages.current.values()) void s.then((stage) => stage?.dispose(), () => {}); stages.current.clear(); }, []);

  useEffect(() => {
    if (!piece) return;
    let gone = false, request = 0, stage: Stage | null = null;
    // Only this shot and the next one stay open, since a browser can draw only so many.
    for (const [shot, opened] of stages.current) if (shot !== piece.shot.id && shot !== pieces[at + 1]?.shot.id) { stages.current.delete(shot); void opened.then((s) => s?.dispose(), () => {}); }
    setFrame(piece.first); setWrong('');
    open(piece).catch((e) => { setWrong(said(e)); return null; }).then((opened) => {
      if (gone) return;
      stage = opened;
      if (stage) { holder.current!.replaceChildren(stage.element); stage.show(piece.first); } else holder.current!.replaceChildren();
      if (live.current.playing) void open(pieces[at + 1]).catch(() => null);
      let from = 0, showing = piece.first;
      const turn = (now: number) => {
        if (gone) return;
        request = requestAnimationFrame(turn);
        const video = stage instanceof RenderStage && stage.isVideo ? stage : null; // It keeps its own time.
        if (!live.current.playing) { from = 0; video?.pause(); return; }
        from ||= now - ((showing - piece.first) * 1000) / piece.fps;
        if (video && !video.ended) { video.loops = false; video.play(); }
        const next = video ? (video.ended ? piece.last + 1 : video.frame) : piece.first + Math.floor(((now - from) / 1000) * piece.fps);
        if (next <= piece.last) { if (next !== showing) { showing = next; if (!video) stage?.show(next); setFrame(next); } return; }
        if (at + 1 < pieces.length) { cancelAnimationFrame(request); setAt(at + 1); return; }
        // The end. The next play begins with the first shot again.
        live.current.playing = false;
        showing = piece.first; from = 0;
        video?.pause(); stage?.show(piece.first);
        setPlaying(false); setAt(0); setFrame(piece.first);
      };
      request = requestAnimationFrame(turn);
    });
    return () => { gone = true; cancelAnimationFrame(request); };
  }, [piece?.shot.id, piece?.track && piece.shot.tracks[piece.track]?.id]);

  return (
    <main className="cut">
      <header><Link to={{ project: id }}>{project?.name ?? 'Back'}</Link><h1>{sequence}</h1></header>
      {!project && (problem ? <p role="alert" className="error">{said(problem)}</p> : <p className="quiet">Loading…</p>)}
      <div className="view"><div ref={holder} className="holder" />
        {piece && !piece.track && <div className="blank"><p>{piece.shot.name}<br /><span className="quiet">Nothing sent yet</span></p></div>}
        {wrong && <p role="alert" className="blank error">{wrong}</p>}
      </div>
      {piece && <div className="under">
        <button className="primary" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
        <p role="status"><strong>{piece.shot.name}</strong> <span className="quiet">{piece.track ? TRACKS[piece.track] : 'Empty'}, frame {frame}</span></p>
        <Link className="button" to={{ project: id, item: piece.shot.id }}>Review this shot</Link>
      </div>}
      <ol className="strip">{pieces.map((p, i) => <li key={p.shot.id} style={{ flexGrow: (p.last - p.first + 1) / p.fps }}><button aria-current={i === at ? 'true' : undefined} onClick={() => setAt(i)}>{p.shot.name}</button></li>)}</ol>
    </main>
  );
}
