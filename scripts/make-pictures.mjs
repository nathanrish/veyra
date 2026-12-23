// Photographs every ready-made scene for the gallery. Run "npm run build" first, and again afterwards to include the pictures.
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ root: 'apps/playground', logLevel: 'error', preview: { port: 0 } });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1012, height: 640 } });
await page.addInitScript(() => { window.veyraFullLight = true; });
await page.goto(server.resolvedUrls.local[0]);
for (const name of await page.locator('.gallery button').allTextContents()) {
  await page.getByRole('button', { name, exact: true }).dispatchEvent('click');
  await page.waitForFunction((name) => window.veyraPlayground?.toy.ready.name === name, name);
  await page.addStyleTag({ content: '.veyra-game { visibility: hidden } .scene { position: fixed !important; z-index: 9; inset: 0 auto auto 0; width: 348px; height: 234px }' });
  await page.waitForTimeout(900);
  const id = await page.evaluate(() => window.veyraPlayground.toy.ready.id);
  await page.screenshot({ clip: { x: 0, y: 0, width: 348, height: 234 }, path: `apps/playground/src/pictures/${id}.jpg`, type: 'jpeg', quality: 62 });
}
await browser.close();
await server.close();
