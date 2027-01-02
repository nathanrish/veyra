import { mount } from './index.ts';
import { MAX_SCENE_BYTES, readBody } from './models.ts';

/** Starts a published page. Everything it needs lies beside index.html. */
const stage = document.querySelector<HTMLElement>('.veyra-scene')!;
const message = document.querySelector<HTMLElement>('.veyra-message')!;
try {
  const response = await fetch('./scene.json');
  if (!response.ok) throw new Error('scene.json is missing');
  const player = await mount(stage, JSON.parse(new TextDecoder().decode(await readBody(response, 'scene.json', MAX_SCENE_BYTES))));
  message.remove();
  player.focus();
} catch (error) {
  console.error(error);
  message.textContent = 'This 3D scene could not start in this browser.';
  message.classList.add('veyra-failed');
}
