import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseScene, type Scene } from '@veyra/core';
import { siteHtml } from '@veyra/player/site';
import { newTokenUrl, parseRepository, publishToGitHub } from '../src/publish/github.ts';
import { buildSite, SITE_MARKER } from '../src/publish/site.ts';
import { FakeGitHub, TOKEN } from './fakeGitHub.ts';

const scene: Scene = parseScene(JSON.parse(readFileSync('apps/demo/public/scene.json', 'utf8')));
const models = new Map([['assets/robot.glb', new Uint8Array(readFileSync('apps/demo/public/assets/robot.glb')).buffer]]);
const site = (s = scene) => buildSite(s, models, { 'veyra.js': 'player', 'LICENSES.txt': 'licences' });

describe('the published page', () => {
  it('P3-02 shows what was typed as text, never as markup', () => {
    const nasty = '</title><script>alert(1)</script><img src=x onerror="alert(1)">';
    const html = siteHtml(parseScene({
      ...scene, name: nasty, page: { description: `"${nasty}`, sections: [{ heading: nasty, text: nasty }] },
    }));
    expect(html).not.toMatch(/<script>|<img|onerror="/);
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html.match(/&#60;img/g)!.length).toBeGreaterThan(4);
  });
});

describe('publishing to GitHub', () => {
  const me = { owner: 'ada', name: 'page' };
  let github: FakeGitHub;
  let online = true;
  beforeEach(() => {
    github = new FakeGitHub();
    online = true;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!online) throw new TypeError('Failed to fetch');
      const { status, data } = github.handle(init.method!, url, (init.headers as Record<string, string>).Authorization, init.body && JSON.parse(init.body as string));
      return new Response(JSON.stringify(data), { status });
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const publish = (s = site(), token = TOKEN) => publishToGitHub(me, token, s, () => {});
  const paths = () => [...github.files('ada/page').keys()].sort();

  it.each([['a repository with files', false], ['an empty repository', true]])('P3-13 puts the same files in %s', async (_name, empty) => {
    const r = github.add('ada/page', { empty });
    if (!empty) github.commit(r, 'main', { 'notes.txt': 'mine' });
    await publish();
    const there = github.files('ada/page');
    for (const [path, bytes] of site()) expect(there.get(path)?.equals(bytes), path).toBe(true);
    expect(paths()).toEqual([...site().keys(), '.nojekyll'].sort());
    if (!empty) expect([...github.files('ada/page', 'main').keys()]).toEqual(['notes.txt']);
  });

  it('P3-14 publishes again: old files go, the domain stays, unchanged files are not sent', async () => {
    const r = github.add('ada/page');
    await publish();
    const first = r.branches.get('gh-pages')!;
    github.commit(r, 'gh-pages', { ...Object.fromEntries([...github.files('ada/page')].map(([p, b]) => [p, b.toString('latin1')])), CNAME: 'ada.example' });
    await publish(); // The line above changed the model's bytes, so this puts them right.
    github.uploads = 0;
    const bare = parseScene({ ...scene, assets: [], nodes: [], timelines: [], interactions: [] });
    await publish(site(bare));
    expect(github.uploads).toBe(1); // Only scene.json differs.
    expect(paths()).toContain('CNAME');
    expect(paths()).not.toContain('assets/robot.glb');
    expect(r.commits.get(r.commits.get(r.branches.get('gh-pages')!)!.parents[0]!)).toBeDefined();
    expect(r.commits.has(first)).toBe(true);
  });

  it('P3-15 refuses a branch it did not make', async () => {
    const r = github.add('ada/page');
    const theirs = github.commit(r, 'gh-pages', { 'index.html': 'my blog' });
    await expect(publish()).rejects.toThrow(/did not make/);
    expect(r.branches.get('gh-pages')).toBe(theirs);
    expect(github.uploads).toBe(0);
  });

  it('P3-16 gives the address when Pages is on, and the setting when it is not', async () => {
    const r = github.add('ada/page', { private: true });
    expect(await publish()).toEqual({ url: 'https://ada.github.io/page/', settingsUrl: 'https://github.com/ada/page/settings/pages', isPrivate: true });
    r.pages = { source: { branch: 'main', path: '/' }, html_url: 'https://ada.github.io/page/' };
    expect((await publish()).settingsUrl).not.toBeNull();
    r.pages = { source: { branch: 'gh-pages', path: '/' }, html_url: 'https://ada.example/' };
    expect(await publish()).toMatchObject({ url: 'https://ada.example/', settingsUrl: null });
  });

  it('P3-17 says what to do when something is wrong, and leaves the page as it was', async () => {
    await expect(publish()).rejects.toThrow(/no repository ada\/page that this token can see/);
    const r = github.add('ada/page');
    await expect(publish(site(), 'wrong')).rejects.toThrow(/did not accept the token/);
    await publish();
    const good = r.branches.get('gh-pages');
    github.before = (_method, path) => { if (path === 'git/trees') online = false; };
    await expect(publish(site({ ...scene, name: 'Two' }))).rejects.toThrow(/could not be reached/);
    expect(r.branches.get('gh-pages')).toBe(good);
    online = true;
    let theirs = '';
    github.before = (_method, path) => {
      if (path === 'git/commits') theirs = github.commit(r, 'gh-pages', { [SITE_MARKER]: '{}' });
    };
    await expect(publish(site({ ...scene, name: 'Three' }))).rejects.toThrow(/Publish again/);
    expect(r.branches.get('gh-pages')).toBe(theirs);
    github.before = (_method, path) => { if (path === 'pages') online = false; };
    expect((await publish()).settingsUrl).not.toBeNull(); // The files went up, so this is not a failure.
  });

  it('reads repository names and addresses, and nothing else', () => {
    for (const ok of ['ada/page', ' https://github.com/ada/page.git ', 'github.com/ada/page/']) expect(parseRepository(ok), ok).toEqual(me);
    for (const bad of ['', 'ada', 'ada/..', 'ada/page/tree', 'https://evil.example/ada/page', 'ada/pa?ge', '../ada/page']) expect(parseRepository(bad), bad).toBeNull();
  });

  it('P3-18 asks for no more access than it needs', () => {
    const fields = new URL(newTokenUrl(me)).searchParams;
    expect([fields.get('contents'), fields.get('pages'), fields.get('administration'), fields.get('target_name')]).toEqual(['write', 'read', null, 'ada']);
  });
});

describe('releases', () => {
  it('P3-21 the live branch moves only after every test has passed', () => {
    const workflow = readFileSync('.github/workflows/verify.yml', 'utf8');
    const release = workflow.slice(workflow.indexOf('  release:'));
    expect(release).toMatch(/needs: verify/);
    expect(release).toMatch(/git push origin "\$GITHUB_SHA:refs\/heads\/main"/);
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    for (const part of ['check', 'spec', 'build', 'size', 'e2e']) expect(scripts.verify).toContain(`npm run ${part}`);
    for (const suite of ['demo', 'editor', 'timeline', 'publish', 'game', 'site', 'monkey']) expect(scripts.e2e).toContain(`node e2e/${suite}.mjs`);
  });
});
