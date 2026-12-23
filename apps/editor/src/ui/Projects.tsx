import { useEffect, useRef, useState } from 'react';
import { messageOf, type EditorStore } from '../store.ts';
import type { ProjectSummary } from '../storage.ts';

export function Projects({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState('');
  const refresh = () => store.flush().then(() => store.listProjects()).then(setProjects, (e) => setError(messageOf(e)));
  useEffect(() => { dialog.current?.showModal(); void refresh(); }, []);

  const run = async (work: () => Promise<void>) => {
    setError('');
    try { await work(); onClose(); } catch (e) { setError(messageOf(e)); }
  };
  /** A finished one to change, because a rule is easier to change than to think up. */
  const newGame = async () => {
    const { SCENES } = await import('@veyra/scenes');
    await store.newProject(SCENES.find((s) => s.id === 'coin-run')!.scene);
    store.notify('This is a finished game. Press Preview to play it, and Play to see its rules.');
  };
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="projects-title">
      <h2 id="projects-title">Projects</h2>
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
        <button className="primary" onClick={() => run(() => store.newProject())}>New project</button>
        <button onClick={() => run(newGame)}>New game</button>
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
