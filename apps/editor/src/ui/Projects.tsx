import { useEffect, useRef, useState } from 'react';
import { SCENES, type Ready } from '@veyra/scenes';
import { pictureOf } from '@veyra/scenes/pictures';
import { STEP_COUNT } from '../guide.ts';
import { loadExample } from '../host.ts';
import { remember } from '../prefs.ts';
import { messageOf, type EditorStore } from '../store.ts';
import type { ProjectSummary } from '../storage.ts';
import { Icon } from './icons.tsx';

/** Where work begins: something new, or a project from before. */
export function Projects({ store, onClose, onGuide }: { store: EditorStore; onClose: () => void; onGuide: (project: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState('');
  const refresh = () => store.flush().then(() => store.listProjects()).then(setProjects, (e) => setError(messageOf(e)));
  useEffect(() => { dialog.current?.showModal(); remember('welcomed', 'yes'); void refresh(); }, []);

  const run = async (work: () => Promise<void>) => {
    setError('');
    try { await work(); onClose(); } catch (e) { setError(messageOf(e)); }
  };
  const fresh = (scene?: object) => run(() => store.newProject(scene));
  const firstGame = () => run(async () => { await store.newProject(); onGuide(store.state.projectId); });
  /** A scene with models comes as a project file, which carries them. */
  const finished = ({ name, scene }: Ready) => ('assets' in scene ? run(async () => store.openFile(new File([await loadExample()], name))) : fresh(scene));
  return (
    <dialog ref={dialog} onClose={onClose} className="start" aria-labelledby="projects-title">
      <h2 id="projects-title">What would you like to make?</h2>
      <button className="first-game" onClick={firstGame}>
        <strong>Your first game</strong><span>A guide leads you through it in {STEP_COUNT} small steps. No experience needed.</span>
      </button>
      <ul className="starts" aria-label="Start from">
        <li><button onClick={() => fresh()}><span className="blank"><Icon name="box" /></span>Empty stage</button></li>
        {SCENES.map((s) => <li key={s.id}><button onClick={() => finished(s)}><img src={pictureOf(s.id)} alt="" width="116" height="78" />{s.name}</button></li>)}
      </ul>
      <h2>Your projects</h2>
      <p className="quiet">Projects are kept in this browser only. Download a project file to back one up or move it.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="projects">
        {projects?.map((p) => (
          <li key={p.id}>
            <span><strong>{p.name || 'Untitled scene'}</strong><small>{new Date(p.updatedAt).toLocaleString()}</small></span>
            {p.id === store.state.projectId ? <em>Open now</em> : confirming === p.id ? <>
              <button className="danger" onClick={async () => { await store.deleteProject(p.id); setConfirming(null); void refresh(); }}>Delete for good</button>
              <button onClick={() => setConfirming(null)}>Keep</button>
            </> : <>
              <button onClick={() => run(() => store.openProject(p.id))}>Open</button>
              <button onClick={() => setConfirming(p.id)} aria-label={`Delete ${p.name}`}>Delete</button>
            </>}
          </li>
        ))}
      </ul>
      <div className="row">
        <button onClick={() => picker.current?.click()}>Open a project file</button>
        <button onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <input ref={picker} id="project-file" type="file" accept=".zip,application/zip" hidden onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) void run(() => store.openFile(file));
      }} />
    </dialog>
  );
}
