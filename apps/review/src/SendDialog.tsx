import { useEffect, useState } from 'react';
import { send, type Item, type Kind, type Newest, type Track } from './api.ts';
import { Dialog, useDoing } from './parts.tsx';
import { readFile, type Read } from './read.ts';

interface Props { project: string; file: File; items: (Pick<Item, 'id' | 'kind' | 'name' | 'sequence' | 'first'> & { tracks: Record<Track, Pick<Newest, 'manifest'> | null> })[]; /** The one that this is a new version of. */ item?: string; onClose: () => void; onSent: (item: string, version: string) => void }

/** Somebody dropped a file. What the file cannot say itself is asked here. */
export function SendDialog({ project, file, items, item, onClose, onSent }: Props) {
  const [read, setRead] = useState<Read | null>(null);
  const [to, setTo] = useState(item ?? 'model');
  const [name, setName] = useState(() => file.name.replace(/\.\w+$/, '').slice(0, 80));
  const [sequence, setSequence] = useState(() => items.filter((i) => i.sequence).at(-1)?.sequence ?? 'Shots');
  const known = items.find((i) => i.id === to);
  // An earlier render, or the 3D of the same shot, knows how fast it plays and where it begins.
  const render = known?.tracks.render?.manifest, model = render ?? known?.tracks['3d']?.manifest;
  const [fps, setFps] = useState(''), [first, setFirst] = useState(''), [note, setNote] = useState('');
  const speed = Number(fps) || model?.fps || 24;
  const [share, setShare] = useState<number | null>(null);
  const doing = useDoing();
  useEffect(() => {
    let gone = false;
    readFile(file, speed).then((r) => { if (!gone) setRead(r); }, (e: Error) => { if (!gone) { setRead(null); doing.setProblem(e.message); } });
    return () => { gone = true; };
  }, [file, speed]);
  const moves = read && read.manifest.last > read.manifest.first, video = read?.kind === 'mp4';
  const begin = Number(first || (render?.first ?? known?.first ?? model?.first ?? 1));
  const submit = () => doing.run(async () => {
    if (!read) return;
    let { manifest } = read;
    // Only the name of its first frame has to be told.
    if (read.kind !== 'glb') manifest = { ...manifest, first: begin, zero: begin, last: begin + manifest.last - manifest.first };
    const sent = await send(project, file, {
      ...(known ? { item: known.id } : { kind: to as Kind, name, ...(to === 'shot' ? { sequence } : {}) }),
      file: read.kind, size: file.size, manifest, uses: read.uses, ...(note.trim() ? { note } : {}),
    }, setShare);
    onSent(sent.item, sent.version);
  }).finally(() => setShare(null));
  return (
    <Dialog title={`Send ${file.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {read && <>
          {!item && <label className="field">What is it?<select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="model">A new model</option><option value="shot">A new shot</option>
            {items.map((i) => <option key={i.id} value={i.id}>A new version of {i.name}</option>)}
          </select></label>}
          {!known && <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>}
          {!known && to === 'shot' && <label className="field">Sequence<input value={sequence} onChange={(e) => setSequence(e.target.value)} required maxLength={40} /></label>}
          {(moves || video) && <div className="row">
            <label className="field">Frames per second<input type="number" min="1" max="240" step="any" value={fps || speed} onChange={(e) => setFps(e.target.value)} required /></label>
            {read.kind !== 'glb' && <label className="field">Number of its first frame<input type="number" step="1" value={first || begin} onChange={(e) => setFirst(e.target.value)} required /></label>}
          </div>}
          <label className="field">What is new (optional)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
          <p className="quiet">{read.kind === 'glb' ? '3D' : 'Render'}, {(file.size / 1024 / 1024).toFixed(1)} MB{moves ? `, frames ${read.kind === 'glb' ? read.manifest.first : begin} to ${read.kind === 'glb' ? read.manifest.last : begin + read.manifest.last - read.manifest.first}` : ''}</p>
        </>}
        {!read && !doing.problem && <p className="quiet">Opening the file…</p>}
        {doing.problem && <p role="alert" className="error">{doing.problem}</p>}
        {share !== null && <progress aria-label="Sent" value={share} />}
        <div className="row end"><button type="button" onClick={onClose}>Cancel</button>{read && <button className="primary" disabled={doing.busy}>Send for review</button>}</div>
      </form>
    </Dialog>
  );
}

/** Lets files be dropped anywhere on the page. */
export function useDrop(onFile: (file: File) => void): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const drag = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); const file = e.dataTransfer?.files[0]; if (file) onFile(file); };
    addEventListener('dragover', drag); addEventListener('dragleave', leave); addEventListener('drop', drop);
    return () => { removeEventListener('dragover', drag); removeEventListener('dragleave', leave); removeEventListener('drop', drop); };
  }, [onFile]);
  return over;
}
export function FileButton({ children, onFile, primary = false }: { children: string; onFile: (file: File) => void; primary?: boolean }) {
  return <label className={`button${primary ? ' primary' : ''} file`}>{children}<input type="file" accept=".glb,.mp4,.png,.jpg,.jpeg" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onFile(file); }} /></label>;
}
