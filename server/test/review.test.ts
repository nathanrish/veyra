import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Access } from '../access.js';
import { People, type Sql } from '../people.js';
import { LocalFiles } from '../review/localFiles.js';
import { Review } from '../review/review.js';
import { LARGEST, ROOM, SHARE } from '../review/shapes.js';
import { FakeSignIn } from './fakeGitHub.js';

const SITE = 'https://veyra.test';
const db = new PGlite();
let github: FakeSignIn, access: Access, files: LocalFiles, now: number;

beforeEach(async () => {
  await db.query('drop table if exists people, review_projects, review_members, review_keys, review_items, review_versions, review_uses, review_decisions, review_comments, review_places cascade');
  github = new FakeSignIn('client', 'secret');
  now = Date.UTC(2026, 11, 28);
  const sql: Sql = async (strings, ...values) => (await db.sql(strings, ...values)).rows;
  files = new LocalFiles(() => SITE, () => now);
  access = new Access({ people: new People(sql), review: new Review(sql, files, () => now), clientId: 'client', clientSecret: 'secret', adminId: 1, fetch: github.fetch as typeof fetch, now: () => now });
  vi.spyOn(console, 'error').mockImplementation((...what) => { throw new Error(what.join(' ')); });
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => db.close());

type Answer = { status: number; body: any };
class Someone {
  jar = new Map<string, string>();
  constructor(readonly key?: string) {}
  async send(path: string, method = 'GET', body?: unknown, origin: string | null = SITE): Promise<Answer & { to: string | null }> {
    const headers = new Headers(this.key ? { authorization: `Bearer ${this.key}` } : { cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') });
    if (origin && method !== 'GET' && !this.key) headers.set('origin', origin);
    const response = await access.handle(new Request(new URL(path, SITE), { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
    for (const c of response.headers.getSetCookie()) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!; this.jar.set(k!, v!); }
    return { status: response.status, to: response.headers.get('location'), body: await response.json().catch(() => null) };
  }
  ask = (path: string, method?: string, body?: unknown) => this.send(`/api/review/${path}`, method, body);
  async good(path: string, method?: string, body?: unknown) {
    const { status, body: said } = await this.ask(path, method, body);
    expect([path, status, said]).toEqual([path, 200, said]);
    return said;
  }
  async signIn(id: number, login: string, back = '') {
    github.user = { ...github.user, id, login };
    const start = await this.send(`/api/auth/start${back && `?back=${encodeURIComponent(back)}`}`);
    return this.send(github.authorize(start.to!));
  }
}
const person = async (id: number, login: string) => { const p = new Someone(); await p.signIn(id, login); return p; };
/** The admin, who needs no approval, with a project. */
const lead = async () => {
  const ada = await person(1, 'Ada');
  return { ada, project: (await ada.good('projects', 'POST', { name: 'Courtyard' })).id as string };
};
const MANIFEST = { fps: 24, first: 1001, last: 1048, zero: 0, together: true };
const FILE = new Uint8Array(50).fill(7);
const put = async (upload: { url: string; headers: Record<string, string> }, body = FILE) =>
  files.handle(new Request(upload.url, { method: 'PUT', headers: upload.headers, body }));
const deliver = async (who: Someone, base: string, wanted: object) => {
  const sent = await who.good(`${base}versions`, 'POST', { file: 'glb', size: FILE.length, manifest: MANIFEST, ...wanted });
  expect((await put(sent.upload)).status).toBe(200);
  return who.good(`${base}versions/${sent.version}/finish`, 'POST');
};
const spot = { on: '3d', frame: 1010, object: 'a', path: '', name: 'Head', part: 0, triangle: 4, inside: [0.2, 0.3, 0.5], mesh: 'x', rest: [0, 1, 0], facing: [0, 1, 0], size: 2, view: { position: [0, 1, 5], target: [0, 1, 0], camera: false, fov: 35, aspect: 1.5 } };
const comment = { text: 'The ear is too long.', anchor: spot };
const everything = async () => {
  const all = [];
  for (const t of ['projects', 'members', 'keys', 'items', 'versions', 'uses', 'decisions', 'comments', 'places']) all.push(...(await db.query(`select * from review_${t}`)).rows);
  return all;
};

describe('models and shots', () => {
  it('P17-01 P17-03 P17-09 P17-17 P17-25 P17-26 keeps versions, decisions and order apart for every item', async () => {
    const { ada, project } = await lead();
    const base = `projects/${project}/`;
    const knight = await deliver(ada, base, { kind: 'model', name: 'Knight' });
    expect(knight.number).toBe(1);
    await deliver(ada, base, { kind: 'model', name: 'Lantern' });
    for (const name of ['010', '020', '030']) await ada.good(`${base}items`, 'POST', { kind: 'shot', name, sequence: 'Night', first: 1, last: 48 });
    expect(await ada.ask(`${base}items`, 'POST', { kind: 'shot', name: '010' })).toMatchObject({ status: 409, body: { problem: 'name' } });
    expect(await ada.ask(`${base}items`, 'POST', { kind: 'shot', name: '040', first: 9, last: 3 })).toMatchObject({ status: 400, body: { problem: 'range' } });

    await ada.good(`${base}versions/${knight.version}/decision`, 'POST', { state: 'changes' });
    await ada.good(`${base}versions/${knight.version}/decision`, 'POST', { state: 'approved' });
    let page = await ada.good(`projects/${project}`);
    expect(page.items.map((i: any) => [i.kind, i.name, i.tracks['3d']?.number, i.tracks['3d']?.decision])).toEqual([
      ['model', 'Knight', 1, 'approved'], ['model', 'Lantern', 1, null], ['shot', '010', undefined, undefined], ['shot', '020', undefined, undefined], ['shot', '030', undefined, undefined]]);

    // By name, whatever the case, it is the same knight, and a new version starts without a decision.
    const second = await deliver(ada, base, { kind: 'model', name: 'knight', note: 'Shorter ears' });
    expect(second).toMatchObject({ item: knight.item, number: 2 });
    expect(await ada.good(`${base}versions/${second.version}/finish`, 'POST')).toMatchObject({ number: 2 });
    const { versions } = await ada.good(`${base}items/${knight.item}`);
    expect(versions.map((v: any) => [v.number, v.note, v.decisions.map((d: any) => [d.state, d.by])])).toEqual([[2, 'Shorter ears', []], [1, null, [['approved', 'Ada'], ['changes', 'Ada']]]]);

    // The other track counts for itself.
    const shot = page.items[2].id;
    const render = await deliver(ada, base, { item: shot, file: 'mp4' });
    expect(render.number).toBe(1);
    await ada.good(`${base}versions/${render.version}/decision`, 'POST', { state: 'approved' });
    expect((await deliver(ada, base, { item: shot })).number).toBe(1);
    page = await ada.good(`projects/${project}`);
    expect(page.items[2]).toMatchObject({ first: 1001, last: 1048, tracks: { '3d': { decision: null }, render: { decision: 'approved' } } });

    const order = async () => (await ada.good(`projects/${project}`)).items.filter((i: any) => i.kind === 'shot').map((i: any) => i.name);
    await ada.good(`${base}items/${page.items[4].id}`, 'POST', { move: 'up' });
    expect(await order()).toEqual(['010', '030', '020']);
    await ada.good(`${base}items/${page.items[4].id}`, 'POST', { move: 'up' });
    await ada.good(`${base}items/${page.items[4].id}`, 'POST', { move: 'up' });
    expect(await order()).toEqual(['030', '010', '020']);
    expect(await ada.ask(`${base}items/${shot}`, 'POST', { name: '020' })).toMatchObject({ status: 409 });
  });

  it('P17-09 finishes two versions at the same moment with two numbers', async () => {
    const { ada, project } = await lead();
    const base = `projects/${project}/`;
    const sent = await Promise.all([1, 2, 3].map(() => ada.good(`${base}versions`, 'POST', { kind: 'model', name: 'Knight', file: 'glb', size: 50, manifest: MANIFEST })));
    expect(new Set(sent.map((s) => s.item)).size).toBe(1);
    await Promise.all(sent.map((s) => put(s.upload)));
    const done = await Promise.all(sent.map((s) => ada.good(`${base}versions/${s.version}/finish`, 'POST')));
    expect(done.map((d) => d.number).sort()).toEqual([1, 2, 3]);
    expect((await put(sent[0].upload)).status).toBe(400); // What was sent stays as it is.
  });

  it('P17-11 P17-27 says which models are in a shot, and only real ones of this project', async () => {
    const { ada, project } = await lead();
    const other = (await ada.good('projects', 'POST', { name: 'Other' })).id;
    const base = `projects/${project}/`;
    const knight = await deliver(ada, base, { kind: 'model', name: 'Knight' });
    await deliver(ada, base, { item: knight.item });
    const foreign = await deliver(ada, `projects/${other}/`, { kind: 'model', name: 'Spy' });
    const shot = await deliver(ada, base, { kind: 'shot', name: '010', uses: [
      { item: knight.item, version: 1 }, { item: knight.item, version: 1, changed: true }, { item: knight.item, version: 9 }, { item: foreign.item, version: 1 }, { item: 'nothing', version: 1 }] });
    const page = await ada.good(`projects/${project}`);
    expect(page.items.find((i: any) => i.id === shot.item).uses).toEqual([{ item: knight.item, number: 1, changed: true }]);
    // The newest version of the shot is what counts.
    await deliver(ada, base, { item: shot.item, uses: [{ item: knight.item, version: 2 }] });
    const { others } = await ada.good(`${base}items/${knight.item}`);
    expect(others.find((o: any) => o.id === shot.item)).toMatchObject({ uses: [{ item: knight.item, number: 2, changed: false }], newest: { '3d': { number: 2 }, render: null } });
  });
});

describe('comments', () => {
  it('P17-21 P17-22 are opened, fixed, accepted and pinned again, with a name each time', async () => {
    const { ada, project } = await lead();
    const base = `projects/${project}/`;
    await ada.good(`${base}members`, 'POST', { login: '@Bob' });
    const bob = await person(2, 'Bob');
    const one = await deliver(ada, base, { kind: 'model', name: 'Knight' });
    const { id } = await bob.good(`${base}versions/${one.version}/comments`, 'POST', comment);
    expect((await ada.good(`projects/${project}`)).items[0].open).toBe(1);
    await ada.good(`${base}comments/${id}/state`, 'POST', { state: 'fixed' });
    const two = await deliver(ada, base, { item: one.item });
    const again = { ...spot, triangle: 9 };
    expect(await bob.ask(`${base}comments/${id}/place`, 'POST', { version: one.version, anchor: again })).toMatchObject({ status: 400 });
    expect(await bob.ask(`${base}comments/${id}/place`, 'POST', { version: two.version, anchor: { on: 'render', frame: 1, x: 0, y: 0 } })).toMatchObject({ status: 400 });
    await bob.good(`${base}comments/${id}/place`, 'POST', { version: two.version, anchor: again });
    const { comments: [c] } = await bob.good(`${base}items/${one.item}`);
    expect(c).toMatchObject({ text: comment.text, by: 'Bob', state: 'fixed', stateBy: 'Ada', number: 1, places: [{ number: 1, anchor: spot }, { number: 2, anchor: again, by: 'Bob' }] });
    await bob.good(`${base}comments/${id}/state`, 'POST', { state: 'accepted' });
    expect((await ada.good(`projects/${project}`)).items[0].open).toBe(0);
    for (const wrong of [{ text: '' }, { text: 'x'.repeat(2001) }, { picture: 'data:text/html,hi' }, { anchor: { ...spot, frame: 1.5 } }, { anchor: { ...spot, rest: [0, 0, null] } }]) {
      expect(await bob.ask(`${base}versions/${one.version}/comments`, 'POST', { ...comment, ...wrong })).toMatchObject({ status: 400 });
    }
  });
});

describe('who may do what', () => {
  it('P17-04 P17-05 P17-13 a stranger finds nothing, whatever they try', async () => {
    const { ada, project } = await lead();
    const base = `projects/${project}/`;
    const one = await deliver(ada, base, { kind: 'model', name: 'Knight' });
    const { id } = await ada.good(`${base}versions/${one.version}/comments`, 'POST', comment);
    const ways: [string, string, unknown?][] = [
      [`projects/${project}`, 'GET'], [`projects/${project}`, 'DELETE'], [`${base}members`, 'POST', { login: 'mallory' }], [`${base}members/ada`, 'DELETE'], [`${base}keys`, 'POST', { name: 'x' }], [`${base}keys/x`, 'DELETE'],
      [`${base}items`, 'POST', { kind: 'model', name: 'x' }], [`${base}items/${one.item}`, 'GET'], [`${base}items/${one.item}`, 'POST', { name: 'x' }], [`${base}items/${one.item}`, 'DELETE'],
      [`${base}versions`, 'POST', { kind: 'model', name: 'x', file: 'glb', size: 5, manifest: MANIFEST }], [`${base}versions/${one.version}/finish`, 'POST'], [`${base}versions/${one.version}/file`, 'GET'],
      [`${base}versions/${one.version}/picture`, 'POST', { picture: 'data:image/jpeg;base64,AAAA' }], [`${base}versions/${one.version}/decision`, 'POST', { state: 'approved' }], [`${base}versions/${one.version}/comments`, 'POST', comment],
      [`${base}comments/${id}/state`, 'POST', { state: 'fixed' }], [`${base}comments/${id}/place`, 'POST', { version: one.version, anchor: spot }],
    ];
    const before = await everything();
    const mallory = await person(3, 'Mallory');
    // A project of their own does not help with what belongs to this one.
    await mallory.send('/api/people'); await ada.send('/api/people', 'POST', { id: 3, status: 'approved' });
    const own = (await mallory.good('projects', 'POST', { name: 'Mine' })).id;
    for (const [path, method, body] of ways) {
      expect([path, await mallory.ask(path, method, body)]).toMatchObject([path, { status: 404, body: { problem: 'missing' } }]);
      if (path !== `projects/${project}` && !/(members|items|keys|versions)$/.test(path) && !/(keys\/x)$/.test(path)) {
        expect([path, (await mallory.ask(path.replace(project, own), method, body)).status]).toEqual([path, 404]);
      }
      expect((await new Someone().ask(path, method, body)).status).toBe(401);
      if (method !== 'GET') expect(await ada.send(`/api/review/${path}`, method, body, 'https://evil.test')).toMatchObject({ status: 403, body: { problem: 'origin' } });
    }
    await mallory.good(`projects/${own}`, 'DELETE');
    expect(await everything()).toEqual(before);
    expect(await mallory.good('projects')).toEqual([]);
  });

  it('P17-04 P17-05 P17-13 members come in by name, need no approval, and lose everything when removed', async () => {
    const { ada, project } = await lead();
    await ada.good(`projects/${project}/members`, 'POST', { login: 'BOB' });
    const bob = await person(2, 'Bob');
    expect(await bob.good('projects')).toMatchObject([{ name: 'Courtyard', mine: false }]);
    expect(await bob.ask('projects', 'POST', { name: 'x' })).toMatchObject({ status: 403, body: { problem: 'approval' } });
    expect(await bob.ask(`projects/${project}`, 'DELETE')).toMatchObject({ status: 403, body: { problem: 'maker' } });
    expect(await bob.ask(`projects/${project}/members/ada`, 'DELETE')).toMatchObject({ status: 403, body: { problem: 'maker' } });
    const { key } = await bob.good(`projects/${project}/keys`, 'POST', { name: 'Studio computer' });
    expect((await new Someone(key).good('sender')).login).toBe('bob');
    // Someone else takes over Bob's old GitHub name.
    const thief = await person(4, 'Bob');
    expect(await thief.good('projects')).toEqual([]);
    await ada.good(`projects/${project}/members/bob`, 'DELETE');
    expect(await bob.ask(`projects/${project}`)).toMatchObject({ status: 404 });
    expect(await new Someone(key).ask('sender')).toMatchObject({ status: 401 });
  });

  it('P17-13 a key sends to its own project and does nothing else', async () => {
    const { ada, project } = await lead();
    const other = (await ada.good('projects', 'POST', { name: 'Other' })).id;
    const hidden = await deliver(ada, `projects/${other}/`, { kind: 'model', name: 'Secret' });
    const { key } = await ada.good(`projects/${project}/keys`, 'POST', { name: 'Laptop' });
    expect(JSON.stringify(await everything())).not.toContain(key);
    const blender = new Someone(key);
    const sent = await deliver(blender, 'sender/', { kind: 'model', name: 'Knight' });
    expect(await blender.good('sender')).toMatchObject({ project: { id: project, name: 'Courtyard' }, items: [{ id: sent.item, name: 'Knight', versions: { '3d': 1, render: 0 } }] });
    expect(await blender.ask('sender/versions', 'POST', { item: hidden.item, file: 'glb', size: 5, manifest: MANIFEST })).toMatchObject({ status: 404 });
    for (const path of ['projects', `projects/${project}`, `projects/${other}`]) expect(await blender.ask(path)).toMatchObject({ status: 404 });
    expect((await blender.send('/api/people')).status).toBe(403);
    expect((await blender.send('/api/me', 'DELETE')).body).toEqual({ problem: 'origin' });
    expect(await new Someone(`${key.slice(0, -1)}${key.endsWith('A') ? 'B' : 'A'}`).ask('sender')).toMatchObject({ status: 401 });
    const { keys } = await ada.good(`projects/${project}`);
    expect(keys).toMatchObject([{ name: 'Laptop', usedAt: expect.any(String) }]);
    await ada.good(`projects/${project}/keys/${keys[0].id}`, 'DELETE');
    expect(await blender.ask('sender')).toMatchObject({ status: 401 });
  });

  it('P17-07 signing in leads back to the review, and never away from Veyra', async () => {
    const back = '/review/?project=a&item=b&version=2';
    expect((await new Someone().signIn(5, 'eve', back)).to).toBe(back);
    for (const bad of ['https://evil.test/', '//evil.test', '/review/../studio/', '/review//evil.test', '/studio/', '/review/?a=\nb', '/review/?u=https://x']) {
      expect([bad, (await new Someone().signIn(5, 'eve', bad)).to]).toEqual([bad, '/login/']);
    }
  });
});

describe('files', () => {
  it('P17-12 what did not arrive as promised is no version', async () => {
    const { ada, project } = await lead();
    const base = `projects/${project}/`;
    const wanted = { kind: 'model', name: 'Knight', file: 'glb', size: 50, manifest: MANIFEST };
    expect(await ada.ask(`${base}versions`, 'POST', { ...wanted, size: LARGEST + 1 })).toMatchObject({ status: 413, body: { problem: 'large', most: LARGEST } });
    for (const wrong of [{ file: 'exe' }, { size: 0 }, { manifest: { ...MANIFEST, last: 0 } }, { manifest: { ...MANIFEST, fps: 0 } }, { kind: 'song' }, { name: ' ' }]) {
      expect(await ada.ask(`${base}versions`, 'POST', { ...wanted, ...wrong })).toMatchObject({ status: 400 });
    }
    const never = await ada.good(`${base}versions`, 'POST', wanted);
    expect(await ada.ask(`${base}versions/${never.version}/finish`, 'POST')).toMatchObject({ status: 409, body: { problem: 'upload' } });
    const short = await ada.good(`${base}versions`, 'POST', wanted);
    await put(short.upload, FILE.slice(0, 20));
    expect(await ada.ask(`${base}versions/${short.version}/file`)).toMatchObject({ status: 404 });
    expect(await ada.ask(`${base}versions/${short.version}/finish`, 'POST')).toMatchObject({ status: 409 });
    expect(files.held.size).toBe(0);
    expect((await ada.good(`projects/${project}`)).items[0].tracks['3d']).toBe(null);
    // Given up on halfway, and cleared away the next day.
    const left = await ada.good(`${base}versions`, 'POST', wanted);
    await put(left.upload);
    now += 25 * 60 * 60_000;
    await ada.good(`${base}versions`, 'POST', wanted);
    expect(files.held.size).toBe(0);
    expect((await put(left.upload)).status).toBe(403);
  });

  it('P17-12 unfinished uploads do not fill the free storage', async () => {
    const { ada, project } = await lead();
    for (let i = 0; i < 9; i++) await ada.good(`projects/${project}/versions`, 'POST', { kind: 'model', name: 'Big', file: 'glb', size: LARGEST, manifest: MANIFEST });
    await ada.good(`projects/${project}/versions`, 'POST', { kind: 'model', name: 'Big', file: 'glb', size: LARGEST, manifest: MANIFEST });
  });

  it('P17-12 stops when the finished files fill the free storage', async () => {
    const { ada, project } = await lead();
    const other = (await ada.good('projects', 'POST', { name: 'Other' })).id;
    const knight = await deliver(ada, `projects/${project}/`, { kind: 'model', name: 'Knight' });
    await db.query('update review_versions set size = $1 where id = $2', [ROOM, knight.version]);
    expect(await ada.ask(`projects/${other}/versions`, 'POST', { kind: 'model', name: 'Big', file: 'glb', size: 1, manifest: MANIFEST })).toMatchObject({ status: 507, body: { problem: 'full' } });
  });

  it('P17-12 one project cannot take more than its share of the finished files', async () => {
    const { ada, project } = await lead();
    const other = (await ada.good('projects', 'POST', { name: 'Other' })).id;
    const knight = await deliver(ada, `projects/${project}/`, { kind: 'model', name: 'Knight' });
    await db.query('update review_versions set size = $1 where id = $2', [SHARE, knight.version]);
    expect(await ada.ask(`projects/${project}/versions`, 'POST', { kind: 'model', name: 'Big', file: 'glb', size: 1, manifest: MANIFEST })).toMatchObject({ status: 507, body: { problem: 'share' } });
    await ada.good(`projects/${other}/versions`, 'POST', { kind: 'model', name: 'Big', file: 'glb', size: 1, manifest: MANIFEST });
  });

  it('P17-12 unfinished uploads of a quiet project are cleared when another project sends', async () => {
    const { ada, project } = await lead();
    const other = (await ada.good('projects', 'POST', { name: 'Other' })).id;
    const left = await ada.good(`projects/${project}/versions`, 'POST', { kind: 'model', name: 'Knight', file: 'glb', size: 50, manifest: MANIFEST });
    await put(left.upload);
    expect(files.held.size).toBe(1);
    now += 25 * 60 * 60_000;
    await ada.good(`projects/${other}/versions`, 'POST', { kind: 'model', name: 'Lantern', file: 'glb', size: 50, manifest: MANIFEST });
    expect(files.held.size).toBe(0);
    expect((await put(left.upload)).status).toBe(403);
    expect((await db.query('select id from review_versions where id = $1', [left.version])).rows).toEqual([]);
  });

  it('P17-06 nothing is left of what was deleted', async () => {
    const { ada, project } = await lead();
    const base = `projects/${project}/`;
    await ada.good(`${base}members`, 'POST', { login: 'bob' });
    const bob = await person(2, 'Bob');
    const knight = await deliver(ada, base, { kind: 'model', name: 'Knight' });
    const lamp = await deliver(bob, base, { kind: 'model', name: 'Lantern' });
    const shot = await deliver(bob, base, { kind: 'shot', name: '010', uses: [{ item: knight.item, version: 1 }] });
    const { id } = await bob.good(`${base}versions/${knight.version}/comments`, 'POST', comment);
    await bob.good(`${base}comments/${id}/state`, 'POST', { state: 'fixed' });
    await bob.good(`${base}versions/${shot.version}/decision`, 'POST', { state: 'approved' });
    await ada.good(`${base}items/${lamp.item}`, 'DELETE');
    expect(files.held.size).toBe(2);

    // Bob goes. What he sent is part of the team's work and stays, but nothing says that it was him.
    expect((await bob.send('/api/me', 'DELETE')).status).toBe(200);
    expect(JSON.stringify(await everything())).not.toMatch(/bob/i);
    expect((await ada.good(`${base}items/${knight.item}`)).comments).toMatchObject([{ by: 'someone who left', stateBy: 'someone who left' }]);

    await ada.good(`projects/${project}`, 'DELETE');
    expect([files.held.size, await everything()]).toEqual([0, []]);

    // A project that nobody else is in goes with its maker. One with others passes on.
    const alone = (await ada.good('projects', 'POST', { name: 'Alone' })).id, shared = (await ada.good('projects', 'POST', { name: 'Shared' })).id;
    await deliver(ada, `projects/${alone}/`, { kind: 'model', name: 'A' });
    await deliver(ada, `projects/${shared}/`, { kind: 'model', name: 'B' });
    await ada.good(`projects/${alone}/members`, 'POST', { login: 'never-came' });
    await ada.good(`projects/${shared}/members`, 'POST', { login: 'cleo' });
    const cleo = await person(6, 'cleo');
    await cleo.good('projects');
    await ada.send('/api/me', 'DELETE');
    expect(files.held.size).toBe(1);
    expect(await cleo.good('projects')).toMatchObject([{ name: 'Shared', mine: true }]);
    await cleo.good(`projects/${shared}`, 'DELETE');
    expect([files.held.size, await everything()]).toEqual([0, []]);
  });
});
