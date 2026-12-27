import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GUEST_COLOURS, LONGEST_NAME, nameIn, type People } from '@veyra/core/room';
import { Visit, type VisitStage } from '@veyra/phone/room';
import type { Shown, Visited } from './world.ts';
import '../style.css';
import './style.css';

type Stage = VisitStage | 'asking' | 'broken' | 'left';
const TEXTS: Partial<Record<Stage, [title: string, text: string]>> = {
  full: ['The room is full', 'Eight guests are in already. Try again when someone has left.'],
  ended: ['The room is closed', 'The link you have no longer works. Ask your friend for a new one.'],
  left: ['You left', 'The others are still there, and you can come back while the room is open.'],
  away: ['You were sent away', 'Whoever is building here has asked you to leave, and your link no longer works.'],
  unreachable: ['Your computers cannot reach each other', 'You are connected directly, and a company or guest network can prevent that. Try another network, such as your phone’s.'],
  unavailable: ['The site did not answer', 'Check your connection and open the link again.'],
  broken: ['This scene could not be shown', 'What arrived is not a scene that this page can open safely.'],
};
/** After these, coming in again can help. */
const AGAIN: readonly Stage[] = ['full', 'unreachable', 'unavailable', 'left'];

function Page() {
  const [code] = useState(() => location.hash.slice(1));
  const [stage, setStage] = useState<Stage>(code ? 'asking' : 'ended');
  const [name, setName] = useState(() => { try { return localStorage.getItem('veyra-guest-name') ?? ''; } catch { return ''; } });
  const [me, setMe] = useState(0);
  const [people, setPeople] = useState<People>({ host: 'Host', all: [] });
  const [shown, setShown] = useState<Shown>({ ending: null, paused: false, waiting: 0 });
  const picture = useRef<HTMLDivElement>(null), room = useRef<Visit | null>(null), world = useRef<Visited | null>(null);
  const leave = (stage: Stage) => { room.current?.close(); world.current?.close(); room.current = world.current = null; setStage(stage); };
  useEffect(() => {
    const go = () => room.current?.close(); // Says goodbye, so nobody waits for a page that is gone.
    addEventListener('pagehide', go);
    return () => removeEventListener('pagehide', go);
  }, []);

  const comeIn = async () => {
    try { localStorage.setItem('veyra-guest-name', name); } catch { /* Then it is asked again next time. */ }
    setStage('joining');
    const { Visited } = await import('./world.ts');
    const attempt = (work: () => void) => { try { work(); } catch (e) { console.warn('Veyra:', e); leave('broken'); } };
    const visit = new Visit({
      stage(now, guest) {
        if (now === 'joined') {
          setMe(guest!);
          world.current!.joined(guest!);
          visit.say({ say: 'hello', name: nameIn(name, '') });
        }
        world.current?.hold(now !== 'joined');
        if (now === 'joining' || now === 'joined' || now === 'lost') setStage(now); else leave(now);
      },
      said(words) { attempt(() => { world.current?.said(words); if (words.say === 'people' && world.current) setPeople(world.current.people); }); },
      piece(piece) { attempt(() => world.current?.piece(piece)); },
      code(code) { history.replaceState(null, '', `#${code}`); },
    });
    room.current = visit;
    world.current = new Visited(visit, picture.current!, setShown);
    (window as unknown as { veyraVisit: unknown }).veyraVisit = world.current; // For the browser tests.
    visit.join(location.hash.slice(1));
  };

  const text = TEXTS[stage], inside = stage === 'joined' || stage === 'lost', others = people.all.filter((p) => p.guest !== me);
  return (
    <main className="visit">
      <div ref={picture} className="visited" hidden={!inside} />
      {text ? <div className="card">
        <h1>{text[0]}</h1><p>{text[1]}</p>
        {AGAIN.includes(stage) ? <button className="primary" onClick={() => setStage('asking')}>{stage === 'left' ? 'Come in again' : 'Try again'}</button> : <a className="button" href="/">Build a scene of your own</a>}
      </div>
        : stage === 'asking' ? <form className="card" onSubmit={(e) => { e.preventDefault(); void comeIn(); }}>
          <h1>Come in and look around</h1>
          <p>A friend is building a scene in Veyra, and lets you walk around in it meanwhile.</p>
          <label>Your name<input value={name} maxLength={LONGEST_NAME} autoComplete="nickname" placeholder="As others will see it" onChange={(e) => setName(e.target.value)} /></label>
          <button className="primary">Come in</button>
          <p className="quiet">You need no account. Your computer talks to your friend’s directly, so your friend can find out your network address. Other guests cannot.</p>
        </form>
        : stage === 'joining' ? <p className="card" role="status">Coming in…</p>
        : <>
          <section className="who" aria-label="Who is here">
            <ul>
              <li><i className="host" />{people.host} <small>is building</small></li>
              {others.map(({ guest, name, away }) => <li key={guest}><i style={{ background: GUEST_COLOURS[(guest - 1) % GUEST_COLOURS.length] }} />{name}{away && <small>is joining again</small>}</li>)}
              <li><i style={{ background: GUEST_COLOURS[(me - 1) % GUEST_COLOURS.length] }} />You</li>
            </ul>
            <button onClick={() => leave('left')}>Leave</button>
          </section>
          <p className="news" role="status">{stage === 'lost' ? `The connection to ${people.host} dropped. Everything holds still until it is back.`
            : shown.paused ? `${people.host} has stopped the scene for a moment. You can still walk around.`
            : shown.waiting ? 'Grey boxes stand in for models that are still on their way.' : ''}</p>
          {shown.ending && <div className="card ending" role="status"><h2>{shown.ending.result === 'win' ? 'You won' : 'You lost'}</h2>{shown.ending.message && <p>{shown.ending.message}</p>}<p className="quiet">{people.host} can start it again.</p></div>}
        </>}
    </main>
  );
}

createRoot(document.getElementById('app')!).render(<Page />);
