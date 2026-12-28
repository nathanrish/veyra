import { useEffect, useRef, useState } from 'react';
import { readModel } from '@veyra/player/models';
import { ask, bytes, link, said, type FileKind } from './api.ts';
import { LARGEST } from './read.ts';
import type { Manifest } from './stage/frames.ts';
import { ModelStage } from './stage/ModelStage.ts';
import { RenderStage } from './stage/RenderStage.ts';
import type { Stage } from './stage/stage.ts';

export interface Showing { id: string; file: FileKind; manifest: Manifest; pictured?: boolean }

/** Opens a version on a stage. */
export async function openStage(project: string, { id, file, manifest }: Showing, on: { moved(): void; drawn(): void }): Promise<Stage> {
  if (file !== 'glb') return RenderStage.open(await link(project, id), file, manifest, on);
  return new ModelStage(await readModel(await bytes(project, id), 'The file', LARGEST), manifest, on);
}

/** Takes the pictures that a project's page lacks, one after the other, out of sight. What arrives from Blender has none, since only a browser draws it. */
export function usePictures(project: string, versions: Showing[], onTaken: () => void) {
  const tried = useRef(new Set<string>());
  const next = versions.find((v) => !v.pictured && !tried.current.has(v.id));
  const [, setTurn] = useState(0);
  useEffect(() => {
    if (!next) return;
    let gone = false, stage: Stage | null = null;
    const room = document.createElement('div');
    room.className = 'darkroom';
    document.body.append(room);
    void (async () => {
      try {
        const opened = await openStage(project, next, { moved() {}, drawn() {} });
        if (gone) return opened.dispose();
        stage = opened;
        room.append(opened.element);
        await new Promise((done) => { setTimeout(done, 400); }); // For its size, and the first frame of a video.
        const picture = !gone && opened.picture();
        if (picture) await ask(`projects/${project}/versions/${next.id}/picture`, 'POST', { picture });
        if (picture && !gone) onTaken();
      } catch { /* Whoever opens it is told what is wrong with it. */ }
      if (!gone) { tried.current.add(next.id); setTurn((t) => t + 1); }
    })();
    return () => { gone = true; stage?.dispose(); room.remove(); };
  }, [project, next?.id]);
}

/** Keeps one version on show inside an element, and tells the page when something moved. */
export function useStage(project: string, version: Showing | null) {
  const holder = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null), [problem, setProblem] = useState('');
  const [, setTick] = useState(0);
  const drawn = useRef<() => void>(() => {});
  useEffect(() => {
    if (!version || !holder.current) return;
    let gone = false, mine: Stage | null = null;
    setProblem('');
    openStage(project, version, { moved: () => { if (!gone) setTick((t) => t + 1); }, drawn: () => { if (!gone) drawn.current(); } }).then((opened) => {
      if (gone) return opened.dispose();
      mine = opened;
      holder.current?.append(opened.element);
      Object.assign(window, { veyraReview: opened }); // For the browser tests.
      setStage(opened);
      // For the project's page. Wait for it to be drawn at its real size.
      if (!version.pictured) setTimeout(() => {
        const picture = !gone && opened.picture();
        if (picture) ask(`projects/${project}/versions/${version.id}/picture`, 'POST', { picture }).catch(() => {}); // The next one to open it will send it.
      }, 400);
    }, (e) => { if (!gone) setProblem(said(e)); });
    return () => { gone = true; setStage(null); mine?.dispose(); };
  }, [project, version?.id]);
  return { holder, stage, problem, drawn };
}
