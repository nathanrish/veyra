import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { Sample } from '../src/samples.ts';

// These files are what the add-on sent from real Blender (scripts/review-samples.mjs), so they show what it does where there is no Blender.
const folder = new URL('../public/sample/', import.meta.url);
interface Head {
  nodes: { name: string; mesh?: number; camera?: number; extras?: Record<string, unknown> }[];
  animations?: { samplers: { input: number }[] }[]; accessors: { min: number[]; max: number[] }[];
}
const headOf = async (file: string): Promise<Head> => { const bytes = await readFile(new URL(file, folder)); return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()); };
const idsOf = ({ nodes }: Head) => Object.fromEntries(nodes.filter((n) => n.mesh !== undefined).map((n) => [n.name, n.extras?.veyra_id as string]));

describe('what Blender sent', async () => {
  const samples = JSON.parse(await readFile(new URL('samples.json', folder), 'utf8')) as Sample[];
  const shots = samples.filter((s) => s.kind === 'shot' && s.file.endsWith('.glb'));

  it('P17-08 has the frames, the speed and the camera of the shot', async () => {
    expect(shots.map((s) => s.name)).toEqual(['010', '020', '030']);
    for (const { file, manifest: { first, last, fps, clock, camera, aspect } } of shots) {
      const { nodes, animations, accessors } = await headOf(file);
      expect(nodes.filter((n) => n.camera !== undefined && n.name === camera)).toHaveLength(1);
      const times = animations!.flatMap((a) => a.samplers.map((s) => accessors[s.input]!));
      expect(Math.min(...times.map((t) => t.min[0]!)) * clock!).toBeCloseTo(first, 2);
      expect(Math.max(...times.map((t) => t.max[0]!)) * clock!).toBeCloseTo(last, 2);
      expect([first, fps]).toEqual([1001, 24]);
      expect(aspect).toBeCloseTo(16 / 9);
    }
  });

  it('P17-10 keeps the identity of every object from one version to the next', async () => {
    const [one, two, three] = await Promise.all([1, 2, 3].map(async (n) => idsOf(await headOf(`lantern-${n}.glb`))));
    expect(Object.keys(one!)).toEqual(['Bar 1', 'Bar 2', 'Bar 3', 'Bar 4', 'Body', 'Cap', 'Foot', 'Handle']);
    expect(new Set(Object.values(one!)).size).toBe(8);
    expect(two).toEqual(one);
    expect(three).toEqual(one);
    expect(await headOf('010-1.glb').then(idsOf)).toMatchObject(one!);
  });

  it('P17-11 names the models in every shot, at the version that is in it', () => {
    expect(Object.fromEntries(shots.map((s) => [s.name, s.uses!.map((u) => `${u.name} ${u.version}`).sort()]))).toEqual({
      '010': ['Knight 1', 'Lantern 2'], '020': ['Knight 1', 'Lantern 3'], '030': ['Knight 1', 'Lantern 3'],
    });
  });
});
