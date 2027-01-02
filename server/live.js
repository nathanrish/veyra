// @ts-check
import { rootCertificates } from 'node:tls';
import postgres from 'postgres';
import { Access } from './access.js';
import { patient, People } from './people.js';
import { Phones } from './phones.js';
import { blobFiles } from './review/blobFiles.js';
import { Review } from './review/review.js';
import { SUPABASE_CA } from './supabaseCa.js';

/** The live site's settings. Whatever is missing turns sign-in off and leaves the playground alone. */
const { DATABASE_URL, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, ADMIN_GITHUB_ID, SITE_ADDRESS, BLOB_STORE_ID, BLOB_READ_WRITE_TOKEN } = process.env;

/** Any Postgres will do. Nothing connects before the first question. @param {string} url */
const connect = (url) => postgres(url, {
  max: 2, idle_timeout: 20, connect_timeout: 10,
  prepare: false, // A shared pooler may answer each question from another connection.
  ssl: { ca: [...rootCertificates, SUPABASE_CA] },
  onnotice: () => {}, // "The table already exists" is no news.
});

const sql = DATABASE_URL ? connect(DATABASE_URL) : null;

/** Looking twice does no harm, but what is written twice could count twice. @param {import('./people.js').Sql} sql @returns {import('./people.js').Sql} */
const looking = (sql) => (strings, ...values) => (/^\s*(select|create)\b/.test(strings[0] ?? '') ? patient(sql) : sql)(strings, ...values);

export const access = new Access({
  people: sql && new People(patient(sql)),
  // Asked once only: a code that was taken cannot be taken again.
  phones: sql ? new Phones(patient(sql)) : undefined,
  review: sql && (BLOB_STORE_ID || BLOB_READ_WRITE_TOKEN) ? new Review(looking(sql), blobFiles) : undefined,
  clientId: GITHUB_CLIENT_ID, clientSecret: GITHUB_CLIENT_SECRET,
  site: SITE_ADDRESS ? new URL(SITE_ADDRESS).origin : undefined,
  adminId: ADMIN_GITHUB_ID ? Number(ADMIN_GITHUB_ID) : undefined,
});
