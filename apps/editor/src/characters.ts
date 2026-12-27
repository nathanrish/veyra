/** Characters that come with Veyra. scripts/people.mjs and scripts/characters.mjs make their files, and scripts/character-pictures.mjs their pictures. */
export interface ReadyCharacter { name: string; file: string; scale: number }

const FOLDER = 'characters/';
const person = (name: string): ReadyCharacter => ({ name, file: `people/${name.toLowerCase().replaceAll(' ', '-')}`, scale: 1 });
/** From Microsoft Rocketbox. */
export const PEOPLE: readonly ReadyCharacter[] = [
  'Woman', 'Man', 'Businesswoman', 'Man in a tie', 'Woman in a headscarf', 'Man in a tracksuit', 'Woman in a blazer', 'Older man', 'Doctor', 'Builder', 'Girl', 'Boy',
].map(person);
/** From KayKit, whose characters are taller than Veyra's door. The scale makes them as tall as people. */
export const FANTASY: readonly ReadyCharacter[] = [
  { name: 'Knight', file: 'knight' }, { name: 'Barbarian', file: 'barbarian' }, { name: 'Mage', file: 'mage' },
  { name: 'Rogue', file: 'rogue' }, { name: 'Hooded rogue', file: 'rogue-hooded' }, { name: 'Skeleton', file: 'skeleton-minion' },
  { name: 'Skeleton warrior', file: 'skeleton-warrior' }, { name: 'Skeleton mage', file: 'skeleton-mage' }, { name: 'Skeleton rogue', file: 'skeleton-rogue' },
].map((c) => ({ ...c, scale: 0.72 }));
export const CHARACTERS: readonly ReadyCharacter[] = [...PEOPLE, ...FANTASY];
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
