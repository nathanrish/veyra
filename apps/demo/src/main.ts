import { mount, type FrameInfo, type Player } from '@veyra/player';
import { crowdScene } from './crowd.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('stage');
const message = $('message');
const readout = $('readout');
const button = $<HTMLButtonElement>('speed');

/** Set by the "embedded" build, for hosts that do not serve .glb files. */
declare const __EMBEDDED_MODEL__: string | null;
const loadAsset = __EMBEDDED_MODEL__ === null ? undefined : async () =>
  Uint8Array.from(atob(__EMBEDDED_MODEL__!), (c) => c.charCodeAt(0)).buffer;

const WARM_UP_MS = 1000;
const TEST_MS = 6000;

let player: Player | undefined;
let onFrame: ((info: FrameInfo) => void) | undefined;

async function show(scene: unknown, reducedMotion?: boolean): Promise<void> {
  player?.dispose();
  player = await mount(stage, scene, { loadAsset, reducedMotion, onFrame: (info) => onFrame?.(info) });
  // For the browser test, which needs to know where things are on screen.
  (window as unknown as { veyra: Player }).veyra = player;
}

/** Counts real drawn frames, because a phone's own refresh rate hides how fast the code is. */
function measure(): Promise<{ fps: number; slowShare: number; drawCalls: number }> {
  return new Promise((resolve) => {
    const gaps: number[] = [];
    let drawCalls = 0;
    const start = performance.now();
    onFrame = (info) => {
      const elapsed = performance.now() - start;
      if (elapsed < WARM_UP_MS || info.gapMs === null) return;
      gaps.push(info.gapMs);
      drawCalls = info.drawCalls;
      if (elapsed < WARM_UP_MS + TEST_MS) return;
      onFrame = undefined;
      const total = gaps.reduce((a, b) => a + b, 0);
      // 34 ms rather than 33.3, so a steady 30 frames a second does not count as slow.
      resolve({ fps: (1000 * gaps.length) / total, slowShare: gaps.filter((g) => g > 34).length / gaps.length, drawCalls });
    };
  });
}

const sceneFile = await fetch('./scene.json').then((r) => r.json()).catch(() => null);

const fail = (error: unknown) => {
  console.error(error);
  message.textContent = `The scene could not start.\n${error instanceof Error ? error.message : String(error)}`;
};

try {
  await show(sceneFile);
  message.textContent = '';
  button.disabled = false;
} catch (error) {
  fail(error);
}

button.addEventListener('click', async () => {
  button.disabled = true;
  readout.textContent = 'Testing for 7 seconds. Keep this page in view.';
  try {
    // Someone who presses this has asked for motion.
    await show(crowdScene(200), false);
    const { fps, slowShare, drawCalls } = await measure();
    readout.textContent = `${fps.toFixed(0)} frames per second with 200 moving objects. `
      + `${(slowShare * 100).toFixed(0)}% of frames were slower than 30 per second (${drawCalls} draw calls, ${innerWidth} × ${innerHeight} at ${devicePixelRatio}x).`;
    await show(sceneFile);
  } catch (error) {
    fail(error);
  }
  button.textContent = 'Run it again';
  button.disabled = false;
});
