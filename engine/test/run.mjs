// Compares a build of the engine, running in a browser, with desktop Blender.
//
//   node engine/test/run.mjs <dist folder of the build> [python with the bpy package]
//
// BROWSER picks the browser, see browser.mjs.
//
// Prints one line for each criterion of specs/engine.md and fails if any is not met.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { differences } from './compare.mjs';
import { serve } from './serve.mjs';
import { openBrowser } from './browser.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [build, python = 'python3'] = process.argv.slice(2);
const out = mkdtempSync(path.join(tmpdir(), 'engine-test-'));
const desktop = (step) => execFileSync(python, [path.join(here, 'desktop.py'), step, out], { stdio: 'pipe', timeout: 120_000 });

const server = await serve(build);

const read = (name) => JSON.parse(readFileSync(path.join(out, name), 'utf8'));
const results = [];
const check = (id, title, problems) => {
  results.push(problems.length);
  console.log(`${problems.length ? 'FAIL' : 'pass'} ${id} ${title}`);
  for (const line of problems.slice(0, 12)) console.log(`       ${line}`);
};
const only = (names) => (lines) => lines.filter((line) => names.some((name) => line.startsWith(name)));

const browser = await openBrowser();
console.log(browser.name);
try {
  desktop('make');
  const page = await browser.newPage();
  await page.goto(`${server.url}/page.html`);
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
    inTab.filter((line) => !/^(Smooth|Simple|Open sheet|Creased|Multires|Node|Rigged|Voxel|Cut|Skin|Hull|Quads)/.test(line)));
  // Rounding steers how even quads are laid, so two builds of Blender differ by a few faces.
  const [asked, laid] = [wanted.objects.Quads, report.built.objects.Quads];
  const near = (a, b, share) => Math.abs(a - b) <= share * Math.abs(b);
  check('EN-13', 'cutting, skin and convex hulls give the same shapes as desktop Blender, and even quads nearly the same', [
    ...only(['Cut', 'Skin', 'Hull'])(inTab),
    !(laid.vertices === laid.faces && near(laid.faces, asked.faces, 0.05) && near(laid.area, asked.area, 0.01)
      && laid.box.every((side, at) => Math.abs(side - asked.box[at]) < 0.05))
      && `Quads: ${JSON.stringify(laid)} is not close to ${JSON.stringify(asked)}`,
  ].filter(Boolean));
  check('EN-06', 'the tab reads a desktop file, and its own, as they were saved', [
    ...differences(wanted, report.opened),
    ...differences(report.built, report.reopened),
  ]);
} finally {
  await browser.close();
  server.close();
}
if (results.some(Boolean)) process.exitCode = 1;
