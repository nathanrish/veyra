import { SITE_MARKER, type SiteFiles } from './site.ts';

/**
 * Puts a site on a repository's gh-pages branch. The branch moves in the last step, so a failure
 * before then leaves the published page exactly as it was.
 */

const API = 'https://api.github.com';
const BRANCH = 'gh-pages';

export interface Repository { owner: string; name: string }
export interface Published {
  /** Where the page is, or will be once Pages is on. */
  url: string;
  /** Where to turn Pages on, when it is not showing this branch yet. */
  settingsUrl: string | null;
  /** Free GitHub accounts only publish from public repositories. */
  isPrivate: boolean;
}

/** Accepts "name/repository" or the repository's address. */
export function parseRepository(input: string): Repository | null {
  const match = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100}?)(?:\.git)?\/?$/i.exec(input.trim());
  return match && !/^\.+$/.test(match[2]!) ? { owner: match[1]!, name: match[2]! } : null;
}

/** GitHub's own form, filled in with the least access that works. */
export function newTokenUrl(repository: Repository | null): string {
  const fields = new URLSearchParams({
    name: 'Veyra publishing', description: 'Lets Veyra publish a page to one repository',
    expires_in: '30', contents: 'write', pages: 'read', ...(repository ? { target_name: repository.owner } : {}),
  });
  return `https://github.com/settings/personal-access-tokens/new?${fields}`;
}
export const NEW_REPOSITORY_URL = 'https://github.com/new?visibility=public';

interface TreeEntry { path: string; sha: string; type: string }

export async function publishToGitHub(repository: Repository, token: string, site: SiteFiles, onStep: (text: string) => void): Promise<Published> {
  const { owner, name } = repository;
  const label = `${owner}/${name}`;
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> => {
    let response: Response;
    try {
      response = await fetch(`${API}/repos/${owner}/${name}${path}`, {
        method, cache: 'no-store', // GitHub lets browsers reuse answers for a minute, which could hide someone's change.
        headers: {
          Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new Error('GitHub could not be reached. Check your connection, then publish again.');
    }
    const { status } = response;
    if (status === 401) throw new Error('GitHub did not accept the token. It may be incomplete or out of date. Make a new one and paste it in.');
    if (status === 429 || (status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
      throw new Error('GitHub is limiting how often you can publish. Wait an hour, then try again.');
    }
    if (status >= 500) throw new Error('GitHub is having trouble right now. Try again in a few minutes.');
    return { status, data: await response.json().catch(() => null) };
  };
  /** For calls that must work once the repository is known to be there. */
  const must = async (method: string, path: string, body?: unknown): Promise<any> => {
    const { status, data } = await call(method, path, body);
    if (status < 300) return data;
    if (status === 403 || status === 404) {
      throw new Error(`The token may not change ${label}. Make one that includes this repository, with Contents set to "Read and write".`);
    }
    throw new Error(`GitHub refused the change: ${data?.message ?? `error ${status}`}`);
  };

  onStep('Checking the repository');
  const about = await call('GET', '');
  if (about.status !== 200) {
    throw new Error(`There is no repository ${label} that this token can see. Check the name, and that the token includes it.`);
  }

  let head = await call('GET', `/git/ref/heads/${BRANCH}`);
  if (head.status === 409) { // An empty repository cannot take files until it has a first commit.
    await must('PUT', '/contents/README.md', {
      message: 'Start the repository', content: base64(new TextEncoder().encode(`# ${name}\n\nThe page is on the ${BRANCH} branch.\n`)),
    });
    head = await call('GET', `/git/ref/heads/${BRANCH}`);
  }
  if (head.status !== 200 && head.status !== 404) throw new Error(`The token may not read ${label}. Make one that includes this repository.`);
  const parent: string | null = head.status === 200 ? head.data.object.sha : null;

  let before: TreeEntry[] = [];
  if (parent) {
    before = (await must('GET', `/git/trees/${parent}?recursive=1`)).tree;
    if (!before.some((e) => e.path === SITE_MARKER)) {
      throw new Error(`${label} already has a ${BRANCH} branch that Veyra did not make, so nothing was changed. Choose another repository.`);
    }
  }

  const known = new Set(before.map((e) => e.sha));
  const tree: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = [];
  const add = (path: string, sha: string) => tree.push({ path, mode: '100644', type: 'blob', sha });
  // Pages keeps a custom domain in this file.
  const domain = before.find((e) => e.path === 'CNAME');
  if (domain) add('CNAME', domain.sha);
  // Without .nojekyll, GitHub processes the files and may drop some.
  const files = [...site, ['.nojekyll', new Uint8Array()] as const];
  let done = 0;
  for (const [path, bytes] of files) {
    onStep(`Uploading file ${++done} of ${files.length}`);
    let sha = await blobSha(bytes);
    if (!known.has(sha)) sha = (await must('POST', '/git/blobs', { content: base64(bytes), encoding: 'base64' })).sha;
    add(path, sha);
  }

  onStep('Publishing');
  const { sha: treeSha } = await must('POST', '/git/trees', { tree });
  const commit = await must('POST', '/git/commits', { message: 'Publish from Veyra', tree: treeSha, parents: parent ? [parent] : [] });
  const moved = parent
    ? await call('PATCH', `/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: false })
    : await call('POST', '/git/refs', { ref: `refs/heads/${BRANCH}`, sha: commit.sha });
  if (moved.status === 422 || moved.status === 409) throw new Error('Someone else published to this repository at the same moment. Publish again to replace their version.');
  if (moved.status >= 300) throw new Error(`The token may not change ${label}. Make one with Contents set to "Read and write".`);

  // The files are up. Trouble from here on must not read as a failed publish.
  const usual = name.toLowerCase() === `${owner.toLowerCase()}.github.io` ? `https://${name.toLowerCase()}/` : `https://${owner.toLowerCase()}.github.io/${name}/`;
  const pages = await call('GET', '/pages').catch(() => null);
  const showing = pages?.status === 200 && pages.data?.source?.branch === BRANCH && pages.data.source.path === '/';
  return {
    url: showing ? pages.data.html_url ?? usual : usual,
    settingsUrl: showing ? null : `https://github.com/${owner}/${name}/settings/pages`,
    isPrivate: about.data.private === true,
  };
}

/** The id git gives a file, so one that is already there need not be sent again. */
async function blobSha(bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${bytes.byteLength}\0`);
  const all = new Uint8Array(header.length + bytes.byteLength);
  all.set(header);
  all.set(bytes, header.length);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', all)), (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  // In pieces, because a call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
