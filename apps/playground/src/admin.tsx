import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { call, explain, type Me, type Person, type Status } from './account.ts';
import './style.css';

const GROUPS: { status: Status; title: string; none: string }[] = [
  { status: 'waiting', title: 'Waiting', none: 'Nobody is waiting.' },
  { status: 'approved', title: 'Approved', none: 'Nobody yet.' },
  { status: 'declined', title: 'Declined', none: 'Nobody.' },
];
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

function Admin() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [me, setMe] = useState('');
  const [problem, setProblem] = useState('');
  const fail = (e: Error) => setProblem(e.message);
  useEffect(() => {
    call<Me>('/api/me').then((m) => { if (m.signedIn) setMe(m.login); }, fail);
    call<Person[]>('/api/people').then(setPeople, fail);
  }, []);
  const decide = (id: number, status: Status) => call<Person>('/api/people', 'POST', { id, status }).then(
    (person) => { setProblem(''); setPeople((all) => all!.map((p) => (p.id === id ? person : p))); }, fail);
  return (
    <main className="page">
      <a href="/login/">Back to your account</a>
      <h1>People</h1>
      {problem && <p className="error" role="alert">{explain(problem)}</p>}
      {people && GROUPS.map(({ status, title, none }) => {
        const group = people.filter((p) => p.status === status && p.login !== me);
        return (
          <section key={status} style={{ width: '100%' }} aria-label={title}>
            <h2>{title}</h2>
            {group.length ? (
              <ul className="people">
                {group.map((p) => (
                  <li key={p.id}>
                    <span><a href={`https://github.com/${p.login}`} target="_blank" rel="noreferrer">{p.login}</a><small>Asked {day(p.askedAt)}{p.answeredAt && `, answered ${day(p.answeredAt)}`}</small></span>
                    {status !== 'approved' && <button className="primary" aria-label={`Approve ${p.login}`} onClick={() => decide(p.id, 'approved')}>Approve</button>}
                    {status !== 'declined' && <button className="danger" aria-label={`Decline ${p.login}`} onClick={() => decide(p.id, 'declined')}>{status === 'approved' ? 'Withdraw' : 'Decline'}</button>}
                  </li>
                ))}
              </ul>
            ) : <p className="quiet">{none}</p>}
          </section>
        );
      })}
      {people && <p className="quiet">Withdrawing approval takes effect within 15 minutes.</p>}
    </main>
  );
}

createRoot(document.getElementById('app')!).render(<Admin />);
