// @ts-check
import { access } from '../server/live.js';

/** Every address under /api/ comes here. See vercel.json. */
export default { fetch: (/** @type {Request} */ request) => access.handle(request) };
