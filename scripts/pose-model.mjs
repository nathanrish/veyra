// Fetches the model that finds a body in a picture (Google's MediaPipe Pose Landmarker "full", Apache-2.0, 9 MB), so
// that the studio serves it itself and nobody's browser asks Google for it. It is kept until its checksum changes.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const FROM = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
const SUM = '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1';
const folder = 'apps/editor/public/acting', file = `${folder}/pose.task`;
const right = (bytes) => createHash('sha256').update(bytes).digest('hex') === SUM;

const there = await readFile(file).catch(() => null);
if (!there || !right(there)) {
  let bytes, why;
  for (let i = 0; i < 4 && !bytes; i++) {
    if (i) await new Promise((done) => setTimeout(done, 2000 * 2 ** i));
    try {
      const answer = await fetch(FROM);
      if (!answer.ok) throw new Error(`it answered ${answer.status}`);
      bytes = Buffer.from(await answer.arrayBuffer());
    } catch (e) { why = e; }
  }
  if (!bytes) throw new Error(`The pose model could not be fetched from ${FROM}`, { cause: why });
  if (!right(bytes)) throw new Error('The pose model is not the one that Veyra was tested with.');
  await mkdir(folder, { recursive: true });
  await writeFile(file, bytes);
  await writeFile(`${folder}/LICENSE.txt`, 'pose.task is the MediaPipe Pose Landmarker (full) by Google, under the Apache License 2.0:\nhttps://www.apache.org/licenses/LICENSE-2.0\nhttps://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker\n');
  console.log(`Fetched ${file}`);
}
