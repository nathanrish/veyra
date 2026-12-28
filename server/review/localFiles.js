// @ts-check
import { randomBytes } from 'node:crypto';

/** Storage for a developer's computer and the tests. It keeps files in memory and is as strict as the real one. */
export class LocalFiles {
  /** @type {Map<string, { type: string, body: Buffer }>} */
  held = new Map();
  /** @type {Map<string, { path: string, method: string, type: string, size: number, ends: number }>} */
  #links = new Map();
  /** @param {() => string} site Where handle answers. @param {() => number} [now] */
  constructor(site, now = Date.now) { this.site = site; this.now = now; }

  /** @param {string} path @param {string} method @param {string} type @param {number} size */
  #link(path, method, type, size) {
    const secret = randomBytes(16).toString('base64url');
    this.#links.set(secret, { path, method, type, size, ends: this.now() + 60 * 60_000 });
    return `${this.site()}/files/${secret}`;
  }
  /** @param {string} path @param {string} type @param {number} size */
  async place(path, type, size) { return { url: this.#link(path, 'PUT', type, size), headers: { 'Content-Type': type } }; }
  /** @param {string} path */
  async link(path) { return this.#link(path, 'GET', '', 0); }
  /** @param {string} path */
  async size(path) { return this.held.get(path)?.body.length ?? null; }
  /** @param {string[]} paths */
  async remove(paths) { for (const p of paths) this.held.delete(p); }

  /** @param {Request} request @returns {Promise<Response>} */
  async handle(request) {
    const link = this.#links.get(new URL(request.url).pathname.replace('/files/', ''));
    if (!link || link.method !== request.method || link.ends < this.now()) return new Response('', { status: 403 });
    if (link.method === 'PUT') {
      const body = Buffer.from(await request.arrayBuffer());
      if (body.length > link.size || request.headers.get('content-type') !== link.type || this.held.has(link.path)) return new Response('', { status: 400 });
      this.held.set(link.path, { type: link.type, body });
      return Response.json({});
    }
    const file = this.held.get(link.path);
    if (!file) return new Response('', { status: 404 });
    // Browsers ask for a video in pieces, and cannot jump in one that does not come so.
    const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '') ?? [];
    const start = Number(from ?? 0), end = to ? Math.min(Number(to), file.body.length - 1) : file.body.length - 1;
    const headers = { 'Content-Type': file.type, 'Accept-Ranges': 'bytes', ...(from ? { 'Content-Range': `bytes ${start}-${end}/${file.body.length}` } : {}) };
    return new Response(new Uint8Array(file.body.subarray(start, end + 1)), { status: from ? 206 : 200, headers });
  }
}
