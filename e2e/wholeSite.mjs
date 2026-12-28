// What the browser tests of the whole site share. Run "npm run build" first. Pass a folder to also save screenshots there.
// Vercel's part is played by a small server here, with the real sign-in code, an in-memory Postgres and a stand-in for GitHub.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { asRequest, localServer, reply } from '../scripts/review-local.mjs';

const shots = process.argv[2];
if (shots) await mkdir(shots, { recursive: true });
const axe = await readFile('node_modules/axe-core/axe.min.js', 'utf8');
const { headers } = JSON.parse(await readFile('vercel.json', 'utf8'));
export const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    // Two pages on one computer find each other by address. Hidden addresses need a network that passes names around.
    '--disable-features=WebRtcHideLocalIpsWithMdns'],
});

/** A site with nobody in it. */
export async function site() {
  const world = { broken: false, now: 0, calls: [] };
  const { db, github, access, files } = localServer(() => url, { now: () => world.now, broken: () => world.broken });
  const answer = async (req, res, next) => {
    for (const rule of headers) if (new RegExp(`^${rule.source}$`).test(req.url.split('?')[0])) for (const h of rule.headers) res.setHeader(h.key, h.value);
    const mine = /^\/(api|studio|files)(\/|$)/.exec(req.url)?.[1];
    if (!mine) return next();
    if (mine === 'api') world.calls.push(req.url);
    const request = await asRequest(req);
    const response = mine === 'api' ? await access.handle(request) : mine === 'files' ? await files.handle(request) : access.guard(request);
    return response ? reply(response, res) : next();
  };
  const server = await preview({
    root: 'apps/playground', configFile: false, logLevel: 'error', preview: { port: 0, host: 'localhost' },
    plugins: [{ name: 'vercel', configurePreviewServer: (s) => { s.middlewares.use((req, res, next) => { answer(req, res, next).catch(next); }); } }],
  });
  const url = `http://localhost:${server.httpServer.address().port}`;
  const errors = [];
  /** One person's browser. */
  const person = async ({ routed = true, ...options } = {}) => {
    const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, ...options });
    // The browser never reaches GitHub: it is sent straight on to where GitHub would send it back.
    // Watching requests turns the browser's cache off, so a test of the cache goes without.
    if (routed) await context.route(/\/api\/auth\/start(\?.*)?$/, async (r) => {
      const response = await r.fetch({ maxRedirects: 0 });
      const { location } = response.headers();
      await r.fulfill({ response, headers: { ...response.headers(), location: location.startsWith('https://github.com/') ? github.authorize(location) : location } });
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|status of (403|503)/.test(m.text()) && !/\/api\/phone\//.test(m.location().url)) errors.push(m.text()); });
    return page;
  };
  return {
    url, world, db, files, github, person, errors,
    /** From the login page, or another one with the same button. */
    async signIn(page, id, login, from = '/login/') {
      github.user = { ...github.user, id, login };
      await page.goto(`${url}${from}`);
      await button(page, 'Sign in with GitHub', 'link').click();
      await page.waitForURL(/\/(login|studio|review)\/(\?.*)?$/);
    },
    async close() { for (const c of browser.contexts()) if (c.pages().some((p) => p.url().startsWith(url))) await c.close(); await server.close(); await db.close(); assert.deepEqual(errors, []); },
  };
}
export const button = (page, name, role = 'button') => page.getByRole(role, { name, exact: true });
export const shoot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
export const accessible = async (page, what) => {
  await page.evaluate(axe);
  assert.deepEqual(await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, { preload: false, runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  }), [], what);
};
/** Runs named tests a few at a time, then exits with 1 if any failed. A second argument runs only matching names. */
export async function run(tests, lanes = availableParallelism() >= 4 ? 3 : 2) {
  let failed = 0;
  const wanted = Object.entries(tests).filter(([name]) => name.includes(process.argv[3] ?? ''));
  await Promise.all(Array.from({ length: lanes }, async (_, lane) => {
    for (const [name, run] of wanted.filter((_, i) => i % lanes === lane)) {
      try { await run(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}\n     ${e.stack.split('\n').find((l) => /e2e\/(?!wholeSite)/.test(l)) ?? ''}`);
        // The pages of a failed test would go on drawing and slow down the next one until it fails too.
        if (lanes === 1) await Promise.all(browser.contexts().map((c) => c.close()));
      }
    }
  }));
  await browser.close();
  process.exit(failed ? 1 : 0);
}
