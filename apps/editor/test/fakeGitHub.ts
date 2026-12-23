import { createHash } from 'node:crypto';

/** The part of GitHub's API that publishing uses, kept in memory. */
export interface FakeRepository {
  empty: boolean; private: boolean;
  branches: Map<string, string>;
  commits: Map<string, { tree: string; parents: string[] }>;
  trees: Map<string, Map<string, string>>;
  blobs: Map<string, Buffer>;
  pages: { source: { branch: string; path: string }; html_url: string } | null;
}
export const TOKEN = 'github_pat_test';

const sha = (type: string, bytes: Buffer) => createHash('sha1').update(`${type} ${bytes.length}\0`).update(bytes).digest('hex');

export class FakeGitHub {
  repositories = new Map<string, FakeRepository>();
  uploads = 0;
  /** Runs before each request, to break something or change it behind the publisher's back. */
  before: (method: string, path: string) => void = () => {};

  add(name: string, options: Partial<FakeRepository> = {}): FakeRepository {
    const repository: FakeRepository = {
      empty: false, private: false, branches: new Map(), commits: new Map(), trees: new Map(), blobs: new Map(), pages: null, ...options,
    };
    this.repositories.set(name, repository);
    return repository;
  }

  /** The files on a branch, as a web host would serve them. */
  files(name: string, branch = 'gh-pages'): Map<string, Buffer> {
    const r = this.repositories.get(name)!;
    const tree = r.trees.get(r.commits.get(r.branches.get(branch)!)!.tree)!;
    return new Map([...tree].map(([path, id]) => [path, r.blobs.get(id)!]));
  }

  commit(r: FakeRepository, branch: string, files: Record<string, string>): string {
    const tree = new Map(Object.entries(files).map(([path, text]) => [path, this.#blob(r, Buffer.from(text))]));
    const id = this.#commit(r, this.#tree(r, tree), [r.branches.get(branch) ?? []].flat());
    r.branches.set(branch, id);
    return id;
  }

  handle(method: string, url: string, authorization: string | undefined, body: any): { status: number; data: unknown } {
    const { pathname } = new URL(url);
    const [, , owner, name, ...rest] = pathname.split('/');
    const path = rest.join('/');
    this.before(method, path);
    const no = (status: number, message: string) => ({ status, data: { message } });
    if (authorization !== `Bearer ${TOKEN}`) return no(401, 'Bad credentials');
    const r = this.repositories.get(`${owner}/${name}`);
    if (!r) return no(404, 'Not Found');
    if (path === '') return { status: 200, data: { private: r.private } };
    if (path === 'pages') return r.pages ? { status: 200, data: r.pages } : no(404, 'Not Found');
    if (path === 'contents/README.md' && method === 'PUT') {
      r.empty = false;
      this.commit(r, 'main', { 'README.md': Buffer.from(body.content, 'base64').toString() });
      return { status: 201, data: {} };
    }
    if (r.empty) return no(409, 'Git Repository is empty.');
    if (method === 'GET' && path.startsWith('git/ref/heads/')) {
      const head = r.branches.get(path.slice('git/ref/heads/'.length));
      return head ? { status: 200, data: { object: { sha: head } } } : no(404, 'Not Found');
    }
    if (method === 'GET' && path.startsWith('git/trees/')) {
      const tree = r.trees.get(r.commits.get(path.slice('git/trees/'.length))!.tree)!;
      return { status: 200, data: { tree: [...tree].map(([p, id]) => ({ path: p, sha: id, type: 'blob' })) } };
    }
    if (method === 'POST' && path === 'git/blobs') {
      this.uploads++;
      return { status: 201, data: { sha: this.#blob(r, Buffer.from(body.content, body.encoding)) } };
    }
    if (method === 'POST' && path === 'git/trees') {
      for (const e of body.tree) if (!r.blobs.has(e.sha)) return no(422, `no blob ${e.sha} for ${e.path}`);
      return { status: 201, data: { sha: this.#tree(r, new Map(body.tree.map((e: any) => [e.path, e.sha]))) } };
    }
    if (method === 'POST' && path === 'git/commits') return { status: 201, data: { sha: this.#commit(r, body.tree, body.parents) } };
    if (method === 'POST' && path === 'git/refs') {
      const branch = body.ref.replace('refs/heads/', '');
      if (r.branches.has(branch)) return no(422, 'Reference already exists');
      r.branches.set(branch, body.sha);
      return { status: 201, data: {} };
    }
    if (method === 'PATCH' && path.startsWith('git/refs/heads/')) {
      const branch = path.slice('git/refs/heads/'.length);
      if (!body.force && !r.commits.get(body.sha)!.parents.includes(r.branches.get(branch)!)) return no(422, 'Update is not a fast forward');
      r.branches.set(branch, body.sha);
      return { status: 200, data: {} };
    }
    throw new Error(`The stand-in for GitHub does not know ${method} ${path}`);
  }

  #blob(r: FakeRepository, bytes: Buffer): string {
    const id = sha('blob', bytes);
    r.blobs.set(id, bytes);
    return id;
  }
  #tree(r: FakeRepository, tree: Map<string, string>): string {
    const id = sha('tree', Buffer.from(JSON.stringify([...tree])));
    r.trees.set(id, tree);
    return id;
  }
  #commit(r: FakeRepository, tree: string, parents: string[]): string {
    const id = sha('commit', Buffer.from(JSON.stringify([tree, parents, r.commits.size])));
    r.commits.set(id, { tree, parents });
    return id;
  }
}
