// @ts-check
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * Signed values for cookies. Anyone can read them, but only the server can make or change them.
 * The key comes from the GitHub client secret, so there is one secret to look after, and replacing
 * it signs everyone out.
 */
export class Seal {
  #key;
  /** @param {string} secret */
  constructor(secret) { this.#key = Buffer.from(hkdfSync('sha256', secret, '', 'veyra cookies v1', 32)); }

  /** @param {string} kind @param {string} body */
  #sign(kind, body) { return createHmac('sha256', this.#key).update(`${kind}.${body}`).digest(); }

  /**
   * The kind is part of the signature, so one kind of cookie cannot stand in for another.
   * @param {string} kind @param {object} value @param {number} expires in milliseconds since 1970
   */
  close(kind, value, expires) {
    const body = Buffer.from(JSON.stringify({ ...value, expires })).toString('base64url');
    return `${body}.${this.#sign(kind, body).toString('base64url')}`;
  }

  /**
   * The value, or null if it is missing, changed or too old.
   * @param {string} kind @param {string | undefined} sealed @param {number} now
   * @returns {any}
   */
  open(kind, sealed, now) {
    const [body, signature, extra] = (sealed ?? '').split('.');
    if (!body || !signature || extra !== undefined) return null;
    const given = Buffer.from(signature, 'base64url');
    const right = this.#sign(kind, body);
    if (given.length !== right.length || !timingSafeEqual(given, right)) return null;
    const value = JSON.parse(Buffer.from(body, 'base64url').toString());
    return value.expires > now ? value : null;
  }
}
