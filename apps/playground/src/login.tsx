import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { call, explain, type Me } from './account.ts';
import './style.css';

const TITLES = { waiting: 'You are on the list', approved: 'The studio is open to you', declined: 'The studio is not open to you' };
const TEXTS = {
  waiting: 'Someone has to approve you before the studio opens. Come back to this page to see whether they have. The playground is open meanwhile.',
  approved: 'Import models, animate them on a timeline and publish your own pages.',
  declined: 'The person who runs this site has not approved your account. The playground is still open to you.',
};

function Login() {
  const [me, setMe] = useState<Me | null>(null);
  const [problem, setProblem] = useState(() => new URLSearchParams(location.search).get('problem') ?? '');
  const [sure, setSure] = useState(false);
  const refresh = () => call<Me>('/api/me').then(setMe, (e: Error) => setProblem(e.message));
  useEffect(() => { void refresh(); }, []);
  const leave = (path: string, method: string) => call(path, method).then(() => { setSure(false); setProblem(''); return refresh(); }).catch((e: Error) => setProblem(e.message));
  return (
    <main className="page">
      <a href="/">Back to the playground</a>
      <h1>{me?.signedIn ? TITLES[me.status] : 'Sign in to Veyra'}</h1>
      {problem && <p className="error" role="alert">{explain(problem)}</p>}
      {me?.signedIn ? <>
        <p>{TEXTS[me.status]}</p>
        <div className="row">
          {me.status === 'approved' && <a className="button primary" href="/studio/">Open the studio</a>}
          {me.status === 'approved' && <a className="button" href="/review/">Open the review</a>}
          {me.admin && <a className="button" href="/admin/">Approve people</a>}
          <button onClick={() => leave('/api/auth/out', 'POST')}>Sign out</button>
        </div>
        <div className="stored">
          <p className="quiet">You are signed in as {me.login}. Veyra stores your GitHub name and number, whether you are approved, and when you asked and were answered. While you join a phone to film with, it also keeps the network addresses the two need, for a few minutes. In the review, it keeps what you send, write and decide, and which projects you are in. Nothing else.</p>
          {sure ? (
            <div className="row">
              <button className="danger" onClick={() => leave('/api/me', 'DELETE')}>Delete it for good</button>
              <button onClick={() => setSure(false)}>Keep it</button>
            </div>
          ) : <button className="danger" onClick={() => setSure(true)}>Delete my account</button>}
        </div>
      </> : <>
        <p>The studio is where you import models, animate them and publish your own pages. Sign in to ask for it. The playground needs no account.</p>
        {(me || problem) && problem !== 'setup' && <a className="button primary" href="/api/auth/start">Sign in with GitHub</a>}
        <p className="quiet stored">GitHub tells Veyra your user name and nothing private. Veyra stores that name, your GitHub number, whether you are approved, and when you asked and were answered. If you use the review, it also stores what you send, write and decide there. You can delete it here at any time.</p>
      </>}
    </main>
  );
}

createRoot(document.getElementById('app')!).render(<Login />);
