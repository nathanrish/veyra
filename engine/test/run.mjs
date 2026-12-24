// Compares a build of the engine, running in Chromium, with desktop Blender.
//
//   node engine/test/run.mjs <dist folder of the build> [python with the bpy package]
//
// Prints one line for each criterion of specs/engine.md and fails if any is not met.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';
import { differences } from './compare.mjs';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const [build, python = 'python3'] = process.argv.slice(2);
if (!build || !existsSync(path.join(build, 'blender.js'))) throw new Error('usage: run.mjs <dist folder> [python]');
const out = mkdtempSync(path.join(tmpdir(), 'engine-test-'));
const desktop = (step) => execFileSync(python, [path.join(here, 'desktop.py'), step, out], { stdio: 'pipe', timeout: 120_000 });

// The page needs these headers for shared memory; the one-thread build ignores them.
const isolated = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
const types = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
const served = { '/': readFileSync(path.join(here, 'page.html')), '/worker.js': readFileSync(path.join(here, 'worker.js')) };
for (const name of ['blender.js', 'blender.wasm', 'blender.data']) {
  const file = path.join(build, name);
  served[`/${name}`] = existsSync(file) ? readFileSync(file) : brotliDecompressSync(readFileSync(`${file}.br`));
}
const server = http
  .createServer((request, response) => {
    const body = served[request.url];
    if (!body) return response.writeHead(404).end();
    const type = request.url === '/' ? 'text/html' : (types[path.extname(request.url)] ?? 'application/octet-stream');
    response.writeHead(200, { ...isolated, 'Content-Type': type, 'Content-Length': body.length }).end(body);
  })
  .listen(0, '127.0.0.1');
await new Promise((ready) => server.once('listening', ready));

const read = (name) => JSON.parse(readFileSync(path.join(out, name), 'utf8'));
const results = [];
const check = (id, title, problems) => {
  results.push(problems.length);
  console.log(`${problems.length ? 'FAIL' : 'pass'} ${id} ${title}`);
  for (const line of problems.slice(0, 12)) console.log(`       ${line}`);
};
const only = (names) => (lines) => lines.filter((line) => names.some((name) => line.startsWith(name)));

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
try {
  desktop('make');
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const base64 = (file) => readFileSync(file).toString('base64');
  const run = await page.evaluate((input) => window.run(input), {
    script: '/in/tab.py',
    files: {
      '/in/tab.py': base64(path.join(here, 'tab.py')),
      '/in/scene.py': base64(path.join(here, 'scene.py')),
      '/in/desktop.blend': base64(path.join(out, 'desktop.blend')),
    },
  });
  if (!run.files['/out/report.json']) throw new Error(`the engine did not finish:\n${run.output.slice(-3000)}`);
  // The desktop file is kept apart, so that only files from the tab are opened below.
  mkdirSync(path.join(out, 'tab'));
  for (const [name, data] of Object.entries(run.files))
    writeFileSync(path.join(out, name.endsWith('.blend') ? 'tab' : '', path.basename(name)), Buffer.from(data, 'base64'));
  execFileSync(python, [path.join(here, 'desktop.py'), 'open', path.join(out, 'tab')], { stdio: 'pipe', timeout: 120_000 });

  const [wanted, report, opened] = [read('desktop.json'), read('report.json'), read('tab/opened.json')];
  const inTab = differences(wanted, report.built);
  console.log(`Blender ${report.version}, started in ${run.started} s, scene built in ${report.seconds} s; files in ${out}`);
  check('EN-01', 'a file saved in the tab opens in desktop Blender with everything in it', [
    ...differences(report.built, opened.tab),
    ...differences(report.built, opened['tab-compressed']),
  ]);
  check('EN-02', 'a desktop file opened and saved in the tab is unchanged on the desktop', differences(wanted, opened.returned));
  check('EN-03', 'smooth subdivision gives the same shapes as desktop Blender',
    only(['Smooth', 'Simple', 'Open sheet', 'Creased', 'Multires', 'Node subdivision', 'Rigged'])(inTab));
  check('EN-04', 'voxel remesh and volumes give the same shapes as desktop Blender', only(['Voxel', 'Node volume'])(inTab));
  check('EN-05', 'everything else in the scene matches desktop Blender',
    inTab.filter((line) => !/^(Smooth|Simple|Open sheet|Creased|Multires|Node|Rigged|Voxel)/.test(line)));
  check('EN-06', 'the tab reads a desktop file, and its own, as they were saved', [
    ...differences(wanted, report.opened),
    ...differences(report.built, report.reopened),
  ]);
} finally {
  await browser.close();
  server.close();
}
if (results.some(Boolean)) process.exitCode = 1;
