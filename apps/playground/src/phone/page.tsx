import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Guest, type GuestStage, type Way } from '@veyra/phone';
import { canWalk, turn, walk, type Moving } from './motion.ts';
import '../style.css';
import './style.css';

const AGAIN = '~';
const TEXTS: Partial<Record<GuestStage, [title: string, text: string]>> = {
  refused: ['This code no longer works', 'A code works once, for five minutes. Show a new one in the studio and point your phone at it.'],
  unreachable: ['The phone cannot reach your computer', 'Put both on the same Wi-Fi, then show a new code in the studio. A guest or company network may keep them apart.'],
  unavailable: ['The site did not answer', 'Check your connection, then show a new code in the studio and point your phone at it.'],
  ended: ['Your computer is gone', 'Open "Film with your phone" in the studio again and point your phone at the new code.'],
};
const WAYS: Record<Way, string> = {
  walks: 'Walk around. The camera walks with you.', turns: 'Turn your phone to look around. Move with the thumb stick.', drags: 'Drag the picture to look around. Move with the thumb stick.',
};

function Phone() {
  const [code] = useState(() => location.hash.slice(1));
  const [stage, setStage] = useState<GuestStage>(code ? 'joining' : 'refused');
  const [now, setNow] = useState({ filming: false, takes: 0 });
  const [way, setWay] = useState<Way | null>(null);
  const [walks, setWalks] = useState<boolean | null>(null);
  const [problem, setProblem] = useState('');
  const [guest, setGuest] = useState<Guest | null>(null);
  const moving = useRef<Moving | null>(null), video = useRef<HTMLVideoElement>(null), all = useRef<HTMLDivElement>(null);
  const push = useRef<[number, number, number]>([0, 0, 0]);

  useEffect(() => {
    void canWalk().then(setWalks);
    if (!code) return;
    const guest = new Guest({
      stage(stage) {
        setStage(stage);
        if (stage === 'joined' && moving.current) guest.say({ say: 'way', way: moving.current.way }); // The computer may have been asked anew.
      },
      picture(stream) { video.current!.srcObject = stream; video.current!.play().catch(() => {}); },
      said(words) { if (words.say === 'now') setNow(words); },
      // Kept in the address, so that opening this page again joins again.
      next(code) { history.replaceState(null, '', `#${AGAIN}${code}`); },
    });
    setGuest(guest);
    void guest.join(code.replace(AGAIN, ''), code.startsWith(AGAIN));
    return () => { guest.close(); moving.current?.stop(); };
  }, [code]);
  useEffect(() => {
    if (!way) return;
    // The screen would go dark while someone looks through it.
    let lock: WakeLockSentinel | null = null;
    const hold = () => { if (!document.hidden) navigator.wakeLock?.request('screen').then((l) => { lock = l; }, () => {}); };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => { document.removeEventListener('visibilitychange', hold); void lock?.release(); };
  }, [way]);

  const start = async (walking: boolean) => {
    setProblem('');
    try {
      const send = (move: Parameters<Guest['send']>[0]) => guest!.send(move);
      moving.current = walking ? await walk(all.current!, send, () => { moving.current = null; setWay(null); }) : await turn(send);
      setWay(moving.current.way);
      guest!.say({ say: 'way', way: moving.current.way });
      void video.current!.play().catch(() => {});
    } catch {
      setWalks(false);
      setProblem('This phone could not follow its place in the room. Use the thumb stick instead.');
    }
  };
  const leave = () => { moving.current?.stop(); moving.current = null; setWay(null); guest!.close(); setStage('ended'); };

  const text = TEXTS[stage];
  const drag = useRef<{ x: number; y: number } | null>(null);
  const dragged = (e: PointerEvent) => {
    if (drag.current) moving.current?.drag(e.clientX - drag.current.x, e.clientY - drag.current.y);
    drag.current = e.buttons ? { x: e.clientX, y: e.clientY } : null;
  };
  return (
    <main ref={all} className="phone" data-filming={now.filming || undefined}>
      <video ref={video} muted playsInline autoPlay aria-label="What the camera sees" onPointerDown={dragged} onPointerMove={dragged} onPointerUp={() => { drag.current = null; }} />
      {text ? <div className="card"><h1>{text[0]}</h1><p>{text[1]}</p></div>
        : stage === 'joining' ? <p className="card" role="status">Joining your computer…</p>
        : !way ? <div className="card">
          <h1>Your phone is the camera</h1>
          <p>{walks ? 'It follows your phone through the room, so clear some space to walk. Your phone asks to use its camera for that. What it sees stays on the phone.'
            : 'Turn your phone to look around, and move with a thumb stick. This browser cannot follow your phone through the room.'}</p>
          {problem && <p className="error" role="alert">{problem}</p>}
          <button className="primary" disabled={walks === null || !guest} onClick={() => void start(walks!)}>Start</button>
          {walks && <button onClick={() => void start(false)}>Stand still and use a thumb stick</button>}
        </div>
        : <>
          <p className="status" role="status">{stage === 'lost' ? 'The connection dropped. Joining again…' : now.filming ? 'Filming' : now.takes ? `${now.takes === 1 ? 'One take' : `${now.takes} takes`} on your computer. Film another, or choose there.` : WAYS[way]}</p>
          <div className="controls">
            {way !== 'walks' ? <Stick onPush={(x, y) => { push.current = [x, y, push.current[2]]; moving.current?.push(...push.current); }} label="Move" /> : <span />}
            <button className="shutter" aria-label={now.filming ? 'Stop filming' : 'Film'} disabled={stage !== 'joined'} onClick={() => guest!.say({ say: 'press' })} />
            {way !== 'walks' ? <Stick up onPush={(_, y) => { push.current = [push.current[0], push.current[1], y]; moving.current?.push(...push.current); }} label="Up and down" /> : <span />}
          </div>
          <button className="leave" onClick={leave}>Leave</button>
        </>}
    </main>
  );
}

const KEYS: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
/** Pushed with a thumb, or with the arrow keys. It springs back when it is let go. */
function Stick({ label, up = false, onPush }: { label: string; up?: boolean; onPush: (right: number, ahead: number) => void }) {
  const [at, setAt] = useState<[number, number]>([0, 0]);
  const to = (x: number, y: number) => {
    const far = Math.max(1, Math.hypot(up ? 0 : x, y)), now: [number, number] = [up ? 0 : x / far, y / far];
    setAt(now);
    onPush(...now);
  };
  const follow = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), half = box.height / 2;
    to((e.clientX - box.left - box.width / 2) / half, -(e.clientY - box.top - half) / half);
  };
  return (
    <div className={up ? 'stick up' : 'stick'} role="application" tabIndex={0} aria-label={`${label}, with the arrow keys`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); follow(e); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) follow(e); }}
      onPointerUp={() => to(0, 0)} onPointerCancel={() => to(0, 0)} onBlur={() => to(0, 0)}
      onKeyDown={(e) => { const key = KEYS[e.key]; if (key) { e.preventDefault(); to(...key); } }} onKeyUp={(e) => { if (KEYS[e.key]) to(0, 0); }}>
      <span style={{ translate: `${at[0] * 34}px ${-at[1] * 34}px` }} />
    </div>
  );
}

createRoot(document.getElementById('app')!).render(<Phone />);
