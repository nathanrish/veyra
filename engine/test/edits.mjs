// Checks edits through engine/host: that the page draws what Blender has, and how long an edit takes.
//
//   node engine/test/edits.mjs <dist folder of the build>
//
// BROWSER picks the browser, see browser.mjs.
//
// Prints one line for each criterion of specs/engine.md and fails if any is not met.
import { openBrowser } from './browser.mjs';
import { serve } from './serve.mjs';

// Other browsers run the same code more slowly. The studio needs half a second.
const limit = (process.env.BROWSER ?? 'chromium') === 'chromium' ? 300 : 500;
const server = await serve(process.argv[2]);
const browser = await openBrowser();
console.log(browser.name);
const check = (id, title, problems) => {
  console.log(`${problems.length ? 'FAIL' : 'pass'} ${id} ${title}`);
  for (const line of problems.slice(0, 8)) console.log(`       ${String(line).slice(0, 400)}`);
  if (problems.length) process.exitCode = 1;
};
try {
  const page = await browser.newPage();
  page.on('pageerror', (problem) => console.log(problem.stack));
  await page.goto(`${server.url}/edits.html`);
  await page.evaluate(async () => {
    while (!window.ready) await new Promise((later) => setTimeout(later, 50));
    await window.ready;
  });

  // First, while the engine is fresh, so that nothing else takes part in the times.
  const speed = [];
  const amount = [];
  for (const editMode of [false, true]) {
    const { rounds, wrong } = await page.evaluate((mode) => window.bevels(mode), editMode);
    // The first edit also sets things up that later ones find ready.
    const times = rounds.slice(1).map((r) => r.ms).sort((a, b) => a - b);
    const [middle, slowest] = [times[times.length >> 1], times.at(-1)];
    const how = editMode ? 'shape kept open' : 'shape opened for each edit';
    console.log(`     bevel on ${rounds[0].faces} faces, ${how}: ${middle} ms, slowest ${slowest}, first ${rounds[0].ms}, inside Blender ${rounds.map((r) => r.inBlender)}`);
    // Only the way the studio will work: it keeps the shape open while a person edits it.
    if (editMode && middle >= limit) speed.push(`${how}: ${middle} ms`);
    if (wrong) amount.push(`${how}: ${wrong}`);
    const most = Math.max(...rounds.map((r) => r.sent));
    if (rounds.some((r) => !r.sent)) amount.push(`${how}: an edit sent nothing`);
    if (most > 1000 || rounds.some((r, i) => i && r.whole)) amount.push(`${how}: sent ${most} triangles`);
  }
  check('EN-08', `a typical bevel on an open shape of 50,000 faces reaches the page in less than ${limit} ms`, speed);
  check('EN-09', 'it sends under 1,000 of 100,000 triangles, and a place that is drawn leads back to its face', [
    ...amount,
    ...(await page.evaluate(() => window.pick())),
  ]);

  const wandered = [];
  for (const seed of [11, 42, 7]) wandered.push(...(await page.evaluate((s) => window.wander(40, s), seed)).map((line) => `seed ${seed}, ${line}`));
  check('EN-07', 'after every one of 120 edits the page has the shape that Blender has', wandered);
  check('EN-10', 'a failing edit says why, and the engine goes on; a saved file opens again', await page.evaluate(() => window.failures()));
  check('EN-11', 'undo, redo and saving keep the texture layout and colours of 300 shapes', await page.evaluate(() => window.undo()));
  check('EN-12', 'an edit that starts twelve threads of its own comes back', await page.evaluate(() => window.threads()));
} finally {
  await browser.close();
  server.close();
}
