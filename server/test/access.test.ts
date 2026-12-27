import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Access, PASS_LASTS } from '../access.js';
import { patient, People, type Sql } from '../people.js';
import { CODE_LASTS, TURN_LASTS, Phones } from '../phones.js';
import { FakeSignIn } from './fakeGitHub.js';

const SITE = 'https://veyra.test';
const ADMIN = 99;
const db = new PGlite(); // A real Postgres, in memory.
let github: FakeSignIn, access: Access, now: number, broken: boolean;

beforeEach(async () => {
  await db.query('drop table if exists people, phones');
  github = new FakeSignIn('client', 'secret');
  now = Date.UTC(2026, 11, 23);
  broken = false;
  const sql: Sql = async (strings, ...values) => {
    if (broken) throw new Error('connection refused');
    return (await db.sql(strings, ...values)).rows;
  };
  access = new Access({ people: new People(sql), phones: new Phones(sql, () => now), clientId: 'client', clientSecret: 'secret', adminId: ADMIN, fetch: github.fetch as typeof fetch, now: () => now });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => db.close());

/** A browser: keeps cookies, and sends them back. */
class Browser {
  jar = new Map<string, string>();
  async send(path: string, { method = 'GET', body, origin = SITE as string | null }: { method?: string; body?: unknown; origin?: string | null } = {}) {
    const headers = new Headers({ cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') });
    if (origin && method !== 'GET') headers.set('origin', origin);
    const request = new Request(new URL(path, SITE), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const response = new URL(request.url).pathname.startsWith('/studio') ? access.guard(request) ?? new Response('studio') : await access.handle(request);
    for (const c of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(c)!;
      expect(c).toMatch(/; HttpOnly; Secure; SameSite=Lax$/);
      if (value) this.jar.set(name!, value); else this.jar.delete(name!);
    }
    return response;
  }
  async signIn(id: number, login: string) {
    github.user = { ...github.user, id, login };
    const start = await this.send('/api/auth/start');
    return this.send(github.authorize(start.headers.get('location')!));
  }
  me = async () => (await this.send('/api/me')).json();
  studio = async (path = '/studio/') => { const r = await this.send(path); return r.status === 200 ? 'open' : r.headers.get('location') ?? r.status; };
}
const to = (r: Response) => r.headers.get('location');
const decide = (admin: Browser, id: number, status: string) => admin.send('/api/people', { method: 'POST', body: { id, status } });

describe('signing in', () => {
  it('P5-10 P5-11 someone new waits, and asks GitHub for no permissions', async () => {
    const ada = new Browser();
    const asked = new URL(to(await ada.send('/api/auth/start'))!);
    expect(asked.origin + asked.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(asked.searchParams.has('scope')).toBe(false);
    expect(to(await ada.signIn(1, 'ada'))).toBe('/login/');
    expect(await ada.me()).toEqual({ signedIn: true, login: 'ada', status: 'waiting', admin: false });
    expect(await new Browser().me()).toEqual({ signedIn: false });
  });
  it('P5-10 from any other address of the site, signing in begins at the one GitHub knows', async () => {
    const at = (site?: string) => new Access({ people: new People(async () => []), clientId: 'client', clientSecret: 'secret', site })
      .handle(new Request(`${SITE}/api/auth/start`));
    const moved = await at('https://main.test');
    expect(to(moved)).toBe('https://main.test/api/auth/start');
    expect(moved.headers.getSetCookie()).toEqual([]);
    for (const site of [SITE, undefined]) expect(new URL(to(await at(site))!).searchParams.get('redirect_uri')).toBe(`${SITE}/api/auth/callback`);
  });
  it('P5-17 a sign-in works once, in the browser that began it, for ten minutes', async () => {
    const ada = new Browser(), eve = new Browser();
    const begin = async (b: Browser) => github.authorize(to(await b.send('/api/auth/start'))!);
    const back = await begin(ada);
    expect(to(await eve.send(back))).toBe('/login/?problem=expired');
    const copy = new Map(ada.jar);
    expect(to(await ada.send(back))).toBe('/login/');
    ada.jar = copy; // The same address and cookies again.
    expect(to(await ada.send(back))).toBe('/login/?problem=expired');
    const other = await begin(eve);
    expect(to(await eve.send(other.replace(/state=.*/, 'state=x')))).toBe('/login/?problem=expired');
    const late = await begin(eve);
    now += 11 * 60_000;
    expect(to(await eve.send(late))).toBe('/login/?problem=expired');
    await eve.send('/api/auth/start');
    expect((await eve.me()).signedIn).toBe(false);
  });
  it('P5-18 stores the ID, name, status and times, and nothing else', async () => {
    const ada = new Browser();
    await ada.signIn(1, 'ada');
    const { rows } = await db.query('select * from people');
    expect(rows).toEqual([{ id: 1, login: 'ada', status: 'waiting', asked_at: expect.any(Date), answered_at: null }]);
    const { rows: tables } = await db.query("select table_name from information_schema.tables where table_schema = 'public'");
    expect(tables).toHaveLength(1);
    expect(JSON.stringify([...ada.jar].map(([, v]) => Buffer.from(v.split('.')[0]!, 'base64url').toString()))).not.toMatch(/gho_|ada/);
  });
  it('P5-16 signing out, and deleting an account with everything stored', async () => {
    const ada = new Browser();
    await ada.signIn(1, 'ada');
    const elsewhere = new Browser();
    await elsewhere.signIn(1, 'ada');
    await ada.send('/api/auth/out', { method: 'POST' });
    expect([ada.jar.size, (await ada.me()).signedIn, (await elsewhere.me()).signedIn]).toEqual([0, false, true]);
    await elsewhere.send('/api/me', { method: 'DELETE' });
    expect((await db.query('select * from people')).rows).toEqual([]);
    expect((await elsewhere.me()).signedIn).toBe(false);
  });
});

describe('the studio', () => {
  it('P5-12 P5-14 P5-15 opens on approval, and closes within 15 minutes of losing it', async () => {
    const ada = new Browser(), admin = new Browser();
    expect(await ada.studio()).toBe('/api/auth/pass');
    expect(await ada.studio('/studio/assets/index.js')).toBe(403);
    await ada.signIn(1, 'ada');
    expect(await ada.studio('/api/auth/pass')).toBe('/login/');
    expect(await ada.studio()).toBe('/api/auth/pass');
    expect(to(await admin.signIn(ADMIN, 'boss'))).toBe('/studio/');
    expect(await admin.studio()).toBe('open');

    const list = async () => (await (await admin.send('/api/people')).json()).map((p: { login: string; status: string }) => `${p.login} ${p.status}`);
    expect(await list()).toEqual(['ada waiting', 'boss waiting']);
    expect((await decide(admin, 1, 'approved')).status).toBe(200);
    expect(await list()).toEqual(['boss waiting', 'ada approved']);
    expect(await ada.studio('/api/auth/pass')).toBe('/studio/');
    expect([await ada.studio(), await ada.studio('/studio/assets/index.js'), await ada.studio('/studio')]).toEqual(['open', 'open', '/studio/']);

    await decide(admin, 1, 'declined');
    now += PASS_LASTS - 1000; expect(await ada.studio()).toBe('open');
    now += 2000; expect(await ada.studio()).toBe('/api/auth/pass');
    expect(await ada.studio('/api/auth/pass')).toBe('/login/');
    expect((await ada.me()).status).toBe('declined');
    await ada.signIn(1, 'ada'); // Signing in again does not ask again.
    expect((await ada.me()).status).toBe('declined');
  });
  it('P5-13 nobody can let themselves in', async () => {
    const eve = new Browser(), admin = new Browser();
    await eve.signIn(1, 'eve');
    await admin.signIn(ADMIN, 'boss');
    expect((await decide(eve, 1, 'approved')).status).toBe(403);
    expect((await eve.send('/api/people')).status).toBe(403);
    expect((await new Browser().send('/api/people')).status).toBe(403);
    // Another site using the admin's browser.
    for (const origin of [null, 'https://evil.test']) {
      expect((await admin.send('/api/people', { method: 'POST', origin, body: { id: 1, status: 'approved' } })).status).toBe(403);
      expect((await admin.send('/api/me', { method: 'DELETE', origin })).status).toBe(403);
    }
    // Cookies made up, changed, or used as one another.
    const session = eve.jar.get('__Host-veyra')!;
    const [body, signature] = session.split('.') as [string, string];
    const changed = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), id: ADMIN })).toString('base64url');
    for (const forged of [`${changed}.${signature}`, `${body}.`, body, 'x.y.z', '', `${changed}.AAAA`]) {
      eve.jar.set('__Host-veyra', forged);
      expect((await eve.me()).signedIn).toBe(false);
    }
    eve.jar.set('__Host-veyra-pass', session);
    expect(await eve.studio()).toBe('/api/auth/pass');
    // Taking the admin's name does not take their place.
    await eve.signIn(1, 'boss');
    expect((await eve.me()).admin).toBe(false);
    for (const bad of [{}, { id: '1', status: 'approved' }, { id: 1, status: 'admin' }, { id: ADMIN, status: 'declined' }]) {
      expect((await admin.send('/api/people', { method: 'POST', body: bad })).status).toBe(400);
    }
    expect((await decide(admin, 12345, 'approved')).status).toBe(404);
    expect((await db.query("select * from people where status = 'approved'")).rows).toEqual([]);
  });
  it('P5-24 a scheduled question keeps the database from being paused', async () => {
    const { schedules, functions } = JSON.parse(readFileSync('vercel.json', 'utf8'));
    expect(schedules.awake).toEqual({ schedule: '0 */4 * * *', function: 'api/awake' });
    expect(functions['api/awake.js'].experimentalTriggers).toEqual([{ type: 'schedule/v1beta' }]); // Private.
    await access.awake();
    broken = true;
    await expect(access.awake()).rejects.toThrow('connection refused');
    expect((await new Browser().send('/api/awake')).status).toBe(404); // Visitors cannot ask for it.
  });
  it('P5-24 a connection that went to sleep is opened again, and other failures are not repeated', async () => {
    const fail = (code: string) => Object.assign(new Error(code), { code });
    const sql = vi.fn<Sql>().mockRejectedValueOnce(fail('CONNECTION_CLOSED')).mockResolvedValueOnce([{ one: 1 }]).mockRejectedValue(fail('28P01'));
    expect(await patient(sql)`select 1 as one`).toEqual([{ one: 1 }]);
    await expect(patient(sql)`select 1`).rejects.toThrow('28P01');
    expect(sql).toHaveBeenCalledTimes(3);
  });
  it('P5-09 says so when the database, GitHub or the set-up is missing, and lets nobody in', async () => {
    const ada = new Browser();
    github.down = true;
    expect(to(await ada.signIn(1, 'ada'))).toBe('/login/?problem=unavailable');
    github.down = false;
    broken = true;
    expect(to(await ada.signIn(1, 'ada'))).toBe('/login/?problem=unavailable');
    broken = false; // It recovers without a restart.
    expect(to(await ada.signIn(1, 'ada'))).toBe('/login/');
    broken = true;
    expect((await ada.send('/api/me')).status).toBe(503);
    expect(to(await ada.send('/api/auth/pass'))).toBe('/login/?problem=unavailable');
    access = new Access({ people: null });
    expect(to(await ada.send('/api/auth/start'))).toBe('/login/?problem=setup');
    expect((await ada.send('/api/me')).status).toBe(503);
    expect(await ada.studio('/studio/assets/index.js')).toBe(403);
  });
});

describe('joining a phone', () => {
  const CODE = 'abcdefghijklmnopqrstuv', post = async (who: Browser, path: string, body: unknown, origin?: string) => {
    const response = await who.send(`/api/phone/${path}`, { method: 'POST', body, ...(origin ? { origin } : {}) });
    return response.ok ? response.json() : response.status;
  };
  async function studio() {
    const ada = new Browser(), admin = new Browser();
    await ada.signIn(1, 'ada'); await admin.signIn(ADMIN, 'boss');
    await decide(admin, 1, 'approved');
    return { ada, admin, phone: new Browser() }; // Nobody is signed in on the phone.
  }
  const rows = async () => (await db.query('select * from phones')).rows as Record<string, unknown>[];

  it('P11-11 the two find each other, and nothing is left behind', async () => {
    const { ada, phone } = await studio();
    expect(await post(ada, 'wait', { code: CODE, offer: 'from the computer' })).toEqual({});
    expect(JSON.stringify(await rows())).not.toContain(CODE);
    expect(await post(ada, 'collect', { code: CODE })).toEqual({ answer: null });
    expect(await post(phone, 'take', { code: CODE })).toEqual({ offer: 'from the computer' });
    expect(await post(ada, 'collect', { code: CODE })).toEqual({ answer: null, taken: true });
    expect((await rows())[0]!.offer).toBe(null);
    expect(await post(phone, 'answer', { code: CODE, answer: 'from the phone' })).toEqual({});
    expect(await post(ada, 'collect', { code: CODE })).toEqual({ answer: 'from the phone' });
    expect(await rows()).toEqual([]);
  });
  it('P11-12 a code works once, for five minutes, and only as it was given', async () => {
    const { ada, admin, phone } = await studio(), thief = new Browser();
    const wait = () => post(ada, 'wait', { code: CODE, offer: 'hello' });
    await wait();
    for (const code of ['abcdefghijklmnopqrstuw', CODE.toUpperCase(), '', null, { a: 1 }, `${CODE}' or true --`]) expect(await post(thief, 'take', { code })).toBe(404);
    expect(await post(thief, 'answer', { code: CODE, answer: 'me first' })).toBe(404); // Without having taken it.
    expect(await post(phone, 'take', { code: CODE })).toEqual({ offer: 'hello' });
    expect(await post(thief, 'take', { code: CODE })).toBe(409); // Someone is there, but nothing is told.
    await post(phone, 'answer', { code: CODE, answer: 'it is me' });
    expect(await post(thief, 'answer', { code: CODE, answer: 'no, me' })).toBe(404);
    expect(await post(admin, 'collect', { code: CODE })).toEqual({ answer: null }); // Someone else's.
    expect(await post(ada, 'collect', { code: CODE })).toEqual({ answer: 'it is me' });

    await wait();
    expect(await post(admin, 'wait', { code: CODE, offer: 'mine now' })).toBe(400);
    now += CODE_LASTS + 1;
    expect(await post(phone, 'take', { code: CODE })).toBe(404);
    await wait();
    await post(phone, 'take', { code: CODE });
    now += CODE_LASTS + 1;
    expect(await post(phone, 'answer', { code: CODE, answer: 'too late' })).toBe(404);
    await access.awake();
    expect(await rows()).toEqual([]);
  });
  it('P13-03 a room stays known while people come in one after another, until it is closed', async () => {
    const { ada, admin, phone } = await studio(), other = new Browser(), collect = () => post(ada, 'collect', { code: CODE, room: true });
    const known = async () => expect(await post(other, 'take', { code: CODE })).toBe(409);
    await post(ada, 'wait', { code: CODE, offer: 'first' });
    expect(await post(phone, 'take', { code: CODE })).toEqual({ offer: 'first' });
    await known();
    await post(phone, 'answer', { code: CODE, answer: 'me' });
    await known();
    expect(await post(admin, 'collect', { code: CODE, room: true })).toEqual({ answer: null, taken: undefined });
    expect(await collect()).toEqual({ answer: 'me' });
    await known();
    await post(ada, 'wait', { code: CODE, offer: 'second' });
    expect(await post(other, 'take', { code: CODE })).toEqual({ offer: 'second' });
    // The author's browser has gone without a word.
    now += TURN_LASTS + 1;
    expect(await post(phone, 'take', { code: CODE })).toBe(404);
    await post(ada, 'wait', { code: CODE, offer: 'third' });
    await post(admin, 'leave', { code: CODE });
    expect(await rows()).toHaveLength(1);
    await post(ada, 'leave', { code: CODE });
    expect(await rows()).toEqual([]);
    expect(await post(phone, 'take', { code: CODE })).toBe(404);
    expect(await post(phone, 'leave', { code: CODE })).toBe(403);
  });
  it('P11-12 only an approved person can wait for a phone, from this site', async () => {
    const { ada, phone } = await studio(), eve = new Browser();
    await eve.signIn(2, 'eve');
    for (const who of [phone, eve]) for (const path of ['wait', 'collect']) expect(await post(who, path, { code: CODE, offer: 'x' })).toBe(403);
    expect(await post(ada, 'wait', { code: CODE, offer: 'x' }, 'https://evil.test')).toBe(403);
    expect(await post(phone, 'take', { code: CODE }, 'https://evil.test')).toBe(403);
    for (const offer of ['', null, 5, 'x'.repeat(20_001)]) expect(await post(ada, 'wait', { code: CODE, offer })).toBe(400);
  });
});
