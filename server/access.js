// @ts-check
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isCode, isWords } from './phones.js';
import { asPerson, asSender } from './review/routes.js';
import { Seal } from './seal.js';

/**
 * Signing in with GitHub, and who may use the studio. Plain requests in, plain responses out, so
 * the same code runs on Vercel, in the tests and on a developer's computer.
 *
 * @typedef {import('./people.js').People} People
 * @typedef {import('./people.js').Person} Person
 * @typedef {import('./phones.js').Phones} Phones
 * @typedef {{ people: People | null, phones?: Phones, review?: import('./review/review.js').Review, clientId?: string, clientSecret?: string, site?: string, adminId?: number, fetch?: typeof fetch, now?: () => number }} Setup
 */

const MINUTE = 60_000;
/** How long the studio stays open before the database is asked again. */
export const PASS_LASTS = 15 * MINUTE;
const SESSION_LASTS = 30 * 24 * 60 * MINUTE;
const SIGN_IN_LASTS = 10 * MINUTE;
const [SESSION, PASS, SIGN_IN] = ['__Host-veyra', '__Host-veyra-pass', '__Host-veyra-signin'];
const STATUSES = ['waiting', 'approved', 'declined'];

/** @param {string} name @param {string} value @param {number} lasts */
const cookie = (name, value, lasts) =>
  `${name}=${value}; Path=/; Max-Age=${Math.floor(lasts / 1000)}; HttpOnly; Secure; SameSite=Lax`;

/** @param {Request} request @param {string} name */
function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') ?? '').split(/;\s*/)) if (part.startsWith(`${name}=`)) return part.slice(name.length + 1);
}

/** @param {number} status @param {unknown} body @param {string[]} [cookies] */
const answer = (status, body, cookies = []) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), cookies);
/** @param {string} to @param {string[]} [cookies] */
const go = (to, cookies = []) => withCookies(new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store' } }), cookies);
/** @param {Response} response @param {string[]} cookies */
function withCookies(response, cookies) {
  for (const c of cookies) response.headers.append('Set-Cookie', c);
  return response;
}

export class Access {
  #setup;
  /** Whether everything sign-in needs is there. Nothing below is used without it. */
  #ready;
  #people;
  #seal;
  #now;
  #fetch;

  /** @param {Setup} setup */
  constructor(setup) {
    this.#setup = setup;
    this.#ready = !!(setup.people && setup.clientId && setup.clientSecret);
    this.#people = /** @type {People} */ (setup.people);
    // Without a secret, nothing anyone holds can match a key made at random.
    this.#seal = new Seal(setup.clientSecret || randomBytes(32).toString('hex'));
    this.#now = setup.now ?? Date.now;
    this.#fetch = setup.fetch ?? fetch;
  }

  /** Asks the database something, since a free one is paused after a week without questions. */
  async awake() {
    if (!this.#ready) throw new Error('Sign-in is not set up, so there is no database to keep awake.');
    await this.#people.find(0);
    await this.#setup.phones?.clear();
  }

  /** Answers everything under /api/. @param {Request} request @returns {Promise<Response>} */
  async handle(request) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname.replace(/\/$/, '')}`;
    const page = route.startsWith('GET /api/auth/');
    if (!this.#ready) return page ? go('/login/?problem=setup') : answer(503, { problem: 'setup' });
    const review = /^\/api\/review\/(.+?)\/?$/.exec(url.pathname)?.[1];
    if (review && !this.#setup.review) return answer(503, { problem: 'setup' });
    // Blender brings a key and no cookies, so there is nothing that another site could borrow.
    const key = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
    // A page on another site can send a request with this visitor's cookies, but not with this site's origin.
    if (request.method !== 'GET' && !(review && key) && request.headers.get('origin') !== url.origin) return answer(403, { problem: 'origin' });
    try {
      if (review) return await this.#review(request, review, key);
      switch (route) {
        case 'GET /api/auth/start':
          // GitHub accepts one address only, and the cookies of a sign-in stay with the address it began at.
          return this.#setup.site && this.#setup.site !== url.origin ? go(`${this.#setup.site}/api/auth/start${url.search}`) : this.#start(url);
        case 'GET /api/auth/callback': return await this.#finish(request, url);
        case 'GET /api/auth/pass': return await this.#pass(request);
        case 'POST /api/auth/out': return answer(200, {}, this.#signedOut());
        case 'GET /api/me': return await this.#me(request);
        case 'DELETE /api/me': return await this.#forget(request);
        case 'GET /api/people': return await this.#asAdmin(request, async (people) => answer(200, await people.list()));
        case 'POST /api/people': return await this.#asAdmin(request, (people, admin) => this.#decide(request, people, admin));
        case 'POST /api/phone/wait': return await this.#asApproved(request, async (person, { code, offer }) =>
          (isCode(code) && isWords(offer) && await this.#phones.wait(person.id, code, offer) ? answer(200, {}) : answer(400, { problem: 'request' })));
        case 'POST /api/phone/collect': return await this.#asApproved(request, async (person, { code, room }) => {
          const said = !isCode(code) ? null : room === true ? await this.#phones.collectForRoom(person.id, code) : await this.#phones.collect(person.id, code);
          return answer(200, { answer: said, ...(!said && isCode(code) && await this.#phones.taken(code) ? { taken: true } : {}) });
        });
        case 'POST /api/phone/leave': return await this.#asApproved(request, async (person, { code }) => { if (isCode(code)) await this.#phones.leave(person.id, code); return answer(200, {}); });
        // The code is all that a phone has to show. Its owner need not be signed in there.
        case 'POST /api/phone/take': return await this.#take(request);
        case 'POST /api/phone/answer': return await this.#reply(request);
        default: return answer(404, { problem: 'missing' });
      }
    } catch (e) {
      console.error(review ? 'Review failed:' : 'Sign-in failed:', e instanceof Error ? e.message : e);
      return page ? go('/login/?problem=unavailable') : answer(503, { problem: 'unavailable' });
    }
  }

  /**
   * Stands in front of the studio's files. Gives null to let a request through.
   * @param {Request} request @returns {Response | null}
   */
  guard(request) {
    const url = new URL(request.url);
    if (!this.#seal.open('pass', readCookie(request, PASS), this.#now())) {
      // Someone opening the page is sent to have their pass renewed. A file has no use for a page.
      const opening = request.method === 'GET' && /^\/studio\/?(index\.html)?$/.test(url.pathname);
      return opening ? go('/api/auth/pass') : answer(403, { problem: 'approval' });
    }
    return url.pathname === '/studio' ? go('/studio/') : null;
  }

  // Signing in

  /** @param {URL} url */
  #start(url) {
    const state = randomBytes(24).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    const ask = new URL('https://github.com/login/oauth/authorize');
    ask.search = new URLSearchParams({
      client_id: this.#setup.clientId ?? '', redirect_uri: `${url.origin}/api/auth/callback`, state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    }).toString();
    // Only a page of the review can be gone back to. Anything else could lead somewhere that is not Veyra.
    const back = url.searchParams.get('back') ?? '';
    const next = /^\/review\/(\?[\w=&%.-]*)?$/.test(back) ? { back } : {};
    // Kept only in the browser that began, so the sign-in cannot be finished in another one.
    return go(ask.href, [cookie(SIGN_IN, this.#seal.close('signin', { state, verifier, ...next }, this.#now() + SIGN_IN_LASTS), SIGN_IN_LASTS)]);
  }

  /** @param {Request} request @param {URL} url */
  async #finish(request, url) {
    const done = cookie(SIGN_IN, '', 0);
    const began = this.#seal.open('signin', readCookie(request, SIGN_IN), this.#now());
    const state = Buffer.from(url.searchParams.get('state') ?? '');
    const code = url.searchParams.get('code');
    if (!began || state.length !== began.state.length || !timingSafeEqual(state, Buffer.from(began.state))) return go('/login/?problem=expired', [done]);
    if (!code) return go('/login/?problem=cancelled', [done]);

    const token = await this.#json('https://github.com/login/oauth/access_token', {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: this.#setup.clientId, client_secret: this.#setup.clientSecret, code,
        redirect_uri: `${url.origin}/api/auth/callback`, code_verifier: began.verifier,
      }),
    });
    if (!token.access_token) return go('/login/?problem=expired', [done]);
    // Used for this one question and then dropped.
    const { id, login } = await this.#json('https://api.github.com/user', {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token.access_token}`, 'User-Agent': 'veyra' },
    });
    if (!Number.isSafeInteger(id) || typeof login !== 'string') throw new Error('GitHub did not say who signed in');
    const person = await this.#people.arrive(id, login);
    const session = cookie(SESSION, this.#seal.close('session', { id }, this.#now() + SESSION_LASTS), SESSION_LASTS);
    return go(began.back ?? (this.#mayEnter(person) ? '/studio/' : '/login/'), [done, session, this.#passFor(person)]);
  }

  /** @param {string} url @param {RequestInit} options */
  async #json(url, options) {
    const response = await this.#fetch(url, { ...options, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
    return response.json();
  }

  // Who someone is and what they may do. Always asked of the database, never of the cookie.

  /** @param {Person | null} person */
  #isAdmin(person) { return !!person && person.id === this.#setup.adminId; }
  /** @param {Person | null} person */
  #mayEnter(person) { return person?.status === 'approved' || this.#isAdmin(person); }
  /** @param {Person | null} person */
  #passFor(person) {
    return this.#mayEnter(person) ? cookie(PASS, this.#seal.close('pass', {}, this.#now() + PASS_LASTS), PASS_LASTS) : cookie(PASS, '', 0);
  }
  #signedOut() { return [SESSION, PASS].map((name) => cookie(name, '', 0)); }

  /** @param {Request} request @returns {Promise<Person | null>} */
  async #who(request) {
    const session = this.#seal.open('session', readCookie(request, SESSION), this.#now());
    return session && this.#people.find(session.id);
  }

  /** @param {Request} request */
  async #me(request) {
    const person = await this.#who(request);
    if (!person) return answer(200, { signedIn: false }, readCookie(request, SESSION) ? this.#signedOut() : []);
    return answer(200, { signedIn: true, login: person.login, status: this.#isAdmin(person) ? 'approved' : person.status, admin: this.#isAdmin(person) }, [this.#passFor(person)]);
  }

  /** @param {Request} request */
  async #pass(request) {
    const person = await this.#who(request);
    return go(this.#mayEnter(person) ? '/studio/' : '/login/', [this.#passFor(person)]);
  }

  /** @param {Request} request */
  async #forget(request) {
    const person = await this.#who(request);
    if (person) {
      await this.#setup.review?.forget(person.id);
      await this.#people.forget(person.id);
    }
    return answer(200, {}, this.#signedOut());
  }

  // Approving

  /** @param {Request} request @param {(people: People, admin: Person) => Promise<Response>} work */
  async #asAdmin(request, work) {
    const person = await this.#who(request);
    return person && this.#isAdmin(person) ? work(this.#people, person) : answer(403, { problem: 'admin' });
  }

  /** @param {Request} request @param {People} people @param {Person} admin */
  async #decide(request, people, admin) {
    const { id, status } = await request.json().catch(() => ({}));
    if (!Number.isSafeInteger(id) || !STATUSES.includes(status) || id === admin.id) return answer(400, { problem: 'request' });
    const person = await people.answer(id, status);
    return person ? answer(200, person) : answer(404, { problem: 'missing' });
  }

  // Reviewing. Its own rules are in review/, where being in a project matters and not being approved.

  /** @param {Request} request @param {string} path @param {string | undefined} key */
  async #review(request, path, key) {
    const review = /** @type {import('./review/review.js').Review} */ (this.#setup.review);
    if (key) return asSender(review, request, path, key);
    const person = await this.#who(request);
    return person ? asPerson(review, request, path, person, this.#mayEnter(person)) : answer(401, { problem: 'signin' });
  }

  // Joining a phone

  get #phones() {
    if (!this.#setup.phones) throw new Error('No place for phones is set up');
    return this.#setup.phones;
  }

  /** @param {Request} request @param {(person: Person, asked: Record<string, any>) => Promise<Response>} work */
  async #asApproved(request, work) {
    const person = await this.#who(request);
    return person && this.#mayEnter(person) ? work(person, await read(request)) : answer(403, { problem: 'approval' });
  }

  /** @param {Request} request */
  async #take(request) {
    const { code } = await read(request);
    const offer = isCode(code) ? await this.#phones.take(code) : null;
    if (offer) return answer(200, { offer });
    // Someone else is just coming in, which is no reason to give up.
    return isCode(code) && await this.#phones.knows(code) ? answer(409, { problem: 'busy' }) : answer(404, { problem: 'code' });
  }

  /** @param {Request} request */
  async #reply(request) {
    const { code, answer: words } = await read(request);
    return isCode(code) && isWords(words) && await this.#phones.answer(code, words) ? answer(200, {}) : answer(404, { problem: 'code' });
  }
}

/** @param {Request} request @returns {Promise<Record<string, any>>} */
const read = async (request) => (await request.json().catch(() => null)) ?? {};
