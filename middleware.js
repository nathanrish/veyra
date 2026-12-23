// @ts-check
import { Access } from './server/access.js';

/** Runs before Vercel hands out any file of the studio. It checks a signature and asks no database. */
const access = new Access({ people: null, clientSecret: process.env.GITHUB_CLIENT_SECRET });

export default (/** @type {Request} */ request) => access.guard(request) ?? undefined;
export const config = { matcher: ['/studio', '/studio/:path*'], runtime: 'nodejs' };
