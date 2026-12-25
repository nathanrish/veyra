import { useEffect, useMemo, useRef, useState } from 'react';
import { saveFile } from '../host.ts';
import { NEW_REPOSITORY_URL, newTokenUrl, parseRepository, publishToGitHub, type Published } from '../publish/github.ts';
import { buildSite, sizeOf, zipSite, type SiteFiles } from '../publish/site.ts';
import { messageOf, type EditorStore } from '../store.ts';
import { Field } from './fields.tsx';

/** Remembered until the tab closes and never written anywhere, because the token can change the author's repository. */
const remembered = { repository: '', token: '' };

export function Publish({ store, onClose }: { store: EditorStore; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [address, setAddress] = useState(remembered.repository);
  const [token, setToken] = useState(remembered.token);
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [published, setPublished] = useState<Published | null>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);

  const marked = store.state.steps.filter((_, i) => store.state.results[i]?.mark);
  // The player is large, so it is fetched only when someone publishes.
  const site = useMemo(async (): Promise<SiteFiles> => {
    const player = await import('virtual:veyra-player');
    return buildSite(store.toShow(), store.files, player.default);
  }, [store]);
  const [size, setSize] = useState('');
  useEffect(() => { site.then((s) => setSize(`${(sizeOf(s) / 1024 / 1024).toFixed(1)} MB`), (e) => setError(messageOf(e))); }, [site]);

  const run = async (first: string, work: (files: SiteFiles) => Promise<void>) => {
    setError(''); setPublished(null); setStep(first);
    try { await work(await site); } catch (e) { setError(messageOf(e)); }
    setStep('');
  };
  const repository = parseRepository(address);
  const publish = () => run('Starting', async (files) => {
    if (!repository) throw new Error('Write the repository as your-name/repository-name.');
    if (!token.trim()) throw new Error('Paste a token first. The link above makes one.');
    Object.assign(remembered, { repository: address, token });
    setPublished(await publishToGitHub(repository, token.trim(), files, setStep));
  });

  return (
    <dialog ref={dialog} className="publish" onClose={onClose} aria-labelledby="publish-title">
      <h2 id="publish-title">Publish</h2>
      {marked.length > 0 && <div className="marked" role="note">
        <p>{marked.length === 1 ? 'One step does' : `${marked.length} steps do`} not fit any more, so the page is made without {marked.length === 1 ? 'it' : 'them'}:</p>
        <ul>{marked.slice(0, 5).map((s) => <li key={s.id}>{s.label}</li>)}{marked.length > 5 && <li>and {marked.length - 5} more</li>}</ul>
      </div>}
      <section>
        <h3>Download the site</h3>
        <p className="quiet">A folder for any web host{size && `, ${size} before compression`}. It is yours: it needs no account and never contacts Veyra.</p>
        <button disabled={!!step} onClick={() => run('Packing the site', async (files) => saveFile(store.fileName('-site.zip'), zipSite(files)))}>Download the site</button>
      </section>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void publish(); }}>
        <h3>Put it on GitHub Pages</h3>
        <ol>
          <li><a href={NEW_REPOSITORY_URL} target="_blank" rel="noreferrer">Make a public repository</a>, or use one you have.</li>
          <li>
            <Field label="Repository">
              {(id) => <input id={id} value={address} placeholder="your-name/my-page" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                onChange={(e) => setAddress(e.target.value)} />}
            </Field>
          </li>
          <li><a href={newTokenUrl(repository)} target="_blank" rel="noreferrer">Make a token</a>. Under Repository access, choose only this repository.</li>
          <li>
            <Field label="Token">
              {(id) => <input id={id} type="password" value={token} autoComplete="off" onChange={(e) => setToken(e.target.value)} />}
            </Field>
            <p className="quiet">Veyra sends the token only to GitHub and forgets it when you close this tab.</p>
          </li>
        </ol>
        <button className="primary" disabled={!!step}>Publish to GitHub</button>
      </form>
      <div role="status">
        {step && <p>{step}</p>}
        {published && !published.settingsUrl && (
          <p className="good">Published. It can take a minute to appear at <a href={published.url} target="_blank" rel="noreferrer">{published.url}</a></p>
        )}
        {published?.settingsUrl && (
          <div className="good">
            <p>Your files are on GitHub. One step is left, once for each repository:</p>
            <p>Open <a href={published.settingsUrl} target="_blank" rel="noreferrer">Pages settings</a>, choose the branch <strong>gh-pages</strong> and the folder <strong>/ (root)</strong>, and press Save.</p>
            {published.isPrivate && <p>This repository is private. On GitHub's free plan, make it public first.</p>}
            <p>Your page will then be at <a href={published.url} target="_blank" rel="noreferrer">{published.url}</a></p>
          </div>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row"><button onClick={() => dialog.current?.close()}>Close</button></div>
    </dialog>
  );
}
