/** Characters that come with Veyra. Their files are made by scripts/characters.mjs, and their pictures by scripts/character-pictures.mjs. */
export interface ReadyCharacter { name: string; file: string }

const FOLDER = 'characters/';
export const CHARACTERS: readonly ReadyCharacter[] = [
  { name: 'Knight', file: 'knight' }, { name: 'Barbarian', file: 'barbarian' }, { name: 'Mage', file: 'mage' },
  { name: 'Rogue', file: 'rogue' }, { name: 'Hooded rogue', file: 'rogue-hooded' }, { name: 'Skeleton', file: 'skeleton-minion' },
  { name: 'Skeleton warrior', file: 'skeleton-warrior' }, { name: 'Skeleton mage', file: 'skeleton-mage' }, { name: 'Skeleton rogue', file: 'skeleton-rogue' },
];
/** KayKit's are taller than Veyra's door. This makes them as tall as people. */
export const CHARACTER_SCALE = 0.72;
export const pictureOf = ({ file }: ReadyCharacter): string => `${FOLDER}${file}.jpg`;

const fetched = new Map<string, ArrayBuffer>();
/** The model's file. It is fetched once, however many are added. */
export async function fetchCharacter({ name, file }: ReadyCharacter): Promise<ArrayBuffer> {
  const known = fetched.get(file);
  if (known) return known;
  const answer = await fetch(`${FOLDER}${file}.glb`).catch(() => null);
  if (!answer?.ok) throw new Error(`${name} could not be fetched. Check your connection, then try again.`);
  const bytes = await answer.arrayBuffer();
  fetched.set(file, bytes);
  return bytes;
}
