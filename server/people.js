// @ts-check
/**
 * @typedef {'waiting' | 'approved' | 'declined'} Status
 * @typedef {{ id: number, login: string, status: Status, askedAt: string, answeredAt: string | null }} Person
 * @typedef {(strings: TemplateStringsArray, ...values: any[]) => Promise<any[]>} Sql Runs a query and gives its rows.
 */

const DROPPED = ['CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED', 'ECONNRESET', 'EPIPE'];

/**
 * Asks once more when the connection had gone away, as it does while the server sleeps between visitors.
 * Every question here gives the same result when asked twice.
 * @param {Sql} sql @returns {Sql}
 */
export const patient = (sql) => async (strings, ...values) => {
  try { return await sql(strings, ...values); } catch (e) {
    if (!DROPPED.includes(/** @type {any} */ (e)?.code)) throw e;
    return sql(strings, ...values);
  }
};

/** Everyone who has signed in. Besides the few minutes in phones.js, and the projects that people make in review/, this table is all that Veyra stores about anybody. */
export class People {
  #sql;
  /** @type {Promise<unknown> | null} */
  #ready = null;
  /** @param {Sql} sql */
  constructor(sql) { this.#sql = sql; }

  async #table() {
    this.#ready ??= this.#sql`create table if not exists people (
      id bigint primary key, login text not null,
      status text not null default 'waiting' check (status in ('waiting', 'approved', 'declined')),
      asked_at timestamptz not null default now(), answered_at timestamptz)`;
    try { await this.#ready; } catch (e) { this.#ready = null; throw e; } // Try again next time.
  }

  /** @param {any} row @returns {Person} */
  #person = (row) => ({
    id: Number(row.id), login: row.login, status: row.status,
    askedAt: new Date(row.asked_at).toISOString(), answeredAt: row.answered_at && new Date(row.answered_at).toISOString(),
  });

  /** Remembers someone, or their new name. Never changes the answer they were given. @param {number} id @param {string} login */
  async arrive(id, login) {
    await this.#table();
    const rows = await this.#sql`insert into people (id, login) values (${id}, ${login})
      on conflict (id) do update set login = excluded.login returning *`;
    return this.#person(rows[0]);
  }

  /** @param {number} id @returns {Promise<Person | null>} */
  async find(id) {
    await this.#table();
    const rows = await this.#sql`select * from people where id = ${id}`;
    return rows[0] ? this.#person(rows[0]) : null;
  }

  /** Those waiting come first, longest wait at the top. */
  async list() {
    await this.#table();
    const rows = await this.#sql`select * from people order by status <> 'waiting', asked_at limit 1000`;
    return rows.map(this.#person);
  }

  /** @param {number} id @param {Status} status @returns {Promise<Person | null>} */
  async answer(id, status) {
    await this.#table();
    const rows = await this.#sql`update people set status = ${status}, answered_at = now() where id = ${id} returning *`;
    return rows[0] ? this.#person(rows[0]) : null;
  }

  /** @param {number} id */
  async forget(id) {
    await this.#table();
    await this.#sql`delete from people where id = ${id}`;
  }
}
