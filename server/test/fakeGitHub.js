import { createHash } from 'node:crypto';

/** Enough of GitHub to sign in with. It is as strict as the real one about codes and secrets. */
export class FakeSignIn {
  /** Who is at the keyboard. */
  user = { id: 1, login: 'ada', email: 'ada@example.com', name: 'Ada L', avatar_url: 'https://example.com/a.png' };
  down = false;
  /** @type {Map<string, { challenge: string, redirect: string, user: object }>} */
  #codes = new Map();
  #tokens = new Map();
  /** @param {string} clientId @param {string} clientSecret */
  constructor(clientId, clientSecret) { this.clientId = clientId; this.clientSecret = clientSecret; }

  /** What happens when the person presses Authorize: the address GitHub sends them back to. @param {string} address */
  authorize(address) {
    const { searchParams: q } = new URL(address);
    if (q.get('client_id') !== this.clientId || q.get('code_challenge_method') !== 'S256') throw new Error('bad request');
    const code = `code-${this.#codes.size + 1}`;
    this.#codes.set(code, { challenge: q.get('code_challenge') ?? '', redirect: q.get('redirect_uri') ?? '', user: this.user });
    return `${q.get('redirect_uri')}?code=${code}&state=${q.get('state')}`;
  }

  fetch = async (/** @type {any} */ url, /** @type {any} */ options) => {
    if (this.down) return new Response('', { status: 503 });
    if (url === 'https://github.com/login/oauth/access_token') {
      const { client_id, client_secret, code, redirect_uri, code_verifier } = JSON.parse(options.body);
      const known = this.#codes.get(code);
      const right = known && client_id === this.clientId && client_secret === this.clientSecret && redirect_uri === known.redirect
        && createHash('sha256').update(code_verifier).digest('base64url') === known.challenge;
      this.#codes.delete(code);
      if (!right) return Response.json({ error: 'bad_verification_code' });
      const token = `gho_secret_${this.#tokens.size + 1}`;
      this.#tokens.set(token, known.user);
      return Response.json({ access_token: token });
    }
    const user = this.#tokens.get(options.headers.Authorization.replace('Bearer ', ''));
    return user ? Response.json(user) : new Response('', { status: 401 });
  };
}
