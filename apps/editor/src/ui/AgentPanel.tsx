import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { ABOUT, Agent, dollars, inTokens, spentOn, type Request } from '../agent/agent.ts';
import { ABILITIES } from '../agent/actions.ts';
import { inspect, measure, surfaceOf } from '../agent/measure.ts';
import { accountAt, forgetKey, holdKey, keyIn } from '../agent/keys.ts';
import { NET } from '../agent/post.ts';
import { addressOf, serviceOf, SERVICES, type Service, type ServiceName } from '../agent/services.ts';
import type { Talk } from '../agent/talk.ts';
import { recall, remember } from '../prefs.ts';
import type { EditorStore } from '../store.ts';
import type { Viewport } from '../viewport.ts';
import { Field } from './fields.tsx';

/** The agent, and the talk that it has with the model. */
export interface Session { agent: Agent; talk: Talk; address: string }
interface Props { store: EditorStore; viewport: Viewport; session: Session | null; onOpen: (session: Session) => void; onHide: () => void }

const LIMITS = { dollars: [0.5, 1, 2, 5, 10], tokens: [250e3, 500e3, 1e6, 2e6, 5e6] };
const LOCAL = 'http://localhost:11434/v1';
/** The service of last time, and where it is. */
const chosen = (service: ServiceName): string => SERVICES[service].address || recall('agent-address') || LOCAL;
const modelFor = (service: ServiceName): string => recall(`agent-model-${service}`) ?? Object.keys(SERVICES[service].models)[0] ?? '';
const nothing = { subscribe: () => () => {}, getState: () => null };

/** Where an author says what to build, and sees what is done for it. */
export default function AgentPanel({ store, viewport, session, onOpen, onHide }: Props) {
  const state = useSyncExternalStore(session?.agent.subscribe ?? nothing.subscribe, session?.agent.getState ?? nothing.getState);
  const { steps } = useSyncExternalStore(store.subscribe, store.getState);
  const [service, setService] = useState(() => serviceOf(recall('agent-service'))), [address, setAddress] = useState(() => chosen(service));
  const [account, setAccount] = useState(() => accountAt(address)), [text, setText] = useState(''), [warning, setWarning] = useState('');
  const [model, setModel] = useState(() => modelFor(service));
  const [most, setMost] = useState(() => ({ dollars: Number(recall('agent-most')) || 2, tokens: Number(recall('agent-most-tokens')) || 1e6 }));
  const [settings, showSettings] = useState(false);
  const end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const requests = state?.requests ?? [], working = state?.working ?? false;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [requests.length, requests.at(-1)?.lines.length, requests.at(-1)?.state]);

  useEffect(() => { Object.assign((window as unknown as { veyraEditor: object }).veyraEditor, { agent: session?.agent, measuring: { inspect, measure, surfaceOf } }); }, [session]); // For the proof and the browser tests.

  const go = (to: ServiceName) => {
    const there = chosen(to);
    remember('agent-service', to);
    setService(to); setAddress(there); setAccount(accountAt(there)); setModel(modelFor(to));
    showSettings(!modelFor(to));
  };
  const pick = (name: string) => { setModel(name); remember(`agent-model-${service}`, name); };
  const limit = (kind: 'dollars' | 'tokens', n: number) => {
    const now = { ...most, [kind]: n };
    setMost(now); remember(kind === 'dollars' ? 'agent-most' : 'agent-most-tokens', String(n));
    if (session) session.agent.most = now;
  };

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (working || account === null || !text.trim() || !model.trim()) return;
    // A key that was pasted here by mistake would go to the model, and stay in the talk.
    if (keyIn(text)) { setWarning('There is a key in your text, so it was not sent. Take it out first.'); return; }
    let now = session;
    if (now?.address === address) now.talk.use(account, model.trim()); else {
      const talk = SERVICES[service].talk(address, model.trim(), ABOUT, ABILITIES);
      talk.use(account, model.trim());
      now?.agent.goOnWith(talk);
      onOpen(now = { talk, address, agent: now?.agent ?? new Agent(store, talk, (id, from) => viewport.photograph(id, from)) });
    }
    now.agent.most = most;
    void now.agent.ask(text);
    setText('');
    box.current?.focus();
  };

  if (account === null) return <KeyForm key={service} {...{ service, address, onHide }} onService={go} onKey={(there, typed) => { if (service === 'other') remember('agent-address', there); holdKey(there, SERVICES[service].form, typed); setAddress(there); setAccount(accountAt(there)); showSettings(!model); }} />;
  const { maker, models } = SERVICES[service] as Service, priced = service === 'openrouter' || model in models;
  return (
    <section className={requests.length ? 'agent-panel' : 'agent-panel empty'} aria-label="Ask for something">
      <Title {...{ onHide }} />
      {requests.length > 0 ? <div className="agent-log" tabIndex={0} role="group" aria-label="What was asked and done">
        {requests.map((r) => <Asked key={r.id} request={r} has={!!steps && !r.takenBack && session!.agent.has(r.id)} {...{ store, working }} onBack={() => session!.agent.takeBack(r.id)} />)}
        <div ref={end} />
      </div> : <p>Say what you want, such as “a wooden stool with a round seat”. It is built from parts in this scene, step by step. Then ask for changes, or change it by hand.</p>}
      <form onSubmit={send}>
        <textarea ref={box} aria-label="What do you want?" placeholder={requests.length ? 'What should change?' : 'What do you want?'} value={text} maxLength={4000}
          onChange={(e) => { setText(e.target.value); setWarning(''); }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
        <div className="row">
          {working ? <button type="button" onClick={() => session!.agent.stop()}>Stop</button> : <button className="primary" disabled={!text.trim() || !model.trim()}>{requests.length ? 'Send' : 'Build it'}</button>}
        </div>
        {warning && <p className="error" role="alert">{warning}</p>}
        <p className="quiet" role="status">{working ? `${state!.now}…` : state && (state.cost ?? state.tokens) ? `About ${spentOn(state)} so far` : model.trim() ? '' : 'Choose a model below first'}</p>
      </form>
      <details open={settings} onToggle={(e) => showSettings(e.currentTarget.open)}>
        <summary>Model, limit and key</summary>
        <Field label="Service">{(id) => <ServiceChoice {...{ id, service }} disabled={working} onService={go} />}</Field>
        <ModelChoice key={address} {...{ service, address, model }} disabled={working} onModel={pick} />
        {priced
          ? <Field label="Stop a request at">{(id) => <select id={id} value={most.dollars} onChange={(e) => limit('dollars', Number(e.target.value))}>{LIMITS.dollars.map((n) => <option key={n} value={n}>{dollars(n)}</option>)}</select>}</Field>
          : <Field label="Stop a request at">{(id) => <select id={id} value={most.tokens} onChange={(e) => limit('tokens', Number(e.target.value))}>{LIMITS.tokens.map((n) => <option key={n} value={n}>{inTokens(n)}</option>)}</select>}</Field>}
        <p className="quiet">{priced ? `Costs are worked out from ${service === 'openrouter' ? 'what OpenRouter says' : 'list prices'}, so your bill can differ a little.` : 'The price of this model is not known here, so tokens are counted instead of dollars.'} Your key is forgotten when this page closes or loads again.</p>
        <button className="danger" disabled={working} onClick={() => { forgetKey(address); setAccount(null); }}>Forget the key</button>
      </details>
    </section>
  );
}

const Title = ({ onHide }: { onHide: () => void }) => (
  <div className="title"><h2>Ask for something</h2><button className="mini" aria-label="Hide this" title="Hide this" onClick={onHide}>×</button></div>
);

const ServiceChoice = ({ id, service, disabled, onService }: { id: string; service: ServiceName; disabled?: boolean; onService: (service: ServiceName) => void }) => (
  <select id={id} value={service} disabled={disabled} onChange={(e) => onService(serviceOf(e.target.value))}>
    {Object.entries(SERVICES).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
  </select>
);

/** The models that were chosen for this work, and any other by its name. The service is asked for its names only when they are wanted. */
function ModelChoice({ service, address, model, disabled, onModel }: { service: ServiceName; address: string; model: string; disabled: boolean; onModel: (model: string) => void }) {
  const { models, list, name } = SERVICES[service] as Service, known = Object.entries(models), names = useId();
  const [typing, setTyping] = useState(!(model in models)), [all, setAll] = useState<string[]>([]), [problem, setProblem] = useState('');
  useEffect(() => {
    if (!typing || !list) return;
    let here = true;
    list(address, NET).then((found) => { if (here) setAll(found); }, (e: Error) => { if (here) setProblem(e.message); });
    return () => { here = false; };
  }, [typing, list, address]);
  return <>
    {known.length > 0 && <Field label="Model">{(id) => <select id={id} value={typing ? '' : model} disabled={disabled} onChange={(e) => { setTyping(!e.target.value); onModel(e.target.value); }}>
      {known.map(([id, { name, about }]) => <option key={id} value={id}>{name}: {about}</option>)}
      {list && <option value="">Another model</option>}
    </select>}</Field>}
    {typing && <>
      <Field label={known.length ? 'Its name' : 'Model'}>{(id) => <input id={id} type="text" list={names} placeholder="Name of the model" autoComplete="off" spellCheck={false} disabled={disabled} value={model} onChange={(e) => onModel(e.target.value)} />}</Field>
      <datalist id={names}>{all.map((n) => <option key={n} value={n} />)}</datalist>
      <p className="quiet">{problem ? `The names could not be fetched. ${problem}` : all.length ? `${name === SERVICES.other.name ? 'This service' : name} names ${all.length === 1 ? 'one model' : `${all.length} models`}. Type a part of a name to find it. It has to be able to use tools.` : 'Fetching the names of the models…'}</p>
    </>}
  </>;
}

function KeyForm({ service, address, onService, onKey, onHide }: { service: ServiceName; address: string; onService: (service: ServiceName) => void; onKey: (address: string, key: string) => void; onHide: () => void }) {
  // What is typed stays in the field, and out of the page's own state and markup.
  const field = useRef<HTMLInputElement>(null), [filled, setFilled] = useState(false), [where, setWhere] = useState(address), [wrong, setWrong] = useState('');
  const { name, maker, keys, note } = SERVICES[service] as Service, other = service === 'other';
  const use = (e: FormEvent) => {
    e.preventDefault();
    const there = other ? addressOf(where) : { address };
    if ('wrong' in there) { setWrong(there.wrong); return; }
    const key = field.current!.value.trim(), whose = keyIn(key);
    if (/[^\x21-\x7e]/.test(key)) setWrong('A key has no spaces or special letters in it. Copy it again.');
    else if (whose && whose !== 'any' && whose !== service && !there.address.startsWith('http:')) setWrong(whose === 'other' ? 'This looks like the key of another service. It was not sent anywhere.' : `This looks like a key for ${SERVICES[serviceOf(whose)].name}. Choose that service, or use another key. It was not sent anywhere.`);
    else { field.current!.value = ''; onKey(there.address, key); }
  };
  return (
    <section className="agent-panel empty" aria-label="Ask for something">
      <Title {...{ onHide }} />
      <p>Say what you want, and a model builds it here from parts that you can go on changing by hand. It works with your own key, for the service that you choose.</p>
      <form onSubmit={use}>
        <Field label="Service">{(id) => <ServiceChoice {...{ id, service, onService }} />}</Field>
        {!other && <p>{maker} bills you for it. <a href={keys} target="_blank" rel="noreferrer">Make a key at {maker}</a>, best one with a spending limit.</p>}
        {note && <p className="quiet">{note}</p>}
        {other && <Field label="Address">{(id) => <input id={id} type="text" inputMode="url" autoComplete="off" spellCheck={false} aria-invalid={!!wrong} value={where} onChange={(e) => { setWhere(e.target.value); setWrong(''); }} />}</Field>}
        {wrong && <p className="error" role="alert">{wrong}</p>}
        <Field label={other ? 'Your key, if it needs one' : 'Your key'}>{(id) => <input id={id} type="password" ref={field} autoComplete="off" spellCheck={false} onChange={(e) => { setFilled(!!e.target.value.trim()); setWrong(''); }} />}</Field>
        <button className="primary" disabled={other ? !where.trim() : !filled}>{other ? 'Use this service' : 'Use this key'}</button>
      </form>
      <p className="quiet">The key goes from this browser straight to {other ? 'that address' : name === maker ? maker : `${maker}, who make ${name}`}, never to Veyra. So do your requests, what is in the scene, and pictures of it. Veyra does not store the key, so keep it in your password manager and give it again after a reload.</p>
    </section>
  );
}

function Asked({ request: { text, lines, state, why, cost, tokens, seconds, steps, takenBack }, has, store, working, onBack }: { request: Request; has: boolean; store: EditorStore; working: boolean; onBack: () => void }) {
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
        <span>{takenBack ? 'Taken back' : `${steps} ${steps === 1 ? 'step' : 'steps'}, ${Math.round(seconds)} s, about ${spentOn({ cost, tokens })}`}</span>
        {has && <button disabled={working} title="Takes out everything that was done for this. What you did by hand stays." onClick={onBack}>Take it back</button>}
      </div>}
    </article>
  );
}
