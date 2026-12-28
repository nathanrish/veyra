// @ts-check
import { Refusal } from './review.js';

/**
 * @typedef {import('./review.js').Review} Review
 * @typedef {import('./review.js').Who} Who
 */

/** More than any request here needs: words, a small picture, and the list of what a shot is made of. */
const LONGEST = 250_000;

/** @param {number} status @param {unknown} body */
const answer = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** @typedef {(review: Review, who: Who, ids: [string, string], body: any) => Promise<unknown>} Work */
/** What a person in a browser can ask. @type {[string, RegExp, Work][]} */
const PAGES = [
  ['GET', /^projects$/, (r, who) => r.projects(who)],
  ['GET', /^projects\/([\w-]+)$/, (r, who, [p]) => r.project(who, p)],
  ['DELETE', /^projects\/([\w-]+)$/, (r, who, [p]) => r.end(who, p)],
  ['POST', /^projects\/([\w-]+)\/members$/, (r, who, [p], b) => r.invite(who, p, b)],
  ['DELETE', /^projects\/([\w-]+)\/members\/([\w-]+)$/, (r, who, [p, login]) => r.dismiss(who, p, login)],
  ['POST', /^projects\/([\w-]+)\/keys$/, (r, who, [p], b) => r.key(who, p, b)],
  ['DELETE', /^projects\/([\w-]+)\/keys\/([\w-]+)$/, (r, who, [p, k]) => r.withdraw(who, p, k)],
  ['POST', /^projects\/([\w-]+)\/items$/, (r, who, [p], b) => r.add(who, p, b)],
  ['GET', /^projects\/([\w-]+)\/items\/([\w-]+)$/, (r, who, [p, i]) => r.item(who, p, i)],
  ['POST', /^projects\/([\w-]+)\/items\/([\w-]+)$/, (r, who, [p, i], b) => r.change(who, p, i, b)],
  ['DELETE', /^projects\/([\w-]+)\/items\/([\w-]+)$/, (r, who, [p, i]) => r.remove(who, p, i)],
  ['POST', /^projects\/([\w-]+)\/versions$/, (r, who, [p], b) => r.send(who, p, b)],
  ['POST', /^projects\/([\w-]+)\/versions\/([\w-]+)\/finish$/, (r, who, [p, v]) => r.finish(who, p, v)],
  ['GET', /^projects\/([\w-]+)\/versions\/([\w-]+)\/file$/, (r, who, [p, v]) => r.file(who, p, v)],
  ['POST', /^projects\/([\w-]+)\/versions\/([\w-]+)\/picture$/, (r, who, [p, v], b) => r.picture(who, p, v, b)],
  ['POST', /^projects\/([\w-]+)\/versions\/([\w-]+)\/decision$/, (r, who, [p, v], b) => r.decide(who, p, v, b)],
  ['POST', /^projects\/([\w-]+)\/versions\/([\w-]+)\/comments$/, (r, who, [p, v], b) => r.comment(who, p, v, b)],
  ['POST', /^projects\/([\w-]+)\/comments\/([\w-]+)\/state$/, (r, who, [p, c], b) => r.mark(who, p, c, b)],
  ['POST', /^projects\/([\w-]+)\/comments\/([\w-]+)\/place$/, (r, who, [p, c], b) => r.pin(who, p, c, b)],
];
/** What a key can ask, in its own project: what is there to add to, and to send. @type {[string, RegExp, Work][]} */
const SENDER = [
  ['GET', /^sender$/, async (r, who, [p]) => {
    const { name, items } = await r.project(who, p);
    return {
      project: { id: p, name }, login: who.login,
      items: items.map((i) => ({ id: i.id, kind: i.kind, name: i.name, sequence: i.sequence, versions: { '3d': i.tracks['3d']?.number ?? 0, render: i.tracks.render?.number ?? 0 } })),
    };
  }],
  ['POST', /^sender\/versions$/, (r, who, [p], b) => r.send(who, p, b)],
  ['POST', /^sender\/versions\/([\w-]+)\/finish$/, (r, who, [p, v]) => r.finish(who, p, v)],
];

/** @param {Request} request */
async function read(request) {
  if (Number(request.headers.get('content-length')) > LONGEST) throw new Refusal(413, 'request');
  const text = await request.text();
  if (text.length > LONGEST) throw new Refusal(413, 'request');
  try { return text ? JSON.parse(text) : {}; } catch { throw new Refusal(400, 'request'); }
}

/** @param {() => Promise<Response>} work */
async function refusing(work) {
  try { return await work(); } catch (e) {
    if (e instanceof Refusal) return answer(e.status, { problem: e.message, ...e.more });
    throw e;
  }
}

/** A person who has signed in. @param {Review} review @param {Request} request @param {string} path @param {Who} who @param {boolean} approved */
export const asPerson = (review, request, path, who, approved) => refusing(async () => {
  if (request.method === 'POST' && path === 'projects') {
    if (!approved) throw new Refusal(403, 'approval');
    return answer(200, await review.start(who, await read(request)));
  }
  for (const [method, shape, work] of PAGES) {
    const found = method === request.method && shape.exec(path);
    if (found) return answer(200, await work(review, who, /** @type {[string, string]} */ (found.slice(1)), method === 'POST' ? await read(request) : null));
  }
  throw new Refusal(404, 'missing');
});

/** Blender, with a key instead of a cookie. @param {Review} review @param {Request} request @param {string} path @param {string} key */
export const asSender = (review, request, path, key) => refusing(async () => {
  const holder = /^vr_[\w-]{32}$/.test(key) ? await review.holder(key) : null;
  if (!holder) throw new Refusal(401, 'key');
  for (const [method, shape, work] of SENDER) {
    const found = method === request.method && shape.exec(path);
    if (found) return answer(200, await work(review, holder.who, [holder.project, found[1] ?? ''], method === 'POST' ? await read(request) : null));
  }
  throw new Refusal(404, 'missing');
});
