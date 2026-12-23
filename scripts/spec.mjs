// Fails when a criterion in specs/ has no test naming it, or a test names a criterion that does not exist.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const files = (...patterns) => execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...patterns], { encoding: 'utf8' }).trim().split('\n');
const proofs = new Map();
for (const file of files('specs/phase-*.md')) {
  for (const [, id, proof] of readFileSync(file, 'utf8').matchAll(/^\| (P\d+-\d+) \| (\w+) \|/gm)) {
    if (proofs.has(id)) throw new Error(`${id} is defined twice`);
    proofs.set(id, proof);
  }
}
// Only titles count: an id in a comment proves nothing.
const tested = new Set();
for (const file of files('*.test.ts', 'e2e/*.mjs')) {
  for (const [title] of readFileSync(file, 'utf8').matchAll(/^\s*(?:it\('|async ')[^']*/gm)) {
    for (const [id] of title.matchAll(/P\d+-\d+/g)) tested.add(id);
  }
}
const problems = [
  ...[...proofs].filter(([id, proof]) => proof === 'auto' && !tested.has(id)).map(([id]) => `${id} has no test`),
  ...[...tested].filter((id) => !proofs.has(id)).map((id) => `a test names ${id}, which no spec defines`),
];
for (const p of problems) console.log(p);
const waiting = (kind) => [...proofs].filter(([, proof]) => proof === kind).map(([id]) => id).join(', ') || 'none';
console.log(`${proofs.size} criteria, ${tested.size} covered by tests. Needs a person: ${waiting('person')}. Not built yet: ${waiting('later')}`);
if (problems.length) process.exit(1);
