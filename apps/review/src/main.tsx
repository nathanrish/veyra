import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ask, forgetFiles, Problem, said, type Summary } from './api.ts';
import { address, count, go, here, Link, useAsked, useDoing, type Place } from './parts.tsx';
import { CutPage } from './CutPage.tsx';
import { ItemView } from './ItemView.tsx';
import { ProjectView } from './ProjectView.tsx';
import './style.css';

export type Me = { signedIn: false } | { signedIn: true; login: string; status: string };

function App() {
  const [place, setPlace] = useState<Place>(here);
  const { data: me, problem, reload } = useAsked(() => ask<Me>('/api/me'), []);
  useEffect(() => {
    const moved = () => setPlace(here());
    addEventListener('popstate', moved);
    return () => removeEventListener('popstate', moved);
  }, []);
  if (problem && !me) return <Words title="Review"><p role="alert" className="error">{said(problem)}</p></Words>;
  if (!me) return <Words title="Review"><p className="quiet">Loading…</p></Words>;
  if (!me.signedIn) return (
    <Words title="Review">
      <p>Turn models around, play shots, and pin comments to the exact spot, in the browser. Sign in to see the projects that you are in.</p>
      <a className="button primary" href={`/api/auth/start?back=${encodeURIComponent(address(place))}`}>Sign in with GitHub</a>
      <p className="quiet">GitHub tells Veyra your user name and nothing private. <a href="/">What else is Veyra?</a></p>
    </Words>
  );
  const out = async () => { await ask('/api/auth/out', 'POST'); await forgetFiles(); await reload(); };
  return place.project && place.item ? <ItemView key={`${place.project} ${place.item}`} place={place} />
    : place.project && place.cut ? <CutPage key={place.cut} project={place.project} sequence={place.cut} />
    : place.project ? <ProjectView key={place.project} id={place.project} me={me.login} />
    : <Projects me={me.login} approved={me.status === 'approved'} onOut={out} />;
}

export const Words = ({ title, children }: { title: string; children: React.ReactNode }) => <main className="words"><h1>{title}</h1>{children}</main>;

function Projects({ me, approved, onOut }: { me: string; approved: boolean; onOut: () => void }) {
  const { data, problem } = useAsked(() => ask<Summary[]>('projects'), []);
  const [name, setName] = useState('');
  const doing = useDoing();
  useEffect(() => { document.title = 'Review - Veyra'; }, []);
  return (
    <main className="page">
      <header className="top"><h1>Projects</h1><span className="quiet">{me}</span><button onClick={onOut}>Sign out</button></header>
      {!!problem && !(problem instanceof Problem && data) && <p role="alert" className="error">{said(problem)}</p>}
      {data && <ul className="rows">
        {data.map((p) => <li key={p.id}><Link to={{ project: p.id }}><strong>{p.name}</strong><span className="quiet">{[p.models && count(p.models, 'model'), p.shots && count(p.shots, 'shot')].filter(Boolean).join(', ') || 'Empty'}</span></Link></li>)}
      </ul>}
      {data?.length === 0 && <p className="quiet">You are in no project yet. {approved ? 'Start one below, and fill it with samples to look around.' : `Ask whoever made the project to add ${me} to it.`}</p>}
      {approved && <form className="row" onSubmit={(e) => { e.preventDefault(); void doing.run(async () => { const { id } = await ask<{ id: string }>('projects', 'POST', { name }); go({ project: id }); }); }}>
        <label className="field">New project<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder="Name" /></label>
        <button className="primary" disabled={doing.busy}>Start</button>
      </form>}
      {doing.problem && <p role="alert" className="error">{doing.problem}</p>}
    </main>
  );
}

createRoot(document.getElementById('app')!).render(<App />);
