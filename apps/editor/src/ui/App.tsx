import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { saveFile } from '../host.ts';
import { CAMERA } from '@veyra/core';
import type { Session } from './AgentPanel.tsx';
import { messageOf, type EditorStore, type SaveState, type Tool, type WorkMode } from '../store.ts';
import type { Together } from '../together/session.ts';
import { Viewport } from '../viewport.ts';
import { recall, remember } from '../prefs.ts';
import { AddBar } from './AddBar.tsx';
import { Guide } from './Guide.tsx';
import { isUsingKeys } from '@veyra/player/game';
import { PlayBar } from './PlayBar.tsx';
import { Icon, type IconName } from './icons.tsx';
import { AskForEngine, EngineBanner, Licence } from './Engine.tsx';
import { Inspector, Keys } from './Inspector.tsx';
import { Preview } from './Preview.tsx';
import { Projects } from './Projects.tsx';
import { Publish } from './Publish.tsx';
import { SceneList } from './SceneList.tsx';
import { TimelinePanel } from './TimelinePanel.tsx';

const AgentPanel = lazy(() => import('./AgentPanel.tsx'));
const PeoplePanel = lazy(() => import('./PeoplePanel.tsx'));
const nobody = { subscribe: () => () => {}, getState: () => null };

const MODES: { mode: WorkMode; name: string; hint: string }[] = [
  { mode: 'shape', name: 'Shape', hint: 'Build things and put them in place' },
  { mode: 'look', name: 'Look', hint: 'Materials, light and background' },
  { mode: 'animate', name: 'Animate', hint: 'Record movement over time' },
  { mode: 'play', name: 'Play', hint: 'What happens when visitors do something, and the page around the scene' },
];
const TOOLS: { tool: Tool; name: string; key: string; icon: IconName }[] = [
  { tool: 'translate', name: 'Move', key: 'w', icon: 'move' },
  { tool: 'rotate', name: 'Turn', key: 'e', icon: 'turn' },
  { tool: 'scale', name: 'Resize', key: 'r', icon: 'resize' },
];
const SHORTCUTS: [string, string][] = [
  ['1 to 4', 'Shape, Look, Animate, Play'], ['W, E, R', 'Move, turn, resize'], ['F', 'Zoom to what is selected'], ['Delete', 'Delete what is selected'],
  ['Ctrl D', 'Duplicate'], ['Ctrl Z', 'Undo'], ['Ctrl Shift Z', 'Redo'], ['Space', 'Play or pause the open animation'], ['Esc', 'Select nothing, or stop playing'],
  ['Drag', 'Turn the view'], ['Right drag', 'Slide the view'], ['Scroll', 'Zoom'],
];
const SAVE_TEXT: Record<SaveState, string> = {
  saved: 'Saved in this browser', saving: 'Saving', conflict: 'Not saving', off: 'Not saving',
};

export function App({ store }: { store: EditorStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [open, setOpen] = useState<'projects' | 'preview' | 'publish' | 'shortcuts' | null>(() => (recall('welcomed') ? null : 'projects'));
  const [guided, setGuided] = useState(() => recall('guide'));
  const guide = (project: string) => { setGuided(project); remember('guide', project); };
  const [together, setTogether] = useState<Together | null>(null);
  const [side, setSide] = useState<'people' | 'agent' | null>(null);
  /** The talk with the agent about this project. It goes on while its panel is hidden. */
  const [session, setSession] = useState<Session | null>(null);
  const agent = useSyncExternalStore(session?.agent.subscribe ?? nobody.subscribe, session?.agent.getState ?? nobody.getState);
  const working = session?.agent;
  useEffect(() => () => working?.stop(), [working]);
  useEffect(() => setSession(null), [state.projectId]);
  const room = useSyncExternalStore(together?.subscribe ?? nobody.subscribe, together?.getState ?? nobody.getState);
  useEffect(() => () => together?.close(), [together]);
  const guests = room?.stage === 'open' ? room.people.length : null;
  const [firstStop, setFirstStop] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  // The windows cover the picture, so nothing should go on unseen behind them.
  useEffect(() => { if (open) store.stopPlay(); }, [store, open]);
  const play = (stop: number) => { setFirstStop(stop); setOpen('preview'); };

  useEffect(() => {
    let created: Viewport | null = null;
    try { created = new Viewport(stage.current!, store); } catch (e) {
      store.notify(`The 3D view could not start. ${messageOf(e)}`, true);
    }
    setViewport(created);
    (window as unknown as { veyraEditor: unknown }).veyraEditor = { store, viewport: created }; // For the browser tests.
    return () => { setViewport(null); created?.dispose(); };
  }, [store, state.projectId]);

  useShortcuts(store, viewport, open !== null || state.asking !== null, () => setOpen('shortcuts'));

  useEffect(() => {
    const save = () => { if (document.visibilityState === 'hidden') void store.flush(); };
    document.addEventListener('visibilitychange', save);
    return () => document.removeEventListener('visibilitychange', save);
  }, [store]);

  const download = async () => {
    try {
      const { name, bytes } = store.projectFile();
      await saveFile(name, bytes);
    } catch (e) { store.notify(messageOf(e), true); }
  };
  const drop = (files: FileList) => {
    for (const file of files) {
      const work = /\.glb$/i.test(file.name) ? store.importModel(file, viewport?.dropPoint() ?? [0, 0, 0])
        : /\.zip$/i.test(file.name) ? store.openFile(file)
          : Promise.reject(new Error(`${file.name} is not a .glb model or a Veyra project file`));
      work.catch((e) => store.notify(messageOf(e), true));
    }
  };

  return (
    <div className="app" data-mode={state.mode} data-running={state.running ?? undefined} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(e.dataTransfer.files); }}>
      <header>
        <div className="project">
          <h1>Veyra</h1>
          <input id="project-name" aria-label="Project name" value={state.scene.name} maxLength={120} onBlur={() => store.seal()}
            onChange={(e) => store.commit('Rename project', { ...state.scene, name: e.target.value }, 'project-name')} />
          <span className={`save save-${state.save}`} role="status">{SAVE_TEXT[state.save]}</span>
        </div>
        <div className="modes" role="group" aria-label="Mode">
          {MODES.map(({ mode, name, hint }, i) => (
            <button key={mode} data-mode={mode} aria-label={`${name} mode`} aria-pressed={state.mode === mode} title={`${hint} (${i + 1})`} onClick={() => store.setMode(mode)}>
              <Icon name={mode} />{name}
            </button>
          ))}
        </div>
        <div className="actions">
          <button className="symbol" aria-label="Undo" onClick={() => store.undo()} disabled={!state.undoLabel} title={`Undo${state.undoLabel ? `: ${state.undoLabel}` : ''}`}><Icon name="undo" /></button>
          <button className="symbol" aria-label="Redo" onClick={() => store.redo()} disabled={!state.redoLabel} title={`Redo${state.redoLabel ? `: ${state.redoLabel}` : ''}`}><Icon name="redo" /></button>
          <button onClick={() => setOpen('projects')}>Projects</button>
          <button onClick={download} title="Download the project file. It holds the history too, so whoever gets it can see how the scene was made.">Download</button>
          <button className="play-here" aria-pressed={state.running !== null} title="Play the scene right here, and change it while it runs" onClick={() => (state.running ? store.stopPlay() : store.startPlay())}>
            <Icon name={state.running ? 'stop' : 'play'} fill="currentColor" />{state.running ? 'Stop' : 'Play here'}</button>
          <button aria-expanded={side === 'agent'} disabled={!viewport} title="Say what you want, and it is built in this scene" onClick={() => setSide(side === 'agent' ? null : 'agent')}><Icon name="ask" />{agent?.working ? 'Building' : 'Ask'}</button>
          <button aria-expanded={side === 'people'} disabled={!viewport} title="Friends walk around in this scene while you build it" onClick={() => setSide(side === 'people' ? null : 'people')}>{guests === null ? 'Invite' : guests === 1 ? '1 guest' : `${guests} guests`}</button>
          <button className="to-preview" onClick={() => play(0)}>Preview</button>
          <button className="primary" onClick={() => setOpen('publish')}>Publish</button>
        </div>
      </header>
      <SceneList {...{ store, state, viewport }} />
      <main className={state.compare ? 'viewport comparing' : 'viewport'}>
        <div ref={stage} className="picture" />
        {state.compare && <>
          <Beside viewport={viewport} />
          <p className="which">{store.versionName(state.version)}</p>
          <p className="which there">{state.compare.name}</p>
        </>}
        <div className="tools" role="group" aria-label="Tool">
          {TOOLS.map(({ tool, name, key, icon }) => (
            <button key={tool} className="symbol" aria-label={name} aria-pressed={state.tool === tool} title={`${name} (${key.toUpperCase()})`} onClick={() => store.setTool(tool)}><Icon name={icon} /></button>
          ))}
        </div>
        {state.look !== null && !state.running && <div className="banner past">
          {state.mending && state.shaping ? <p>Press the part that “{state.steps.find((s) => s.id === state.mending)?.label}” should work on</p>
            : <p>Step {state.look + 1} of {state.steps.length}. A change made here goes in after it.</p>}
          <button onClick={() => store.lookAt(null)}>Back to now</button>
        </div>}
        <EngineBanner {...{ store, state }} />
        {state.running && <PlayBar {...{ store }} running={state.running} />}
        {state.pressing && state.look === null && <div className="banner">
          <p>Press what moves in {store.nameOf(state.pressing)}</p>
          <button onClick={() => store.startPressing(null)}>Done</button>
        </div>}
        {state.timelineId && state.look === null && <div className="banner">
          <p className="recording">Recording into {store.timelineName(state.timelineId)}</p>
          <button aria-pressed={state.through === CAMERA} onClick={() => store.lookThrough(state.through ? null : CAMERA)}>Visitor's view</button>
        </div>}
        {state.through && state.through !== CAMERA && state.look === null && <div className="banner"><p>Looking through {store.cameraName(state.through)}</p></div>}
        {(state.mode === 'shape' || state.mode === 'look') && !state.shaping && !state.through && !state.compare && <AddBar {...{ store, viewport }} />}
        {guided === state.projectId && !state.compare && <Guide key={guided} {...{ state }} previewing={open === 'preview'} onClose={() => guide('')} onPublish={() => setOpen('publish')} />}
        {side === 'people' && viewport && <Suspense><PeoplePanel {...{ store, state, viewport, together }} onOpen={setTogether} onHide={() => setSide(null)} /></Suspense>}
        {side === 'agent' && viewport && <Suspense><AgentPanel {...{ store, viewport, session }} onOpen={setSession} onHide={() => setSide(null)} /></Suspense>}
        {state.notice && (
          <div className={state.notice.bad ? 'notice bad' : 'notice'} role={state.notice.bad ? 'alert' : 'status'}>
            <span>{state.notice.text}</span>{state.notice.offer === 'simplify' && <button onClick={() => { store.dismissNotice(); store.rework('Simplify', { do: 'simplify', share: 0.5 }); }}>Simplify to half</button>}<button onClick={() => store.dismissNotice()}>Dismiss</button>
          </div>
        )}
      </main>
      <Inspector {...{ store, state, viewport }} onPlay={play} />
      {state.mode === 'animate' && <TimelinePanel {...{ store, state }} />}
      {state.asking && <AskForEngine {...{ store }} asking={state.asking} />}
      {open === 'projects' && <Projects store={store} onGuide={guide} onClose={() => setOpen(null)} />}
      {open === 'publish' && <Publish store={store} onClose={() => setOpen(null)} />}
      {open === 'shortcuts' && <Shortcuts onClose={() => setOpen(null)} />}
      {open === 'preview' && <Preview store={store} firstStop={firstStop} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Where the 3D view draws the other version. */
function Beside({ viewport }: { viewport: Viewport | null }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => viewport?.besides(place.current!), [viewport]);
  return <div ref={place} className="picture there" />;
}

function Shortcuts({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="shortcuts-title">
      <h2 id="shortcuts-title">Shortcuts and about</h2>
      <Keys list={SHORTCUTS} />
      <Licence />
      <div className="row"><button onClick={() => dialog.current?.close()}>Close</button></div>
    </dialog>
  );
}

function useShortcuts(store: EditorStore, viewport: Viewport | null, paused: boolean, help: () => void) {
  useEffect(() => {
    if (paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return; // A panel has already used this key.
      const target = e.target as HTMLElement;
      const { running } = store.state;
      if (running && e.key === 'Escape') { e.preventDefault(); return store.stopPlay(); }
      if (running === 'play' && !isUsingKeys(target)) return; // The game's to use.
      const typing = target.matches('input:not([type=checkbox]), select, textarea');
      const key = e.key.toLowerCase();
      const { selection, panel } = store.state;
      const camera = panel && panel !== 'journey' ? panel.camera : null;
      const run = (work: () => void) => { e.preventDefault(); work(); };
      if (e.ctrlKey || e.metaKey) {
        // A field being typed in has its own undo.
        if (key === 'z' && !typing) run(() => (e.shiftKey ? store.redo() : store.undo()));
        else if (key === 'y' && !typing) run(() => store.redo());
        else if (key === 'd' && camera) run(() => store.duplicateCamera(camera));
        else if (key === 'd' && selection && !store.state.timelineId) run(() => store.duplicate(selection));
        return;
      }
      if (typing || e.altKey) return;
      const tool = TOOLS.find((t) => t.key === key);
      const mode = MODES[Number(key) - 1];
      if (tool) run(() => store.setTool(tool.tool));
      else if (mode) run(() => store.setMode(mode.mode));
      else if (key === '?') run(help);
      else if (store.state.shaping && (key === 'delete' || key === 'backspace')) run(() => store.operate('Delete faces of', 'delete', 0));
      else if (store.state.shaping && key === 'escape') run(() => (store.state.shaping!.chosen.length ? store.choosePart(null, false) : store.stopShaping()));
      else if (store.state.pressing && key === 'escape') run(() => store.startPressing(null));
      else if ((key === 'delete' || key === 'backspace') && selection) run(() => store.remove(selection));
      else if ((key === 'delete' || key === 'backspace') && camera) run(() => store.removeCamera(camera));
      else if (key === ' ' && store.state.timelineId && !target.matches('button, input')) run(() => store.togglePlay());
      else if (key === 'f' && selection) run(() => viewport?.focus(selection));
      else if (key === 'escape') store.select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, viewport, paused, help]);
}
