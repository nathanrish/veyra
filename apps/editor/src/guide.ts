import type { Scene, SceneNode } from '@veyra/core';
import type { EditorState, WorkMode } from './store.ts';

/** The steps of a first game. What is done is read from the scene, so undo and reload need no care. */

export interface Prompt { title: string; text: string; /** The control to press, as a selector. */ mark?: string }
interface Step { mode: WorkMode; done(cast: Cast): boolean; prompt(cast: Cast): Prompt; /** What has to be selected first. */ about?: 'coin' | 'hero' }
interface Cast { scene: Scene; coin: SceneNode | undefined; hero: SceneNode | undefined }

/** What the empty stage begins with. Anything else was added by the person. */
const STAGE = new Set(['node-1', 'node-2', 'node-3', 'node-4']);
const PLAIN = { roughness: 0.55, metalness: 0, glow: 0 };
export const NEW_COLORS = { box: '#3f63f0', sphere: '#f0412e', cylinder: '#ffc62e', plane: '#ffffff' } as const;
const FAR_ENOUGH = 1.8;

function castOf(scene: Scene): Cast {
  const shapes = scene.nodes.filter((n) => n.shape && n.shape.type !== 'plane');
  const coin = shapes.find((n) => !STAGE.has(n.id) && n.id !== scene.player?.node);
  const hero = scene.nodes.find((n) => n.id === scene.player?.node) ?? shapes.find((n) => n !== coin);
  return { scene, coin, hero };
}

const STEPS: Step[] = [
  {
    mode: 'shape', done: ({ coin }) => !!coin,
    prompt: () => ({ title: 'Add something to find', text: 'Press Ball in the bar under the picture.', mark: '.add [title="Add a ball"]' }),
  },
  {
    mode: 'shape', about: 'coin', done: ({ coin, hero }) => !hero || Math.hypot(coin!.position[0] - hero.position[0], coin!.position[2] - hero.position[2]) >= FAR_ENOUGH,
    prompt: ({ hero }) => ({ title: 'Put it further away', text: `Drag the red or blue arrow on it, a little away from the ${hero!.name || 'other shape'}. That leaves some way to walk.` }),
  },
  {
    mode: 'look', about: 'coin',
    done: ({ coin }) => (Object.keys(PLAIN) as (keyof typeof PLAIN)[]).some((k) => coin!.shape![k] !== PLAIN[k]) || coin!.shape!.color !== NEW_COLORS[coin!.shape!.type],
    prompt: () => ({ title: 'Give it a look', text: 'Press a material, such as Chrome or Neon.', mark: '.materials' }),
  },
  {
    mode: 'animate', about: 'coin', done: ({ scene, coin }) => scene.timelines.some((t) => t.tracks.some((track) => track.node === coin!.id)),
    prompt: () => ({ title: 'Make it move', text: 'Press Bob, and it floats up and down.', mark: '.moves' }),
  },
  {
    mode: 'play', about: 'hero', done: ({ scene }) => !!scene.player,
    prompt: ({ hero }) => (hero ? { title: 'Choose who you play as', text: 'Next to In a game, choose The player.', mark: '.role' }
      : { title: 'Add someone to play as', text: 'Go back to Shape and add a Box.' }),
  },
  {
    mode: 'play', about: 'coin', done: ({ scene, coin }) => scene.interactions.some(({ when }) => when.event === 'touch' && when.node === coin!.id),
    prompt: () => ({ title: 'Decide how to win', text: 'Press When the player touches it. It will disappear, and the player wins.', mark: '.on-touch' }),
  },
  {
    mode: 'play', done: () => false,
    prompt: ({ coin }) => ({ title: 'Play it', text: `Press Preview, then Start. Walk into the ${coin!.name || 'shape'} with the arrow keys, or with the stick on a phone.`, mark: '.to-preview' }),
  },
];
export const STEP_COUNT = STEPS.length;
export const LAST_STEP = STEPS.length - 1;
const MODE_NAMES: Record<WorkMode, string> = { shape: 'Shape', look: 'Look', animate: 'Animate', play: 'Play' };

/** The first step that is not done yet, and the one thing to do for it now. */
export function whatNext({ scene, mode, selection }: Pick<EditorState, 'scene' | 'mode' | 'selection'>): { step: number; prompt: Prompt } {
  const cast = castOf(scene);
  const step = STEPS.findIndex((s) => !s.done(cast));
  const { mode: needed, about, prompt } = STEPS[step]!;
  const { title, text, mark } = prompt(cast);
  const node = about && cast[about];
  if (step !== LAST_STEP && mode !== needed) return { step, prompt: { title, text: `Go to ${MODE_NAMES[needed]}, at the top.`, mark: `.modes [data-mode="${needed}"]` } };
  if (node && selection !== node.id) return { step, prompt: { title, text: `Select the ${node.name || 'shape'}, in the picture or in the list.`, mark: `.item [data-node="${node.id}"]` } };
  return { step, prompt: { title, text, mark } };
}
