// The review on your own computer, with no account anywhere: npm run dev:review
// Everything is kept in memory, so it is gone when this stops.
import { PGlite } from '@electric-sql/pglite';
import { Access } from '../server/access.js';
import { People } from '../server/people.js';
import { Phones } from '../server/phones.js';
import { LocalFiles } from '../server/review/localFiles.js';
import { Review } from '../server/review/review.js';
import { FakeSignIn } from '../server/test/fakeGitHub.js';

/** Veyra's whole server side, on an in-memory Postgres and with a stand-in for GitHub. address says where it answers. */
export function localServer(address, { now = () => 0, broken = () => false, adminId = 99 } = {}) {
  const db = new PGlite();
  const github = new FakeSignIn('client', 'secret');
  const sql = async (strings, ...values) => {
    if (broken()) throw new Error('connection refused');
    return (await db.sql(strings, ...values)).rows;
  };
  const time = () => Date.now() + now();
  const files = new LocalFiles(address, time);
  const access = new Access({ people: new People(sql), phones: new Phones(sql, time), review: new Review(sql, files, time), clientId: 'client', clientSecret: 'secret', adminId, fetch: github.fetch, now: time });
  return { db, github, files, access };
}

/** Between Node's own requests and those that the server's code takes. */
export async function asRequest(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
}
export async function reply(response, res) {
  res.statusCode = response.status;
  for (const [k, v] of response.headers) if (k !== 'set-cookie') res.setHeader(k, v);
  res.setHeader('Set-Cookie', response.headers.getSetCookie());
  res.end(Buffer.from(await response.arrayBuffer()));
}

/** Serves the page as it is in the source, and signs whoever comes in as "you". */
export async function serveLocally(port = 5180) {
  const { createServer } = await import('vite');
  let url = '';
  const { github, access, files, db } = localServer(() => url, { adminId: 1 });
  github.user = { ...github.user, login: 'you' };
  const answer = async (req, res, next) => {
    const [, mine] = /^\/(api|files)\//.exec(req.url) ?? [];
    if (!mine) return req.url === '/' ? reply(new Response(null, { status: 302, headers: { Location: '/review/' } }), res) : next();
    const request = await asRequest(req), response = await (mine === 'api' ? access : files).handle(request);
    const to = response.headers.get('location');
    if (to?.startsWith('https://github.com/')) response.headers.set('location', github.authorize(to));
    return reply(response, res);
  };
  const server = await createServer({
    root: 'apps/review', logLevel: 'warn', server: { port, host: 'localhost' },
    plugins: [{ name: 'veyra-server', configureServer: (s) => { s.middlewares.use((req, res, next) => { answer(req, res, next).catch(next); }); } }],
  });
  await server.listen();
  url = `http://localhost:${server.httpServer.address().port}`;
  return { url, files, db, close: async () => { await server.close(); await db.close(); } };
}

if (import.meta.main) {
  const { url } = await serveLocally(Number(process.env.PORT) || undefined);
  console.log(`Review: ${url}/review/  (kept in memory until you stop it)`);
}
