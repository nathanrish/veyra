import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { ABOUT, Agent, dollars, type Request } from '../agent/agent.ts';
import { ABILITIES } from '../agent/actions.ts';
import { inspect, measure, surfaceOf } from '../agent/measure.ts';
import { ClaudeTalk, MODELS, type ModelName } from '../agent/claude.ts';
import { forgetKey, heldKey, holdKey, isRemembered } from '../agent/key.ts';
import { recall, remember } from '../prefs.ts';
import type { EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Field } from './fields.tsx';

/** The agent, and the talk that it has with the model. */
export interface Session { agent: Agent; talk: ClaudeTalk }
interface Props { store: EditorStore; viewport: Viewport; session: Session | null; onOpen: (session: Session) => void; onHide: () => void }

const LIMITS = [0.5, 1, 2, 5, 10];
const FIRST = Object.keys(MODELS)[0] as ModelName;
const nothing = { subscribe: () => () => {}, getState: () => null };

/** Where an author says what to build, and sees what is done for it. */
export default function AgentPanel({ store, viewport, session, onOpen, onHide }: Props) {
  const state = useSyncExternalStore(session?.agent.subscribe ?? nothing.subscribe, session?.agent.getState ?? nothing.getState);
  const { steps } = useSyncExternalStore(store.subscribe, store.getState);
  const [key, setKey] = useState(heldKey), [text, setText] = useState('');
  const [model, setModel] = useState<ModelName>(() => { const kept = recall('agent-model'); return kept && kept in MODELS ? kept as ModelName : FIRST; });
  const [most, setMost] = useState(() => Number(recall('agent-most')) || 2);
  const end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const requests = state?.requests ?? [], working = state?.working ?? false;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [requests.length, requests.at(-1)?.lines.length, requests.at(-1)?.state]);

  useEffect(() => { Object.assign((window as unknown as { veyraEditor: object }).veyraEditor, { agent: session?.agent, measuring: { inspect, measure, surfaceOf } }); }, [session]); // For the proof and the browser tests.

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (working || !text.trim()) return;
    let now = session;
    if (now) now.talk.use(key, model); else {
      const talk = new ClaudeTalk(key, model, ABOUT, ABILITIES);
      onOpen(now = { talk, agent: new Agent(store, talk, (id, from) => viewport.photograph(id, from)) });
    }
    now.agent.most = most;
    void now.agent.ask(text);
    setText('');
    box.current?.focus();
  };

  if (!key) return <KeyForm {...{ onHide }} onKey={setKey} />;
  return (
    <section className={requests.length ? 'agent-panel' : 'agent-panel empty'} aria-label="Ask for something">
      <Title {...{ onHide }} />
      {requests.length > 0 ? <div className="agent-log" tabIndex={0} role="group" aria-label="What was asked and done">
        {requests.map((r) => <Asked key={r.id} request={r} has={!!steps && !r.takenBack && session!.agent.has(r.id)} {...{ store, working }} onBack={() => session!.agent.takeBack(r.id)} />)}
        <div ref={end} />
      </div> : <p>Say what you want, such as “a wooden stool with a round seat”. It is built from parts in this scene, step by step. Then ask for changes, or change it by hand.</p>}
      <form onSubmit={send}>
        <textarea ref={box} aria-label="What do you want?" placeholder={requests.length ? 'What should change?' : 'What do you want?'} value={text} maxLength={4000}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
        <div className="row">
          {working ? <button type="button" onClick={() => session!.agent.stop()}>Stop</button> : <button className="primary" disabled={!text.trim()}>{requests.length ? 'Send' : 'Build it'}</button>}
        </div>
        <p className="quiet" role="status">{working ? `${state!.now}…` : state?.cost ? `About ${dollars(state.cost)} so far` : ''}</p>
      </form>
      <details>
        <summary>Model, limit and key</summary>
        <Field label="Model">{(id) => <select id={id} value={model} disabled={working} onChange={(e) => { setModel(e.target.value as ModelName); remember('agent-model', e.target.value); }}>
          {Object.entries(MODELS).map(([id, { name, about }]) => <option key={id} value={id}>{name}: {about.toLowerCase()}</option>)}
        </select>}</Field>
        <Field label="Stop a request at">{(id) => <select id={id} value={most} onChange={(e) => { setMost(Number(e.target.value)); remember('agent-most', e.target.value); if (session) session.agent.most = Number(e.target.value); }}>
          {LIMITS.map((n) => <option key={n} value={n}>{dollars(n)}</option>)}
        </select>}</Field>
        <p className="quiet">Costs are worked out from list prices, so your bill can differ a little. {isRemembered() ? 'Your key is remembered in this browser.' : 'Your key is forgotten when this page closes.'}</p>
        <button className="danger" disabled={working} onClick={() => { forgetKey(); setKey(''); }}>Forget the key</button>
      </details>
    </section>
  );
}

const Title = ({ onHide }: { onHide: () => void }) => (
  <div className="title"><h2>Ask for something</h2><button className="mini" aria-label="Hide this" title="Hide this" onClick={onHide}>×</button></div>
);

function KeyForm({ onKey, onHide }: { onKey: (key: string) => void; onHide: () => void }) {
  const [typed, setTyped] = useState(''), [keep, setKeep] = useState(false);
  return (
    <section className="agent-panel empty" aria-label="Ask for something">
      <Title {...{ onHide }} />
      <p>Say what you want, and Claude builds it here from parts that you can go on changing by hand.</p>
      <p>It works with your own Anthropic key, and Anthropic bills you for it. <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Make a key in the Claude Console</a>, best one with a spending limit.</p>
      <form onSubmit={(e) => { e.preventDefault(); holdKey(typed, keep); onKey(heldKey()); }}>
        <Field label="Your key">{(id) => <input id={id} type="password" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />}</Field>
        <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Remember it in this browser</label>
        <button className="primary" disabled={!typed.trim()}>Use this key</button>
      </form>
      <p className="quiet">The key goes from this browser straight to Anthropic, never to Veyra. So do your requests, what is in the scene, and pictures of it. Do not tick “Remember” on a computer that others use.</p>
    </section>
  );
}

function Asked({ request: { text, lines, state, why, cost, seconds, steps, takenBack }, has, store, working, onBack }: { request: Request; has: boolean; store: EditorStore; working: boolean; onBack: () => void }) {
  const open = (step: string) => { store.showHistory(true); store.openStep(step); };
  const known = new Set(store.state.steps.map((s) => s.id));
  return (
    <article>
      <h3>{text}</h3>
      <ul>
        {lines.map((line, i) => <li key={i} className={line.kind}>
          {line.step ? <button disabled={!known.has(line.step)} title="Open this step in the history" onClick={() => open(line.step!)}>{line.text}</button> : line.text}
          {line.pictures && <div className="shots">{line.pictures.map((p) => <img key={p.of} src={p.data} alt={p.of.replace(':', '')} />)}</div>}
        </li>)}
      </ul>
      {why && <p className={state === 'failed' ? 'error' : 'quiet'} role={state === 'failed' ? 'alert' : undefined}>{why}</p>}
      {state !== 'working' && <div className="foot">
        <span>{takenBack ? 'Taken back' : `${steps} ${steps === 1 ? 'step' : 'steps'}, ${Math.round(seconds)} s, about ${dollars(cost)}`}</span>
        {has && <button disabled={working} title="Takes out everything that was done for this. What you did by hand stays." onClick={onBack}>Take it back</button>}
      </div>}
    </article>
  );
}
