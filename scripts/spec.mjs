// Fails when a criterion in specs/ has no test naming it, or a test names a criterion that does not exist.
// Where a spec lists test cases, every criterion of that phase needs one.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const files = (...patterns) => execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...patterns], { encoding: 'utf8' }).trim().split('\n');
const proofs = new Map();
const cases = new Map();
const planned = new Set();
for (const file of files('specs/phase-*.md')) {
  const text = readFileSync(file, 'utf8');
  const own = [];
  for (const [, id, proof] of text.matchAll(/^\| (P\d+-\d+) \| (\w+) \|/gm)) {
    if (proofs.has(id)) throw new Error(`${id} is defined twice`);
    proofs.set(id, proof);
    own.push(id);
  }
  if (text.includes('\n## Test cases\n')) for (const id of own) planned.add(id);
  for (const [, id, proves] of text.matchAll(/^\| (T\d+-\d+) \| ([^|]+) \|/gm)) {
    if (cases.has(id)) throw new Error(`${id} is defined twice`);
    cases.set(id, proves.split(', '));
  }
}
const cased = new Set([...cases.values()].flat());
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
  ...[...planned].filter((id) => !cased.has(id)).map((id) => `${id} has no test case`),
  ...[...cases].flatMap(([id, proves]) => proves.filter((p) => !proofs.has(p)).map((p) => `${id} proves ${p}, which no spec defines`)),
];
for (const p of problems) console.log(p);
const waiting = (kind) => [...proofs].filter(([, proof]) => proof === kind).map(([id]) => id).join(', ') || 'none';
console.log(`${proofs.size} criteria, ${tested.size} covered by tests, ${cases.size} test cases written ahead. Needs a person: ${waiting('person')}. Not built yet: ${waiting('later')}`);
if (problems.length) process.exit(1);
