// @ts-check
import { createHash, randomBytes } from 'node:crypto';
import { asked, LARGEST, ROOM, SHARE, TYPES } from './shapes.js';

/**
 * @typedef {import('../people.js').Sql} Sql
 * @typedef {{ id: number, login: string }} Who
 * @typedef {{
 *   place(path: string, type: string, size: number): Promise<{ url: string, headers: Record<string, string> }>,
 *   link(path: string): Promise<string>,
 *   size(path: string): Promise<number | null>,
 *   remove(paths: string[]): Promise<void>,
 * }} Files Private storage. place gives an address that takes one file for a while, and link one that hands it out.
 */

/** Something the asker did wrong, with the status to answer. */
export class Refusal extends Error {
  /** @param {number} status @param {string} problem @param {object} [more] */
  constructor(status, problem, more = {}) { super(problem); this.status = status; this.more = more; }
}
/** The same answer for what is not there and what is none of the asker's business. */
const missing = () => new Refusal(404, 'missing');

const DAY = 24 * 60 * 60_000;
const id = () => randomBytes(12).toString('base64url');
/** @param {string} key */
const hidden = (key) => createHash('sha256').update(key).digest('base64url');
/** @param {any} date */
const iso = (date) => (date ? new Date(date).toISOString() : null);
/** @param {any} e */
const taken = (e) => e?.code === '23505';

/** Projects, what is in them, and what people say about it. */
export class Review {
  #sql; #files; #now;
  /** @type {Promise<unknown> | null} */
  #ready = null;
  /** @param {Sql} sql @param {Files} files @param {() => number} [now] */
  constructor(sql, files, now = Date.now) { this.#sql = sql; this.#files = files; this.#now = now; }

  /** What is given as text and read as JSON stays text in the table, since nothing is ever searched in it. */
  async #tables() {
    const sql = this.#sql;
    const make = async () => {
      await sql`create table if not exists review_projects (
        id text primary key, name text not null, maker bigint not null, made_at timestamptz not null)`;
      // A person is known by number once they have been here, because a GitHub name can pass to someone else.
      await sql`create table if not exists review_members (
        project text not null references review_projects on delete cascade, login text not null, person bigint,
        primary key (project, login))`;
      await sql`create index if not exists review_members_person on review_members (person)`;
      await sql`create table if not exists review_keys (
        id text primary key, hash text not null unique, project text not null references review_projects on delete cascade,
        person bigint not null, name text not null, made_at timestamptz not null, used_at timestamptz)`;
      await sql`create index if not exists review_keys_project on review_keys (project)`;
      await sql`create table if not exists review_items (
        id text primary key, project text not null references review_projects on delete cascade,
        kind text not null check (kind in ('model', 'shot')), name text not null, sequence text, place integer not null default 0,
        first integer, last integer, made_at timestamptz not null)`;
      await sql`create unique index if not exists review_items_name on review_items (project, kind, lower(name))`;
      // A version has no number until its file has arrived.
      await sql`create table if not exists review_versions (
        id text primary key, item text not null references review_items on delete cascade, track text not null check (track in ('3d', 'render')),
        number integer, file text not null, size bigint not null, manifest text not null, uses text not null, note text, picture text,
        person bigint not null, login text not null, sent_at timestamptz not null, unique (item, track, number))`;
      await sql`create table if not exists review_uses (
        shot text not null references review_versions on delete cascade, model text not null references review_items on delete cascade,
        number integer not null, changed boolean not null, primary key (shot, model, number))`;
      await sql`create index if not exists review_uses_model on review_uses (model)`;
      await sql`create table if not exists review_decisions (
        id bigint generated always as identity primary key, version text not null references review_versions on delete cascade,
        state text not null check (state in ('approved', 'changes')), person bigint not null, login text not null, at timestamptz not null)`;
      await sql`create index if not exists review_decisions_version on review_decisions (version)`;
      await sql`create table if not exists review_comments (
        id text primary key, version text not null references review_versions on delete cascade, body text not null, anchor text not null, picture text,
        state text not null default 'open' check (state in ('open', 'fixed', 'accepted')), person bigint not null, login text not null, at timestamptz not null,
        state_person bigint, state_login text, state_at timestamptz)`;
      await sql`create index if not exists review_comments_version on review_comments (version)`;
      // Only where somebody pinned a comment again. Everywhere else its spot is worked out.
      await sql`create table if not exists review_places (
        comment text not null references review_comments on delete cascade, version text not null references review_versions on delete cascade,
        anchor text not null, login text not null, primary key (comment, version))`;
      await sql`create index if not exists review_places_version on review_places (version)`;
    };
    this.#ready ??= make();
    try { await this.#ready; } catch (e) { this.#ready = null; throw e; } // Try again next time.
  }

  // Who may do what

  /** @param {Who} who */
  async #arrive(who) {
    await this.#tables();
    await this.#sql`update review_members set person = ${who.id} where login = ${who.login.toLowerCase()} and person is null`;
  }

  /** The project, if this person is in it. @param {Who} who @param {string} project */
  async #enter(who, project) {
    await this.#arrive(who);
    const [row] = await this.#sql`select p.* from review_projects p join review_members m on m.project = p.id where p.id = ${project} and m.person = ${who.id}`;
    if (!row) throw missing();
    return { id: row.id, name: row.name, mine: Number(row.maker) === who.id };
  }

  /** Who a key from Blender stands for, and the one project that it opens. @param {string} key */
  async holder(key) {
    await this.#tables();
    const [row] = await this.#sql`update review_keys k set used_at = ${new Date(this.#now())} from review_members m
      where k.hash = ${hidden(key)} and m.project = k.project and m.person = k.person returning k.project, k.person, m.login`;
    return row ? { project: /** @type {string} */ (row.project), who: { id: Number(row.person), login: row.login } } : null;
  }

  // Projects

  /** @param {Who} who */
  async projects(who) {
    await this.#arrive(who);
    const rows = await this.#sql`select p.id, p.name, p.made_at, p.maker,
      (select count(*)::int from review_items i where i.project = p.id and i.kind = 'model') as models,
      (select count(*)::int from review_items i where i.project = p.id and i.kind = 'shot') as shots
      from review_projects p join review_members m on m.project = p.id where m.person = ${who.id} order by p.made_at desc, p.id`;
    return rows.map((r) => ({ id: r.id, name: r.name, models: r.models, shots: r.shots, mine: Number(r.maker) === who.id }));
  }

  /** @param {Who} who @param {unknown} body */
  async start(who, body) {
    const { name } = checked(asked.project, body);
    await this.#arrive(who);
    const project = id();
    await this.#sql`with made as (insert into review_projects (id, name, maker, made_at) values (${project}, ${name}, ${who.id}, ${new Date(this.#now())}) returning id)
      insert into review_members (project, login, person) select id, ${who.login.toLowerCase()}, ${who.id}::bigint from made`;
    return { id: project };
  }

  /** Everything that the project's own page shows. @param {Who} who @param {string} project */
  async project(who, project) {
    const { id: _, ...own } = await this.#enter(who, project);
    const [items, members, keys] = await Promise.all([
      this.#overview(project),
      this.#sql`select login, person is not null as here from review_members where project = ${project} order by login`,
      this.#sql`select id, name, made_at, used_at from review_keys where project = ${project} and person = ${who.id} order by made_at`,
    ]);
    return {
      id: project, ...own, items, members: members.map((m) => ({ login: m.login, here: m.here })),
      keys: keys.map((k) => ({ id: k.id, name: k.name, madeAt: iso(k.made_at), usedAt: iso(k.used_at) })),
    };
  }

  /** Each item with its newest versions. @param {string} project */
  async #overview(project) {
    const items = await this.#sql`select * from review_items where project = ${project} order by place, made_at, id`;
    const versions = await this.#sql`select distinct on (v.item, v.track) v.id, v.item, v.track, v.number, v.file, v.manifest, v.picture, v.sent_at, v.login,
      (select d.state from review_decisions d where d.version = v.id order by d.id desc limit 1) as decision
      from review_versions v join review_items i on i.id = v.item where i.project = ${project} and v.number is not null order by v.item, v.track, v.number desc`;
    const open = await this.#sql`select v.item, count(*)::int as n from review_comments c join review_versions v on v.id = c.version join review_items i on i.id = v.item
      where i.project = ${project} and c.state = 'open' group by v.item`;
    const uses = await this.#sql`select v.item as shot, v.number as shot_number, u.shot as version, u.model, u.number, u.changed from review_uses u
      join review_versions v on v.id = u.shot join review_items i on i.id = v.item where i.project = ${project}`;
    const waiting = new Map(open.map((r) => [r.item, r.n]));
    return items.map((i) => {
      /** @param {string} track */
      const newest = (track) => {
        const v = versions.find((v) => v.item === i.id && v.track === track);
        return v ? { id: v.id, number: v.number, file: v.file, manifest: JSON.parse(v.manifest), picture: v.picture, sentAt: iso(v.sent_at), by: v.login, decision: v.decision ?? null } : null;
      };
      const model = newest('3d');
      return {
        id: i.id, kind: i.kind, name: i.name, sequence: i.sequence, first: i.first, last: i.last, open: waiting.get(i.id) ?? 0,
        tracks: { '3d': model, render: newest('render') },
        // What the newest 3D version of this shot is made of.
        uses: uses.filter((u) => u.version === model?.id).map((u) => ({ item: u.model, number: u.number, changed: u.changed })),
      };
    });
  }

  /** @param {Who} who @param {string} project */
  async end(who, project) {
    const { mine } = await this.#enter(who, project);
    if (!mine) throw new Refusal(403, 'maker');
    await this.#clear(await this.#sql`select v.id, v.file, i.project from review_versions v join review_items i on i.id = v.item where i.project = ${project}`);
    await this.#sql`delete from review_projects where id = ${project}`;
    return {};
  }

  // The files go first: a row without its file can be deleted again, but a file without its row is lost and still takes up room.
  /** @param {any[]} versions */
  async #clear(versions) { if (versions.length) await this.#files.remove(versions.map((v) => pathOf(v.project, v.id, v.file))); }

  /** @param {Who} who @param {string} project @param {unknown} body */
  async invite(who, project, body) {
    const login = checked(asked.member, body).login.replace('@', '').toLowerCase();
    await this.#enter(who, project);
    await this.#sql`insert into review_members (project, login) values (${project}, ${login}) on conflict do nothing`;
    return {};
  }

  /** @param {Who} who @param {string} project @param {string} login */
  async dismiss(who, project, login) {
    await this.#enter(who, project);
    const [row] = await this.#sql`select m.person, p.maker from review_members m join review_projects p on p.id = m.project where m.project = ${project} and m.login = ${login}`;
    if (!row) throw missing();
    if (row.person !== null && Number(row.person) === Number(row.maker)) throw new Refusal(403, 'maker');
    await this.#sql`delete from review_keys where project = ${project} and person = ${row.person}`;
    await this.#sql`delete from review_members where project = ${project} and login = ${login}`;
    return {};
  }

  /** The only time that the key itself is known here. @param {Who} who @param {string} project @param {unknown} body */
  async key(who, project, body) {
    const { name } = checked(asked.key, body);
    await this.#enter(who, project);
    const key = `vr_${randomBytes(24).toString('base64url')}`;
    await this.#sql`insert into review_keys (id, hash, project, person, name, made_at) values (${id()}, ${hidden(key)}, ${project}, ${who.id}, ${name}, ${new Date(this.#now())})`;
    return { key };
  }

  /** @param {Who} who @param {string} project @param {string} key */
  async withdraw(who, project, key) {
    await this.#enter(who, project);
    await this.#sql`delete from review_keys where id = ${key} and project = ${project} and person = ${who.id}`;
    return {};
  }

  // Models and shots

  /** @param {string} project @param {string} item */
  async #item(project, item) {
    const [row] = await this.#sql`select * from review_items where id = ${item} and project = ${project}`;
    if (!row) throw missing();
    return row;
  }

  /** @param {Who} who @param {string} project @param {unknown} body */
  async add(who, project, body) {
    const wanted = checked(asked.item, body);
    if ((wanted.first ?? 0) > (wanted.last ?? wanted.first ?? 0)) throw new Refusal(400, 'range');
    await this.#enter(who, project);
    const { item, made } = await this.#named(project, wanted);
    if (!made) throw new Refusal(409, 'name');
    return { id: item };
  }

  /** The item of that name, made if need be. @param {string} project @param {{ kind: string, name: string, sequence?: string, first?: number, last?: number }} wanted */
  async #named(project, { kind, name, sequence, first, last }) {
    const item = id();
    const rows = await this.#sql`insert into review_items (id, project, kind, name, sequence, first, last, place, made_at)
      select ${item}, ${project}, ${kind}, ${name}, ${kind === 'shot' ? sequence ?? 'Shots' : null}::text, ${first ?? null}::int, ${last ?? null}::int, coalesce(max(place), 0) + 1, ${new Date(this.#now())}::timestamptz
      from review_items where project = ${project} on conflict do nothing returning id`;
    if (rows[0]) return { item, made: true };
    const [there] = await this.#sql`select id from review_items where project = ${project} and kind = ${kind} and lower(name) = lower(${name})`;
    return { item: /** @type {string} */ (there.id), made: false };
  }

  /** @param {Who} who @param {string} project @param {string} item @param {unknown} body */
  async change(who, project, item, body) {
    const wanted = checked(asked.change, body);
    await this.#enter(who, project);
    const now = await this.#item(project, item);
    const { name = now.name, first = now.first, last = now.last, move } = wanted;
    const sequence = now.kind === 'shot' ? wanted.sequence ?? now.sequence : null;
    if (first !== null && last !== null && first > last) throw new Refusal(400, 'range');
    try {
      await this.#sql`update review_items set name = ${name}, sequence = ${sequence}, first = ${first}, last = ${last} where id = ${item}`;
    } catch (e) { if (taken(e)) throw new Refusal(409, 'name'); throw e; }
    if (move) {
      // The next one of its own sequence in that direction, and the two change places.
      const all = await this.#sql`select id, place from review_items where project = ${project} and kind = ${now.kind} and sequence is not distinct from ${sequence} order by place, made_at, id`;
      const at = all.findIndex((r) => r.id === item), other = all[at + (move === 'up' ? -1 : 1)];
      if (other) await this.#sql`update review_items set place = case id when ${item} then ${other.place}::int else ${all[at].place}::int end where id in (${item}, ${other.id})`;
    }
    return {};
  }

  /** @param {Who} who @param {string} project @param {string} item */
  async remove(who, project, item) {
    await this.#enter(who, project);
    await this.#item(project, item);
    await this.#clear(await this.#sql`select id, file, ${project} as project from review_versions where item = ${item}`);
    await this.#sql`delete from review_items where id = ${item}`;
    return {};
  }

  /** One item with every version, and all that was said about them. @param {Who} who @param {string} project @param {string} item */
  async item(who, project, item) {
    const { name } = await this.#enter(who, project);
    const own = await this.#item(project, item);
    const [versions, decisions, comments, places, items] = await Promise.all([
      this.#sql`select id, track, number, file, size, manifest, note, picture is not null as pictured, login, sent_at from review_versions where item = ${item} and number is not null order by number desc`,
      this.#sql`select d.version, d.state, d.login, d.at from review_decisions d join review_versions v on v.id = d.version where v.item = ${item} order by d.id desc`,
      this.#sql`select c.*, v.track, v.number from review_comments c join review_versions v on v.id = c.version where v.item = ${item} order by c.at, c.id`,
      this.#sql`select p.comment, p.anchor, p.login, v.number from review_places p join review_versions v on v.id = p.version where v.item = ${item} order by v.number`,
      this.#overview(project),
    ]);
    return {
      project: { id: project, name }, id: item, kind: own.kind, name: own.name, sequence: own.sequence, first: own.first, last: own.last,
      versions: versions.map((v) => ({
        id: v.id, track: v.track, number: v.number, file: v.file, size: Number(v.size), manifest: JSON.parse(v.manifest), note: v.note, pictured: v.pictured, by: v.login, sentAt: iso(v.sent_at),
        decisions: decisions.filter((d) => d.version === v.id).map((d) => ({ state: d.state, by: d.login, at: iso(d.at) })),
      })),
      comments: comments.map((c) => ({
        id: c.id, track: c.track, number: c.number, text: c.body, picture: c.picture, by: c.login, at: iso(c.at), state: c.state, stateBy: c.state_login, stateAt: iso(c.state_at),
        /** Where it is, from the version that it was made on and from each one where it was pinned again. */
        places: [{ number: c.number, anchor: JSON.parse(c.anchor), by: c.login }, ...places.filter((p) => p.comment === c.id).map((p) => ({ number: p.number, anchor: JSON.parse(p.anchor), by: p.login }))],
      })),
      /** Enough about the others to say what is used where. */
      others: items.map(({ id, kind, name, tracks, uses }) => ({
        id, kind, name, uses,
        newest: { '3d': tracks['3d'] && { number: tracks['3d'].number, decision: tracks['3d'].decision }, render: tracks.render && { number: tracks.render.number, decision: tracks.render.decision } },
      })),
    };
  }

  // Versions

  /** Makes room for a version, and says where its file goes. @param {Who} who @param {string} project @param {unknown} body */
  async send(who, project, body) {
    const wanted = checked(asked.version, body);
    const { track, type } = TYPES[wanted.file];
    if (wanted.size > LARGEST) throw new Refusal(413, 'large', { most: LARGEST });
    await this.#enter(who, project);
    await this.#tidy();
    await this.#room(project, wanted.size);
    let item;
    if (wanted.item) item = (await this.#item(project, wanted.item)).id;
    else if (wanted.kind && wanted.name) ({ item } = await this.#named(project, { kind: wanted.kind, name: wanted.name, ...(wanted.sequence ? { sequence: wanted.sequence } : {}) }));
    else throw new Refusal(400, 'request');
    const version = id();
    await this.#sql`insert into review_versions (id, item, track, file, size, manifest, uses, note, person, login, sent_at) values
      (${version}, ${item}, ${track}, ${wanted.file}, ${wanted.size}, ${JSON.stringify(wanted.manifest)}, ${JSON.stringify(wanted.uses ?? [])}, ${wanted.note ?? null}, ${who.id}, ${who.login}, ${new Date(this.#now())})`;
    return { item, version, upload: await this.#files.place(pathOf(project, version, wanted.file), type, wanted.size) };
  }

  /** Finished files only: an upload that never arrived must not keep the site, or a project, full. */
  async #held() {
    const [site] = await this.#sql`select coalesce(sum(size), 0)::bigint as held from review_versions where number is not null`;
    return Number(site.held);
  }
  /** @param {string} project */
  async #heldBy(project) {
    const [row] = await this.#sql`select coalesce(sum(v.size), 0)::bigint as held from review_versions v join review_items i on i.id = v.item
      where i.project = ${project} and v.number is not null`;
    return Number(row.held);
  }
  /** @param {string} project @param {number} size */
  async #room(project, size) {
    if (await this.#held() + size > ROOM) throw new Refusal(507, 'full');
    if (await this.#heldBy(project) + size > SHARE) throw new Refusal(507, 'share');
  }

  /** Forgets what was begun a day ago and never finished, in every project. */
  async #tidy() {
    const old = await this.#sql`select v.id, v.file, i.project from review_versions v join review_items i on i.id = v.item
      where v.number is null and v.sent_at < ${new Date(this.#now() - DAY)}`;
    await this.#clear(old);
    for (const { id } of old) await this.#sql`delete from review_versions where id = ${id} and number is null`;
  }

  /** The file is there: now it is a version, and never changes again. @param {Who} who @param {string} project @param {string} version */
  async finish(who, project, version) {
    await this.#enter(who, project);
    const [row] = await this.#sql`select v.*, i.kind from review_versions v join review_items i on i.id = v.item where v.id = ${version} and i.project = ${project} and v.person = ${who.id}`;
    if (!row) throw missing();
    if (row.number !== null) return { item: row.item, version, number: row.number };
    const path = pathOf(project, version, row.file);
    if (await this.#files.size(path) !== Number(row.size)) {
      await this.#files.remove([path]);
      await this.#sql`delete from review_versions where id = ${version} and number is null`;
      throw new Refusal(409, 'upload');
    }
    try { await this.#room(project, Number(row.size)); } catch (e) {
      await this.#files.remove([path]);
      await this.#sql`delete from review_versions where id = ${version} and number is null`;
      throw e;
    }
    const number = await this.#number(version, row.item, row.track);
    if (row.kind === 'shot' && row.track === '3d') {
      for (const { item, version: used, changed } of JSON.parse(row.uses)) {
        // Only what is really there in this project.
        await this.#sql`insert into review_uses (shot, model, number, changed)
          select ${version}, i.id, v.number, ${changed === true}::boolean from review_items i join review_versions v on v.item = i.id and v.track = '3d' and v.number = ${used}
          where i.id = ${item} and i.project = ${project} and i.kind = 'model' on conflict (shot, model, number) do update set changed = review_uses.changed or excluded.changed`;
      }
      const { first, last } = JSON.parse(row.manifest);
      await this.#sql`update review_items set first = ${first}, last = ${last} where id = ${row.item}`;
    }
    return { item: row.item, version, number };
  }

  /** Two people may finish at the same moment, and then one of them asks again. @param {string} version @param {string} item @param {string} track */
  async #number(version, item, track) {
    for (let turn = 0; ; turn++) {
      try {
        const [row] = await this.#sql`update review_versions set number = (select coalesce(max(number), 0) + 1 from review_versions where item = ${item} and track = ${track}), sent_at = ${new Date(this.#now())}
          where id = ${version} and number is null returning number`;
        if (row) return /** @type {number} */ (row.number);
        return /** @type {number} */ ((await this.#sql`select number from review_versions where id = ${version}`)[0].number);
      } catch (e) { if (!taken(e) || turn > 5) throw e; }
    }
  }

  /** @param {string} project @param {string} version */
  async #version(project, version) {
    const [row] = await this.#sql`select v.* from review_versions v join review_items i on i.id = v.item where v.id = ${version} and i.project = ${project} and v.number is not null`;
    if (!row) throw missing();
    return row;
  }

  /** An address to fetch the file from, which soon runs out. @param {Who} who @param {string} project @param {string} version */
  async file(who, project, version) {
    await this.#enter(who, project);
    return { url: await this.#files.link(pathOf(project, version, (await this.#version(project, version)).file)) };
  }

  /** The first browser that shows a version takes its picture. @param {Who} who @param {string} project @param {string} version @param {unknown} body */
  async picture(who, project, version, body) {
    const { picture } = checked(asked.picture, body);
    await this.#enter(who, project);
    await this.#version(project, version);
    await this.#sql`update review_versions set picture = ${picture} where id = ${version} and picture is null`;
    return {};
  }

  /** @param {Who} who @param {string} project @param {string} version @param {unknown} body */
  async decide(who, project, version, body) {
    const { state } = checked(asked.decision, body);
    await this.#enter(who, project);
    await this.#version(project, version);
    await this.#sql`insert into review_decisions (version, state, person, login, at) values (${version}, ${state}, ${who.id}, ${who.login}, ${new Date(this.#now())})`;
    return {};
  }

  // Comments

  /** @param {Who} who @param {string} project @param {string} version @param {unknown} body */
  async comment(who, project, version, body) {
    const { text, anchor, picture } = checked(asked.comment, body);
    await this.#enter(who, project);
    if ((await this.#version(project, version)).track !== anchor.on) throw new Refusal(400, 'request');
    const comment = id();
    await this.#sql`insert into review_comments (id, version, body, anchor, picture, person, login, at) values
      (${comment}, ${version}, ${text}, ${JSON.stringify(anchor)}, ${picture ?? null}, ${who.id}, ${who.login}, ${new Date(this.#now())})`;
    return { id: comment };
  }

  /** @param {string} project @param {string} comment */
  async #comment(project, comment) {
    const [row] = await this.#sql`select c.id, v.item, v.track, v.number from review_comments c join review_versions v on v.id = c.version join review_items i on i.id = v.item where c.id = ${comment} and i.project = ${project}`;
    if (!row) throw missing();
    return row;
  }

  /** @param {Who} who @param {string} project @param {string} comment @param {unknown} body */
  async mark(who, project, comment, body) {
    const { state } = checked(asked.state, body);
    await this.#enter(who, project);
    await this.#comment(project, comment);
    await this.#sql`update review_comments set state = ${state}, state_person = ${who.id}, state_login = ${who.login}, state_at = ${new Date(this.#now())} where id = ${comment}`;
    return {};
  }

  /** Pins a comment again in a later version. @param {Who} who @param {string} project @param {string} comment @param {unknown} body */
  async pin(who, project, comment, body) {
    const { version, anchor } = checked(asked.place, body);
    await this.#enter(who, project);
    const own = await this.#comment(project, comment), there = await this.#version(project, version);
    if (there.item !== own.item || there.track !== own.track || anchor.on !== own.track || there.number <= own.number) throw new Refusal(400, 'request');
    await this.#sql`insert into review_places (comment, version, anchor, login) values (${comment}, ${version}, ${JSON.stringify(anchor)}, ${who.login})
      on conflict (comment, version) do update set anchor = excluded.anchor, login = excluded.login`;
    return {};
  }

  /** Someone deletes their account. What they made alone goes with them, and what others work with stays, without their name. @param {number} person */
  async forget(person) {
    await this.#tables();
    const alone = await this.#sql`select p.id from review_projects p where p.maker = ${person} and not exists (select 1 from review_members m where m.project = p.id and m.person <> ${person})`;
    for (const { id } of alone) await this.end({ id: person, login: '' }, id);
    // Somebody else has to be able to delete the project one day.
    await this.#sql`update review_projects p set maker = coalesce((select min(m.person) from review_members m where m.project = p.id and m.person <> ${person}), 0) where p.maker = ${person}`;
    const gone = 'someone who left';
    const [me] = await this.#sql`select login from review_members where person = ${person} limit 1`;
    await this.#sql`delete from review_keys where person = ${person}`;
    await this.#sql`delete from review_members where person = ${person}`;
    await this.#sql`update review_versions set person = 0, login = ${gone} where person = ${person}`;
    await this.#sql`update review_decisions set person = 0, login = ${gone} where person = ${person}`;
    await this.#sql`update review_comments set person = 0, login = ${gone} where person = ${person}`;
    await this.#sql`update review_comments set state_person = 0, state_login = ${gone} where state_person = ${person}`;
    if (me) await this.#sql`update review_places set login = ${gone} where lower(login) = ${me.login}`;
  }
}

/** Nobody can guess it, and nothing that a person typed is in it. @param {string} project @param {string} version @param {string} file */
const pathOf = (project, version, file) => `review/${project}/${version}/file.${file}`;

/**
 * @template T @param {{ safeParse(value: unknown): { success: boolean, data?: T, error?: any } }} shape @param {unknown} body
 * @returns {T}
 */
function checked(shape, body) {
  const { success, data, error } = shape.safeParse(body);
  if (!success) throw new Refusal(400, error.issues.some((/** @type {any} */ i) => i.message === 'range') ? 'range' : 'request', { where: error.issues[0]?.path?.join('.') });
  return /** @type {T} */ (data);
}
