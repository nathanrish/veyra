import { useCallback, useEffect, useState } from 'react';
import { ask, said, type Item, type Project, type Track } from './api.ts';
import { Chip, count, Dialog, finished, go, Link, stateOf, Sure, TRACKS, useAsked, useDoing, When } from './parts.tsx';
import { fill } from './samples.ts';
import { FileButton, SendDialog, useDrop } from './SendDialog.tsx';
import { usePictures } from './useStage.ts';

/** Everything in one project. */
export function ProjectView({ id, me }: { id: string; me: string }) {
  const { data: project, problem, reload } = useAsked(() => ask<Project>(`projects/${id}`), [id]);
  const [file, setFile] = useState<File | null>(null);
  const [open, setOpen] = useState<'people' | 'blender' | 'plan' | null>(null);
  const [filled, setFilled] = useState('');
  const doing = useDoing();
  const over = useDrop(useCallback((f: File) => setFile(f), []));
  useEffect(() => { if (project) document.title = `${project.name} - Veyra review`; }, [project]);
  usePictures(id, doing.busy ? [] : (project?.items ?? []).flatMap(({ tracks }) => { const v = tracks.render ?? tracks['3d']; return v ? [{ ...v, pictured: !!v.picture }] : []; }), reload);
  if (!project) return <main className="page"><Link to={{}}>All projects</Link>{problem ? <p role="alert" className="error">{said(problem)}</p> : <p className="quiet">Loading…</p>}</main>;
  const act = (work: () => Promise<unknown>) => doing.run(async () => { await work(); await reload(); });
  const models = project.items.filter((i) => i.kind === 'model'), shots = project.items.filter((i) => i.kind === 'shot');
  const sequences = [...new Set(shots.map((s) => s.sequence!))];
  return (
    <main className={`page wide${over ? ' over' : ''}`}>
      <Link to={{}}>All projects</Link>
      <header className="top">
        <h1>{project.name}</h1>
        <FileButton primary onFile={setFile}>Send a file</FileButton>
        <button onClick={() => setOpen('blender')}>Send from Blender</button>
        <button onClick={() => setOpen('plan')}>Plan a shot</button>
        <button onClick={() => setOpen('people')}>People ({project.members.length})</button>
      </header>
      {doing.problem && <p role="alert" className="error">{doing.problem}</p>}
      {project.items.length === 0 && (
        <section className="empty">
          <h2>Nothing here yet</h2>
          <p>Drop a <code>.glb</code> model or shot, or a render as <code>.mp4</code>, <code>.png</code> or <code>.jpg</code>, anywhere on this page. Or send it straight from Blender.</p>
          <button disabled={doing.busy} onClick={() => act(() => fill(id, (n, of) => setFilled(`Sending ${n + 1} of ${of}…`)).finally(() => setFilled('')))}>Fill it with samples</button>
          <p className="quiet" role="status">{filled || 'Two models and three shots, to look around.'}</p>
        </section>
      )}
      {sequences.map((sequence) => (
        <section key={sequence} aria-label={sequence}>
          <header className="part"><h2>{sequence}</h2><span className="quiet">{shots.filter((s) => s.sequence === sequence && finished(s)).length} of {count(shots.filter((s) => s.sequence === sequence).length, 'shot')} finished</span>
            <Link className="button" to={{ project: id, cut: sequence }}>Play the cut</Link></header>
          <ol className="cards">{shots.filter((s) => s.sequence === sequence).map((s, i, all) => (
            <Card key={s.id} project={project} item={s}>
              <span className="order">
                <button className="plain" aria-label={`Move ${s.name} earlier`} disabled={!i} onClick={() => act(() => ask(`projects/${id}/items/${s.id}`, 'POST', { move: 'up' }))}>←</button>
                <button className="plain" aria-label={`Move ${s.name} later`} disabled={i === all.length - 1} onClick={() => act(() => ask(`projects/${id}/items/${s.id}`, 'POST', { move: 'down' }))}>→</button>
              </span>
            </Card>))}</ol>
        </section>
      ))}
      {models.length > 0 && <section aria-label="Models">
        <header className="part"><h2>Models</h2></header>
        <ul className="cards">{models.map((m) => <Card key={m.id} project={project} item={m} />)}</ul>
      </section>}
      {project.mine && <footer><Sure label="Delete the project" warning="Every version and comment is deleted for everybody." onYes={() => doing.run(async () => { await ask(`projects/${id}`, 'DELETE'); go({}); })} /></footer>}
      {file && <SendDialog project={id} file={file} items={project.items} onClose={() => setFile(null)} onSent={(item, version) => { setFile(null); go({ project: id, item, version }); }} />}
      {open === 'people' && <People project={project} me={me} onClose={() => setOpen(null)} onChanged={reload} />}
      {open === 'blender' && <Blender project={project} onClose={() => setOpen(null)} onChanged={reload} />}
      {open === 'plan' && <Plan project={project} sequence={sequences.at(-1) ?? 'Shots'} onClose={() => setOpen(null)} onChanged={reload} />}
    </main>
  );
}

function Card({ project, item, children }: { project: Project; item: Item; children?: React.ReactNode }) {
  const { tracks } = item, newest = tracks.render ?? tracks['3d'];
  const shown = (Object.keys(tracks) as Track[]).filter((t) => tracks[t] || t === (item.kind === 'shot' ? 'render' : '3d'));
  // A shot can hold a model that has moved on since.
  const old = item.uses.filter((u) => { const m = project.items.find((i) => i.id === u.item)?.tracks['3d']; return m && m.number > u.number; }).length;
  return (
    <li className="card">
      <Link to={{ project: project.id, item: item.id }} aria-hidden tabIndex={-1}>
        {newest?.picture ? <img src={newest.picture} alt="" /> : <span className="blank">{newest ? 'No picture yet' : item.first !== null ? `Frames ${item.first} to ${item.last}` : 'Nothing sent yet'}</span>}
      </Link>
      <div className="row"><Link className="name" to={{ project: project.id, item: item.id }}>{item.name}</Link>{children}</div>
      <div className="row small">{shown.map((t) => <Link key={t} to={{ project: project.id, item: item.id, track: t }}><Chip state={stateOf(tracks[t])}>{TRACKS[t]}{tracks[t] ? ` v${tracks[t].number}` : ''}: {({ progress: 'in progress', review: 'in review', changes: 'changes needed', approved: 'approved' })[stateOf(tracks[t])]}</Chip></Link>)}</div>
      {(item.open > 0 || old > 0) && <p className="small quiet">{[item.open && count(item.open, 'open comment'), old && `${count(old, 'model')} outdated`].filter(Boolean).join(', ')}</p>}
    </li>
  );
}

function People({ project, me, onClose, onChanged }: { project: Project; me: string; onClose: () => void; onChanged: () => Promise<void> }) {
  const [login, setLogin] = useState('');
  const doing = useDoing();
  return (
    <Dialog title="People" onClose={onClose}>
      <p className="quiet">Everyone here can see, send, comment and decide, under their own name. They sign in with GitHub and need no other approval.</p>
      <ul className="rows tight">{project.members.map((m) => <li key={m.login}><span>{m.login}{m.login === me.toLowerCase() && ' (you)'} {!m.here && <small className="quiet">has not been here yet</small>}</span>
        <button className="danger" aria-label={`Remove ${m.login}`} onClick={() => doing.run(async () => { await ask(`projects/${project.id}/members/${m.login}`, 'DELETE'); if (m.login === me.toLowerCase()) go({}); else await onChanged(); })}>Remove</button></li>)}</ul>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void doing.run(async () => { await ask(`projects/${project.id}/members`, 'POST', { login }); setLogin(''); await onChanged(); }); }}>
        <label className="field">GitHub name<input value={login} onChange={(e) => setLogin(e.target.value)} required maxLength={40} autoCapitalize="none" spellCheck={false} /></label><button className="primary" disabled={doing.busy}>Add</button>
      </form>
      {doing.problem && <p role="alert" className="error">{doing.problem}</p>}
    </Dialog>
  );
}

function Blender({ project, onClose, onChanged }: { project: Project; onClose: () => void; onChanged: () => Promise<void> }) {
  const [line, setLine] = useState(''), [copied, setCopied] = useState(false);
  const doing = useDoing();
  const make = () => doing.run(async () => {
    const { key } = await ask<{ key: string }>(`projects/${project.id}/keys`, 'POST', { name: `Blender, ${new Date().toLocaleDateString('en', { dateStyle: 'medium' })}` });
    setLine(`${location.origin}#${key}`); setCopied(false);
    await onChanged();
  });
  return (
    <Dialog title="Send from Blender" onClose={onClose}>
      <ol className="steps">
        <li><a href={`${import.meta.env.BASE_URL}veyra-review.zip`} download>Download the add-on</a> for Blender 4.2 or later, and drag the file into Blender's window.</li>
        <li>In the 3D view, press <kbd>N</kbd> and open the Veyra tab.</li>
        <li>Make a connection line for this project, and paste it there.
          {line ? <>
            <input readOnly aria-label="Connection line" value={line} onFocus={(e) => e.target.select()} />
            <button className="primary" onClick={() => navigator.clipboard.writeText(line).then(() => setCopied(true), () => {})}>{copied ? 'Copied' : 'Copy'}</button>
            <p className="quiet">It is shown only now. Whoever has it can send to this project in your name, so do not pass it on.</p>
          </> : <button className="primary" disabled={doing.busy} onClick={make}>Make a connection line</button>}
        </li>
      </ol>
      {doing.problem && <p role="alert" className="error">{doing.problem}</p>}
      {project.keys.length > 0 && <><h3>Your connections</h3><ul className="rows tight">{project.keys.map((k) => <li key={k.id}><span>{k.name} <small className="quiet">{k.usedAt ? <>used <When at={k.usedAt} /></> : 'not used yet'}</small></span>
        <button className="danger" aria-label={`Withdraw ${k.name}`} onClick={() => doing.run(async () => { await ask(`projects/${project.id}/keys/${k.id}`, 'DELETE'); await onChanged(); })}>Withdraw</button></li>)}</ul></>}
    </Dialog>
  );
}

function Plan({ project, sequence: suggested, onClose, onChanged }: { project: Project; sequence: string; onClose: () => void; onChanged: () => Promise<void> }) {
  const [name, setName] = useState(''), [sequence, setSequence] = useState(suggested), [first, setFirst] = useState('1001'), [last, setLast] = useState('1048');
  const doing = useDoing();
  return (
    <Dialog title="Plan a shot" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void doing.run(async () => { await ask(`projects/${project.id}/items`, 'POST', { kind: 'shot', name, sequence, first: Number(first), last: Number(last) }); await onChanged(); onClose(); }); }}>
        <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="010" /></label>
        <label className="field">Sequence<input value={sequence} onChange={(e) => setSequence(e.target.value)} required maxLength={40} /></label>
        <div className="row"><label className="field">First frame<input type="number" value={first} onChange={(e) => setFirst(e.target.value)} required /></label><label className="field">Last frame<input type="number" value={last} onChange={(e) => setLast(e.target.value)} required /></label></div>
        <p className="quiet">It holds its place in the cut until something is sent under this name.</p>
        {doing.problem && <p role="alert" className="error">{doing.problem}</p>}
        <div className="row end"><button className="primary" disabled={doing.busy}>Add the shot</button></div>
      </form>
    </Dialog>
  );
}
