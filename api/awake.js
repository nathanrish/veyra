// @ts-check
import { access } from '../server/live.js';

/**
 * Run by the schedule in vercel.json, and by nothing else: its trigger there leaves it without an address,
 * so the site's own protection cannot stand in its way.
 */
export async function POST() {
  await access.awake();
  console.log('The database is awake.');
  return new Response(null, { status: 204 });
}
