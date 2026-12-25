// Photographs the ready-made characters for the studio's picker. Run "npm run build" first, and again afterwards to include the pictures.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { CHARACTERS, PEOPLE } from '../apps/editor/src/characters.ts';

const server = await preview({ root: 'apps/editor', logLevel: 'error', preview: { port: 0 } });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 176, height: 208 } });
await page.addInitScript(() => { window.veyraFullLight = true; localStorage['veyra-welcomed'] = 'yes'; });
await page.goto(server.resolvedUrls.local[0]);
await page.waitForFunction(() => window.veyraEditor?.viewport);
await page.addStyleTag({ content: 'body * { visibility: hidden } .picture, .picture canvas { visibility: visible } .picture { position: fixed !important; z-index: 99; inset: 0 }' });
for (const character of CHARACTERS) {
  // People are told apart by their faces and clothes, and KayKit's by their whole shape.
  const eyes = !PEOPLE.includes(character) ? null : ['Girl', 'Boy'].includes(character.name) ? 1.25 : 1.6;
  await page.evaluate(async ({ character, eyes }) => {
    const { store } = window.veyraEditor;
    for (const { id } of store.state.scene.nodes.filter((n) => !n.light)) store.remove(id);
    const id = await store.addCharacter(character, () => [0, 0, 0]);
    store.change(id, 'Turn', { rotation: [0, 18, 0] });
    const { scene } = store.state;
    store.commit('Look', { ...scene, background: '#3b4252', camera: { ...scene.camera, ...(eyes ? { position: [0, eyes, 3], target: [0, eyes - 0.24, 0], fov: 18 } : { position: [0, 1.3, 5.2], target: [0, 0.95, 0], fov: 21 }) } });
    store.select(null);
    // Through a camera of the scene, nothing of the studio is in the picture.
    store.lookThrough('camera');
  }, { character, eyes });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `apps/editor/public/characters/${character.file}.jpg`, type: 'jpeg', quality: 80 });
}
await browser.close();
await server.close();
