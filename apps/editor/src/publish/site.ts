import { strToU8, zipSync } from 'fflate';
import { hasKinds, usesPhysics, type Scene } from '@veyra/core';
import { siteHtml } from '@veyra/player/site';
import type { AssetFiles } from '../projectFile.ts';

export type SiteFiles = Map<string, Uint8Array<ArrayBuffer>>;

/** Marks a folder or branch as one Veyra wrote, so publishing never replaces anything else. */
export const SITE_MARKER = 'veyra/site.json';

const README = `This folder is a complete web page, made with Veyra.

Upload everything in it to any web host, keeping the folders as they are. It
needs no account and never contacts Veyra. Opening index.html straight from your
computer does not work, because browsers block 3D pages there.

The software in the "veyra" folder is open source. Its licences are in the
same folder.
`;

/** Larger than everything else in the player together, so only pages that use it carry it. */
const isPhysics = (name: string) => name.startsWith('physics');
const isThings = (name: string) => name.startsWith('things');

/** Every file of the published page. The player's files come from the editor's own build. */
export function buildSite(scene: Scene, files: AssetFiles, player: Record<string, string>): SiteFiles {
  const text = (s: string) => strToU8(s) as Uint8Array<ArrayBuffer>;
  const site: SiteFiles = new Map([
    ['index.html', text(siteHtml(scene))],
    ['scene.json', text(JSON.stringify(scene))],
    ['README.txt', text(README)],
    [SITE_MARKER, text(JSON.stringify({ madeWith: 'Veyra', formatVersion: scene.formatVersion }))],
  ]);
  for (const [name, code] of Object.entries(player)) if ((!isPhysics(name) || usesPhysics(scene)) && (!isThings(name) || hasKinds(scene))) site.set(`veyra/${name}`, text(code));
  for (const { file } of scene.assets) {
    const bytes = files.get(file);
    if (!bytes) throw new Error(`${file} is missing from this project`);
    site.set(file, new Uint8Array(bytes));
  }
  return site;
}

export const zipSite = (site: SiteFiles) => zipSync(Object.fromEntries(site), { level: 6 }) as Uint8Array<ArrayBuffer>;
export const sizeOf = (site: SiteFiles) => [...site.values()].reduce((sum, b) => sum + b.byteLength, 0);
