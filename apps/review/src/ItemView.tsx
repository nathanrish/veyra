import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ask, said, type Comment, type CommentState, type ItemPage, type Track } from './api.ts';
import { Chip, count, go, Link, stateOf, Sure, TRACKS, useAsked, useDoing, When, type Place } from './parts.tsx';
import { FileButton, SendDialog, useDrop } from './SendDialog.tsx';
import type { Anchor } from './stage/anchor.ts';
import { ModelStage } from './stage/ModelStage.ts';
import type { Pin, Point } from './stage/stage.ts';
import { Timeline } from './Timeline.tsx';
import { useStage } from './useStage.ts';

interface Draft { anchor: Anchor; pin: Pin; picture: string | null }
/** A comment as it stands in the version on show. */
interface Placed { comment: Comment; label: number; anchor: Anchor; exact: boolean; pin: Pin | null }

/** One model or shot: look at it, say what is wrong, decide. */
export function ItemView({ place }: { place: Place }) {
  const project = place.project!, id = place.item!;
  const { data: item, problem, reload } = useAsked(() => ask<ItemPage>(`projects/${project}/items/${id}`), [project, id]);
  const doing = useDoing();
  const [file, setFile] = useState<File | null>(null);
  const over = useDrop(useCallback((f: File) => setFile(f), []));
  const wanted = item?.versions.find((v) => v.id === place.version);
  // Without a wish, a shot shows what is nearest to done.
  const track: Track = wanted?.track ?? (place.track as Track | undefined) ?? (item?.versions.some((v) => v.track === 'render') ? 'render' : '3d');
  const versions = item?.versions.filter((v) => v.track === track) ?? [];
  const version = wanted ?? versions[0] ?? null;
  const { holder, stage, problem: broken, drawn } = useStage(project, version);

  const comments = useMemo(() => (item?.comments ?? []).filter((c) => c.track === track), [item, track]);
  const placed = useMemo<Placed[]>(() => comments.map((comment, i) => ({ comment, label: i + 1 })).filter(({ comment }) => version && comment.number <= version.number).map((p) => {
    const from = p.comment.places.filter((at) => at.number <= version!.number).at(-1)!, exact = from.number === version!.number;
    return { ...p, anchor: from.anchor, exact, pin: stage ? stage.find(from.anchor, exact) : null };
  }), [comments, stage, version?.id]);
  const waiting = placed.filter((p) => p.comment.state !== 'accepted'), accepted = placed.filter((p) => p.comment.state === 'accepted');
  const later = comments.length - placed.length;

  const [chosen, setChosen] = useState<string | null>(null);
  /** What the next press in the picture is for: a new comment, or a new place for an old one. */
  const [pointing, setPointing] = useState<'new' | Comment | null>(null);
  const [aim, setAim] = useState<Point | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null), [text, setText] = useState('');
  const pins = useRef<HTMLDivElement>(null), view = useRef<HTMLDivElement>(null);

  useEffect(() => { if (item) document.title = `${item.name} - Veyra review`; }, [item]);
  useEffect(() => { setDraft(null); setPointing(null); }, [version?.id]);
  useEffect(() => {
    if (stage instanceof ModelStage) stage.pointing = !!pointing;
    if (pointing) view.current?.querySelector<HTMLElement>('.aim')?.focus(); // The arrow keys move the cross.
  }, [stage, pointing]);

  // Pins follow every picture that is drawn, without asking React each time.
  const all = [...waiting.filter((p) => p.pin && !(pointing instanceof Object && pointing.id === p.comment.id)).map((p) => ({ key: p.comment.id, pin: p.pin!, label: String(p.label) })), ...(draft ? [{ key: 'draft', pin: draft.pin, label: '+' }] : [])];
  useEffect(() => {
    if (!stage) return;
    let resting = 0;
    const put = () => {
      clearTimeout(resting);
      const elements = pins.current?.children ?? [];
      all.forEach(({ pin }, i) => {
        const element = elements[i] as HTMLElement | undefined, at = stage.point(pin);
        if (!element) return;
        element.hidden = !at || (track === 'render' && pin.frame !== stage.frame);
        if (at) element.style.transform = `translate(${at.x}px, ${at.y}px)`;
      });
      if (stage instanceof ModelStage && !stage.playing) resting = window.setTimeout(() => all.forEach(({ pin }, i) => (elements[i] as HTMLElement | undefined)?.classList.toggle('behind', stage.covered(pin))), 150);
    };
    drawn.current = put;
    put();
    return () => { clearTimeout(resting); drawn.current = () => {}; };
  });

  const recall = (p: Placed) => { setChosen(p.comment.id); stage?.recall(p.anchor); };
  // A link can lead to one comment.
  const asked = useRef(place.comment);
  useEffect(() => { const p = stage && placed.find((p) => p.comment.id === asked.current); if (p) { asked.current = undefined; recall(p); } }, [stage, placed]);

  const act = (work: () => Promise<unknown>) => doing.run(async () => { await work(); await reload(); });
  const point = (what: 'new' | Comment | null) => {
    stage?.pause(); setDraft(null); setPointing(what); setAim(null);
  };
  const press = (at: Point) => {
    const anchor = stage?.pick(at);
    if (!stage || !version || !anchor) { doing.setProblem(track === '3d' ? 'There is nothing at that spot. Press on the model.' : 'That is outside the picture.'); return; }
    doing.setProblem('');
    if (pointing === 'new') { setDraft({ anchor, pin: stage.find(anchor, true), picture: stage.picture(at) }); setPointing(null); setAim(null); return; }
    const comment = pointing!;
    void act(() => ask(`projects/${project}/comments/${comment.id}/place`, 'POST', { version: version.id, anchor })).then((ok) => { if (ok) { setPointing(null); setAim(null); } });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || (e.target as HTMLElement).matches('input:not([type=range]), textarea, select')) return;
      if (e.key === 'c' && !e.ctrlKey && !e.metaKey && !pointing && stage) { e.preventDefault(); point('new'); } else if (e.key === 'Escape' && pointing) point(null);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  if (!item) return <main className="page"><Link to={{ project }}>Back to the project</Link>{problem ? <p role="alert" className="error">{said(problem)}</p> : <p className="quiet">Loading…</p>}</main>;
  const newest = versions[0]?.id === version?.id, decision = version?.decisions[0];
  const tracks = (['3d', 'render'] as const).filter((t) => t === track || item.kind === 'shot' || item.versions.some((v) => v.track === t));
  const mark = (c: Comment, state: CommentState) => act(() => ask(`projects/${project}/comments/${c.id}/state`, 'POST', { state }));
  const list = (some: Placed[]) => some.map((p) => (
    <Remark key={p.comment.id} {...p} chosen={chosen === p.comment.id} busy={doing.busy} moves={!!stage && stage.manifest.first < stage.manifest.last} onOpen={() => recall(p)} onState={(s) => mark(p.comment, s)} onPin={() => point(p.comment)} canPin={!!version && p.comment.number < version.number} />));

  return (
    <main className={`item${over ? ' over' : ''}`}>
      <header>
        <nav aria-label="Where you are"><Link to={{ project }}>{item.project.name}</Link><span aria-hidden="true">/</span><h1>{item.name}</h1></nav>
        <div className="tabs" role="group" aria-label="What to look at">{tracks.map((t) => <Link key={t} aria-current={t === track ? 'page' : undefined} to={{ project, item: id, track: t }}>{TRACKS[t]}</Link>)}</div>
        {version && <label className="version"><select aria-label="Version" value={version.id} onChange={(e) => go({ project, item: id, version: e.target.value })}>
          {versions.map((v, i) => <option key={v.id} value={v.id}>Version {v.number}{i === 0 ? ' (newest)' : ''}</option>)}</select></label>}
        <FileButton onFile={setFile}>Send a version</FileButton>
        {version && <span className="decide">
          <Chip state={stateOf({ decision: decision?.state ?? null })} />
          <button className="yes" disabled={doing.busy || decision?.state === 'approved'} onClick={() => act(() => ask(`projects/${project}/versions/${version.id}/decision`, 'POST', { state: 'approved' }))}>Approve</button>
          <button disabled={doing.busy || decision?.state === 'changes'} onClick={() => act(() => ask(`projects/${project}/versions/${version.id}/decision`, 'POST', { state: 'changes' }))}>Ask for changes</button>
        </span>}
      </header>

      <section className="look" aria-label="The picture">
        {!newest && <p className="notice">This is version {version!.number}. <Link to={{ project, item: id, version: versions[0]!.id }}>Go to the newest, version {versions[0]!.number}</Link></p>}
        <div ref={view} className="view">
          <div ref={holder} className="holder" />
          {!version && <div className="blank"><p>{track === 'render' ? 'No render yet.' : 'No 3D yet.'} Drop {track === 'render' ? <>an <code>.mp4</code>, <code>.png</code> or <code>.jpg</code></> : <>a <code>.glb</code></>} here{item.first !== null && `, for frames ${item.first} to ${item.last}`}.</p></div>}
          {version && !stage && !broken && <p className="blank" role="status">Opening version {version.number}, {(version.size / 1024 / 1024).toFixed(1)} MB…</p>}
          {broken && <p className="blank error" role="alert">{broken}</p>}
          <div ref={pins} className="pins">{all.map(({ key, pin, label }) => (
            <button key={key} className={`pin${key === chosen || key === 'draft' ? ' chosen' : ''}${pin.unsure ? ' unsure' : ''}`} aria-label={key === 'draft' ? 'Your new comment' : `Comment ${label}`} hidden
              onClick={() => { const p = placed.find((p) => p.comment.id === key); if (p) { recall(p); document.getElementById(`comment-${key}`)?.scrollIntoView({ block: 'nearest' }); } }}><b>{label}</b></button>))}</div>
          {pointing && <div className="aim" tabIndex={0} role="application" aria-label="Choose the spot. Press it, or move the cross with the arrow keys and press Enter."
            onPointerMove={(e) => { const box = e.currentTarget.getBoundingClientRect(); if (e.pointerType === 'mouse') setAim({ x: e.clientX - box.left, y: e.clientY - box.top }); }}
            onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); if (e.detail) press({ x: e.clientX - box.left, y: e.clientY - box.top }); }}
            onKeyDown={(e) => {
              const { clientWidth: w, clientHeight: h } = e.currentTarget, at = aim ?? { x: w / 2, y: h / 2 }, by = e.shiftKey ? 40 : 8;
              const to = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
              if (to) setAim({ x: Math.min(w, Math.max(0, at.x + to[0]!)), y: Math.min(h, Math.max(0, at.y + to[1]!)) }); else if (e.key === 'Enter' || e.key === ' ') press(at); else return;
              e.preventDefault(); e.stopPropagation();
            }}>
            <span className="cross" style={aim ? { left: aim.x, top: aim.y } : {}} />
            <p>{pointing === 'new' ? 'Press the spot that you mean.' : 'Press the spot where this comment belongs now.'} <button onClick={(e) => { e.stopPropagation(); point(null); }}>Cancel</button></p>
          </div>}
        </div>
        {stage && <div className="under">
          <Timeline stage={stage} marks={waiting.flatMap((p) => (p.pin ? [{ id: p.comment.id, frame: p.pin.frame, label: `Comment ${p.label}` }] : []))} />
          {stage instanceof ModelStage && <span className="row">{stage.own && <button aria-pressed={stage.through} onClick={() => { stage.through = true; }}>Shot camera</button>}<button onClick={() => stage.frameAll()}>See all of it</button></span>}
        </div>}
        <p role="status" className="sr">{stage && !stage.playing ? `Frame ${stage.frame}` : ''}</p>
      </section>

      <aside>
        {doing.problem && <p role="alert" className="error">{doing.problem}</p>}
        <section aria-label="Comments">
          <header className="part"><h2>Comments</h2>{version && stage && <button className="primary" disabled={!!pointing || !!draft} onClick={() => point('new')}>Comment</button>}</header>
          {draft && <form className="remark" onSubmit={(e) => {
            e.preventDefault();
            void act(async () => { const { id: made } = await ask<{ id: string }>(`projects/${project}/versions/${version!.id}/comments`, 'POST', { text, anchor: draft.anchor, ...(draft.picture ? { picture: draft.picture } : {}) }); setChosen(made); }).then((ok) => { if (ok) { setDraft(null); setText(''); } });
          }}>
            {draft.picture && <img src={draft.picture} alt="The view that goes with your comment" />}
            <label className="field">What is wrong here{draft.anchor.on === '3d' ? `, on ${draft.anchor.name || 'this spot'}` : ''}{stage && stage.manifest.first < stage.manifest.last && `, at frame ${draft.anchor.frame}`}?
              <textarea autoFocus required maxLength={2000} rows={3} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form!.requestSubmit(); }} /></label>
            <div className="row end"><button type="button" onClick={() => setDraft(null)}>Cancel</button><button className="primary" disabled={doing.busy}>Add comment</button></div>
          </form>}
          {!draft && !placed.length && <p className="quiet">{version ? 'None yet. Press "Comment", then the spot that you mean.' : 'They come once there is something to look at.'}</p>}
          <ul className="remarks">{list(waiting)}</ul>
          {accepted.length > 0 && <details><summary>{count(accepted.length, 'accepted comment')}</summary><ul className="remarks">{list(accepted)}</ul></details>}
          {later > 0 && <p className="quiet">{count(later, 'comment')} on newer versions</p>}
        </section>
        <Uses item={item} project={project} />
        {version && <section aria-label="This version">
          <h2>Version {version.number}</h2>
          <p>{version.note && <>{version.note}<br /></>}<span className="quiet">Sent by {version.by}, <When at={version.sentAt} />{version.manifest.sentWith && ` with ${version.manifest.sentWith}`}</span></p>
          {version.decisions.length > 0 && <ul className="history">{version.decisions.map((d) => <li key={d.at}>{d.state === 'approved' ? 'Approved' : 'Changes needed'} <span className="quiet">by {d.by}, <When at={d.at} /></span></li>)}</ul>}
        </section>}
        <section><Sure label={`Delete the ${item.kind}`} warning="Every version and comment of it is deleted for everybody." onYes={() => doing.run(async () => { await ask(`projects/${project}/items/${id}`, 'DELETE'); go({ project }); })} /></section>
      </aside>
      {file && <SendDialog project={project} file={file} item={id} items={[{ ...item, tracks: { '3d': item.versions.find((v) => v.track === '3d') ?? null, render: item.versions.find((v) => v.track === 'render') ?? null } }]} onClose={() => setFile(null)}
        onSent={(_, sent) => { setFile(null); void reload().then(() => go({ project, item: id, version: sent })); }} />}
    </main>
  );
}

function Remark({ comment: c, label, pin, exact, chosen, busy, moves, canPin, onOpen, onState, onPin }: Placed & { chosen: boolean; busy: boolean; moves: boolean; canPin: boolean; onOpen: () => void; onState: (s: CommentState) => void; onPin: () => void }) {
  return (
    <li id={`comment-${c.id}`} className={`remark ${c.state}${chosen ? ' chosen' : ''}`}>
      <button className="open" onClick={onOpen} aria-label={`Show comment ${label}`}>{c.picture ? <img src={c.picture} alt="" /> : <span className="blank" />}<b>{label}</b></button>
      <div>
        <p>{c.text}</p>
        <p className="small quiet">{c.by}, <When at={c.at} />, version {c.number}{moves && `, frame ${c.places[0]!.anchor.frame}`}</p>
        {c.state !== 'open' && <p className="small">{c.state === 'fixed' ? 'Marked fixed' : 'Accepted'} by {c.stateBy}</p>}
        {pin?.unsure && c.state !== 'accepted' && <p className="small warn">Check position</p>}
        {pin?.near && !exact && c.state !== 'accepted' && <p className="small quiet">Placed on the new shape</p>}
        <div className="row">
          {c.state === 'open' && <button disabled={busy} onClick={() => onState('fixed')}>Mark fixed</button>}
          {c.state === 'fixed' && <button disabled={busy} className="yes" onClick={() => onState('accepted')}>Accept</button>}
          {c.state !== 'open' && <button disabled={busy} onClick={() => onState('open')}>Open again</button>}
          {canPin && c.state !== 'accepted' && <button onClick={onPin}>Move the pin</button>}
        </div>
      </div>
    </li>
  );
}

/** What a model is used in, or what a shot is made of. */
function Uses({ item, project }: { item: ItemPage; project: string }) {
  if (item.kind === 'model') {
    const shots = item.others.filter((o) => o.uses.some((u) => u.item === item.id));
    if (!item.others.some((o) => o.kind === 'shot')) return null;
    const newest = item.versions.find((v) => v.track === '3d')?.number ?? 0;
    return (
      <section aria-label="Used in">
        <h2>Used in {count(shots.length, 'shot')}</h2>
        <ul className="uses">{shots.map((s) => <li key={s.id}><Link to={{ project, item: s.id }}>{s.name}</Link>
          <span>{s.uses.filter((u) => u.item === item.id).map((u) => `v${u.number}${u.changed ? ', altered' : ''}`).join(' and ')}{s.uses.some((u) => u.item === item.id && u.number < newest) && <em> outdated</em>}</span>
          <Chip state={stateOf(s.newest.render ?? s.newest['3d'])}>{s.newest.render ? 'Render' : '3D'} {({ progress: 'in progress', review: 'in review', changes: 'needs changes', approved: 'approved' })[stateOf(s.newest.render ?? s.newest['3d'])]}</Chip></li>)}</ul>
      </section>
    );
  }
  const uses = item.others.find((o) => o.id === item.id)?.uses ?? [];
  if (!uses.length) return null;
  return (
    <section aria-label="Models in this shot">
      <h2>Models in this shot</h2>
      <ul className="uses">{uses.map((u) => {
        const model = item.others.find((o) => o.id === u.item), newest = model?.newest['3d']?.number ?? u.number;
        return <li key={`${u.item} ${u.number}`}><Link to={{ project, item: u.item }}>{model?.name}</Link><span>v{u.number}{u.changed && ', altered since'}{newest > u.number && <em> v{newest} is out</em>}</span></li>;
      })}</ul>
    </section>
  );
}
