import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { saveFile } from '../host.ts';
import { CAMERA } from '@veyra/core';
import { messageOf, type EditorStore, type SaveState, type Tool } from '../store.ts';
import { Viewport } from '../viewport.ts';
import { Inspector } from './Inspector.tsx';
import { Preview } from './Preview.tsx';
import { Projects } from './Projects.tsx';
import { Publish } from './Publish.tsx';
import { SceneList } from './SceneList.tsx';
import { TimelinePanel } from './TimelinePanel.tsx';

const TOOLS: { tool: Tool; name: string; key: string }[] = [
  { tool: 'translate', name: 'Move', key: 'w' },
  { tool: 'rotate', name: 'Turn', key: 'e' },
  { tool: 'scale', name: 'Resize', key: 'r' },
];
const SAVE_TEXT: Record<SaveState, string> = {
  saved: 'Saved in this browser', saving: 'Saving', conflict: 'Not saving', off: 'Not saving',
};

export function App({ store }: { store: EditorStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [open, setOpen] = useState<'projects' | 'preview' | 'publish' | null>(null);
  const [firstStop, setFirstStop] = useState(0);
  const stage = useRef<HTMLElement>(null);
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

  useShortcuts(store, viewport, open !== null);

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
    <div className="app" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(e.dataTransfer.files); }}>
      <header>
        <h1>Veyra</h1>
        <input id="project-name" aria-label="Project name" value={state.scene.name} maxLength={120} onBlur={() => store.seal()}
          onChange={(e) => store.commit('Rename project', { ...state.scene, name: e.target.value }, 'project-name')} />
        <span className={`save save-${state.save}`} role="status">{SAVE_TEXT[state.save]}</span>
        <div className="row">
          <button onClick={() => store.undo()} disabled={!state.undoLabel} title={state.undoLabel ? `Undo: ${state.undoLabel}` : undefined}>Undo</button>
          <button onClick={() => store.redo()} disabled={!state.redoLabel} title={state.redoLabel ? `Redo: ${state.redoLabel}` : undefined}>Redo</button>
          <button onClick={() => setOpen('projects')}>Projects</button>
          <button onClick={download} title="Download the project file">Download</button>
          <button onClick={() => play(0)}>Preview</button>
          <button className="primary" onClick={() => setOpen('publish')}>Publish</button>
        </div>
      </header>
      <SceneList {...{ store, state, viewport }} />
      <main ref={stage} className="viewport">
        <div className="tools" role="group" aria-label="Tool">
          {TOOLS.map(({ tool, name, key }) => (
            <button key={tool} aria-pressed={state.tool === tool} title={`${name} (${key.toUpperCase()})`} onClick={() => store.setTool(tool)}>{name}</button>
          ))}
          {state.timelineId && (
            <button aria-pressed={state.through === CAMERA} onClick={() => store.lookThrough(state.through ? null : CAMERA)}>Visitor's view</button>
          )}
        </div>
        {state.timelineId && <p className="recording">Recording into {store.timelineName(state.timelineId)}</p>}
        {state.through && state.through !== CAMERA && <p className="looking">Looking through {store.cameraName(state.through)}</p>}
        {state.notice && (
          <div className={state.notice.bad ? 'notice bad' : 'notice'} role={state.notice.bad ? 'alert' : 'status'}>
            <span>{state.notice.text}</span><button onClick={() => store.dismissNotice()}>Dismiss</button>
          </div>
        )}
      </main>
      <Inspector {...{ store, state, viewport }} onPlay={play} />
      <TimelinePanel {...{ store, state }} />
      {open === 'projects' && <Projects store={store} onClose={() => setOpen(null)} />}
      {open === 'publish' && <Publish store={store} onClose={() => setOpen(null)} />}
      {open === 'preview' && <Preview store={store} firstStop={firstStop} onClose={() => setOpen(null)} />}
    </div>
  );
}

function useShortcuts(store: EditorStore, viewport: Viewport | null, paused: boolean) {
  useEffect(() => {
    if (paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return; // A panel has already used this key.
      const target = e.target as HTMLElement;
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
      if (tool) run(() => store.setTool(tool.tool));
      else if (store.state.shaping && (key === 'delete' || key === 'backspace')) run(() => store.operate('Delete faces of', 'delete', 0));
      else if (store.state.shaping && key === 'escape') run(() => (store.state.shaping!.chosen.length ? store.choosePart(null, false) : store.stopShaping()));
      else if ((key === 'delete' || key === 'backspace') && selection) run(() => store.remove(selection));
      else if ((key === 'delete' || key === 'backspace') && camera) run(() => store.removeCamera(camera));
      else if (key === ' ' && store.state.timelineId && !target.matches('button, input')) run(() => store.togglePlay());
      else if (key === 'f' && selection) run(() => viewport?.focus(selection));
      else if (key === 'escape') store.select(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, viewport, paused]);
}
