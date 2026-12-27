// Presses random things in the editor to find crashes that nobody thought to test.
// MONKEY_SEED replays a failure. MONKEY_STEPS sets the length.
import assert from 'node:assert/strict';
import { button, open, run } from './harness.mjs';

const first = Number(process.env.MONKEY_SEED ?? 1);
const steps = Number(process.env.MONKEY_STEPS ?? 120);

const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};

const press = (seed) => async () => {
  const { page, errors, close } = await open();
  page.on('dialog', (d) => d.dismiss());
  // This studio has no site behind it. With someone to answer, a room opens, and is pressed around in too. Nobody ever comes.
  await page.route('**/api/phone/*', (r) => r.fulfill({ json: r.request().url().endsWith('/collect') ? { answer: null } : {} }));
  const next = random(seed);
  const log = [];
  // Every other run starts with two versions, or it would rarely get to comparing them.
  if (seed % 2 === 0) { await button(page, 'History').click(); await button(page, 'New version').click(); }
  try {
    for (let i = 0; i < steps; i++) {
      const roll = next(), a = next(), b = next();
      // Work inside the page keeps this fast. The project list and preview have tests of their own.
      log.push(await page.evaluate(([roll, a, b]) => {
        const pick = (items) => items[Math.floor(a * items.length)];
        if (roll < 0.65) {
          const el = pick([...document.querySelectorAll('button')].filter((x) => !x.disabled && x.offsetParent
            && !/^(Projects|Download|Import)/.test(x.textContent)));
          el?.click();
          return `press ${el?.textContent || el?.ariaLabel}`;
        }
        if (roll < 0.8) {
          const el = pick([...document.querySelectorAll('select')].filter((x) => !x.disabled));
          const option = el && [...el.options].filter((o) => !o.disabled)[Math.floor(b * el.options.length)];
          if (!option) return 'nothing to choose';
          Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, option.value);
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return `choose ${option.textContent} in ${el.ariaLabel ?? el.id}`;
        }
        if (roll < 0.95) {
          const el = pick([...document.querySelectorAll('input')].filter((x) => x.offsetParent && !['file', 'checkbox', 'color'].includes(x.type)));
          if (!el) return 'nothing to fill';
          const value = ['', '-3', '0', '1.5', '999', 'abc', '1e9'][Math.floor(b * 7)];
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return `type ${value} in ${el.ariaLabel ?? el.id}`;
        }
        window.veyraEditor.store.clock.seek(b * (window.veyraEditor.store.timeline?.duration ?? 0));
        return 'seek';
      }, [roll, a, b]));
      if (i % 10 === 9) await page.waitForTimeout(30); // Let it draw.
      assert.deepEqual(errors, []);
      if (await page.locator('dialog[open]').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(50); }
    }
    // Loading checks the whole scene, so surviving a reload means it stayed valid.
    await page.waitForFunction(() => window.veyraEditor.store.state.save === 'saved');
    // Doing every step again has to give the same scene, or the history would be thrown away here.
    const kept = () => page.evaluate(() => { const { store } = window.veyraEditor; return { scene: store.finished, steps: store.state.steps, versions: store.state.versions }; });
    const before = await kept();
    await page.reload();
    await page.waitForFunction(() => window.veyraEditor?.viewport);
    assert.deepEqual(await kept(), before);
    log.push(`${before.steps.length} steps in the history`);
    await button(page, 'Undo').waitFor();
    await close();
  } catch (e) {
    e.message += `\n     errors: ${errors.join(' | ')}\n     last steps: ${log.slice(-12).join(', ')}`;
    throw e;
  }
};

await run(Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`random presses, seed ${first + i}`, press(first + i)])));
