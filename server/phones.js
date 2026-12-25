// @ts-check
import { createHash } from 'node:crypto';

/** @typedef {import('./people.js').Sql} Sql */

/** How long a code on the screen can be used. */
export const CODE_LASTS = 5 * 60_000;
/** What two browsers say to find each other is a few kilobytes. */
const LONGEST = 20_000;

/** @param {unknown} code */
export const isCode = (code) => typeof code === 'string' && /^[\w-]{22}$/.test(code); // 128 random bits.
/** @param {unknown} words */
export const isWords = (words) => typeof words === 'string' && words.length > 0 && words.length <= LONGEST;
/** The code itself is never stored, so nobody who reads the table can join. @param {string} code */
const hidden = (code) => createHash('sha256').update(code).digest('base64url');

/**
 * Helps a phone and a computer find each other. It passes on one message each way and forgets them.
 * After that the two talk directly, so no picture, scene or movement comes past here.
 */
export class Phones {
  #sql;
  #now;
  /** @type {Promise<unknown> | null} */
  #ready = null;
  /** @param {Sql} sql @param {() => number} [now] */
  constructor(sql, now = Date.now) { this.#sql = sql; this.#now = now; }

  async #table() {
    this.#ready ??= this.#sql`create table if not exists phones (
      code text primary key, person bigint not null, offer text, answer text, ends timestamptz not null)`;
    try { await this.#ready; } catch (e) { this.#ready = null; throw e; } // Try again next time.
  }

  /** Forgets every code that has run out. */
  async clear() {
    await this.#table();
    await this.#sql`delete from phones where ends < ${new Date(this.#now())}`;
  }

  /** The computer waits under a code. @param {number} person @param {string} code @param {string} offer */
  async wait(person, code, offer) {
    await this.clear();
    const rows = await this.#sql`insert into phones (code, person, offer, ends) values (${hidden(code)}, ${person}, ${offer}, ${new Date(this.#now() + CODE_LASTS)})
      on conflict (code) do update set offer = excluded.offer, answer = null, ends = excluded.ends where phones.person = excluded.person returning code`;
    return rows.length > 0;
  }

  /** The phone takes what the computer said. Only the first to ask gets it. @param {string} code @returns {Promise<string | null>} */
  async take(code) {
    await this.#table();
    const rows = await this.#sql`with found as (select code, offer from phones where code = ${hidden(code)} and offer is not null and ends >= ${new Date(this.#now())} for update)
      update phones set offer = null from found where phones.code = found.code returning found.offer`;
    return rows[0]?.offer ?? null;
  }

  /** Whether somebody has taken what the computer said, and not answered yet. @param {string} code */
  async busy(code) {
    await this.#table();
    return (await this.#sql`select code from phones where code = ${hidden(code)} and offer is null and answer is null and ends >= ${new Date(this.#now())}`).length > 0;
  }

  /** @param {string} code @param {string} answer */
  async answer(code, answer) {
    await this.#table();
    const rows = await this.#sql`update phones set answer = ${answer}
      where code = ${hidden(code)} and offer is null and answer is null and ends >= ${new Date(this.#now())} returning code`;
    return rows.length > 0;
  }

  /** The computer asks whether the phone has answered. Once it has, nothing is left here. @param {number} person @param {string} code @returns {Promise<string | null>} */
  async collect(person, code) {
    await this.#table();
    const rows = await this.#sql`delete from phones where code = ${hidden(code)} and person = ${person} and answer is not null returning answer`;
    return rows[0]?.answer ?? null;
  }
}
