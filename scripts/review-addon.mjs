// Packs Blender's add-on for the review page to hand out. The page and the add-on that it gives always fit together that way.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';

const folder = 'blender/veyra_review';
const files = readdirSync(folder, { withFileTypes: true }).filter((f) => f.isFile());
writeFileSync('apps/review/public/veyra-review.zip', zipSync(Object.fromEntries(files.map(({ name }) => [name, readFileSync(`${folder}/${name}`)])), { mtime: new Date(2026, 0, 1) }));
