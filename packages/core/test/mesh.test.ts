import { describe, expect, it } from 'vitest';
import {
  bevel, deleteFaces, edgesOf, extrude, faultOf, fillHoles, inset, inSize, meshFor, moveCorners, normalOf, paintFaces, rimOf, ShapeError, volumeOf, type Mesh,
} from '../src/index.ts';

const box = () => meshFor('box');
const TOP = 4, FRONT = 0;
const sound = (mesh: Mesh) => { expect(faultOf(mesh)).toBeNull(); expect(rimOf(mesh)).toEqual([]); expect(volumeOf(mesh)).toBeGreaterThan(0); };
const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('shapes', () => {
  it('P6-11 a coloured face keeps its colour through every operation, and what grows from it has it too', () => {
    const RED = '#ff0000', red = (m: Mesh) => (m.paint ?? []).flatMap((c, f) => (c === RED ? [f] : []));
    const top = paintFaces(box(), [TOP], RED);
    expect(red(top)).toEqual([TOP]);
    expect(red(extrude(top, [TOP], 0.5).mesh)).toEqual([TOP, 6, 7, 8, 9]);
    expect(red(inset(top, [TOP], 0.2).mesh)).toEqual([TOP, 6, 7, 8, 9]);
    expect(red(extrude(top, [FRONT], 0.5).mesh)).toEqual([TOP]);
    expect(red(deleteFaces(top, [FRONT]).mesh)).toEqual([TOP - 1]);
    expect(red(fillHoles(deleteFaces(top, [FRONT]).mesh, new Set()).mesh)).toEqual([TOP - 1]);
    for (const round of [false, true]) {
      const { mesh } = bevel(top, edgesOf(top), 0.1, round);
      sound(mesh);
      expect(mesh.paint).toHaveLength(mesh.faces.length);
      expect(normalOf(mesh, red(mesh)[0]!)).toEqual([0, 1, 0]);
    }
    expect(red(inSize(top, [2, 1, 1], (m) => extrude(m, [TOP], 1)).mesh)).toHaveLength(5);
    expect(paintFaces(top, [TOP], null)).toEqual(box());
    expect(faultOf({ ...top, paint: [RED] })).toMatch(/colours/);
  });
  it('P6-07 every plain shape is closed and the right way out', () => {
    for (const type of ['box', 'sphere', 'cylinder'] as const) sound(meshFor(type));
    expect(volumeOf(box())).toBeCloseTo(1);
    expect(volumeOf(meshFor('cylinder'))).toBeCloseTo(Math.PI / 4, 1);
    expect(volumeOf(meshFor('sphere'))).toBeCloseTo(Math.PI / 6, 1);
    expect(faultOf(meshFor('plane'))).toBeNull();
    expect(normalOf(meshFor('plane'), 0)).toEqual([0, 0, 1]);
  });

  it('P6-03 extruding pulls a face out with new sides, and pushes it in', () => {
    const out = extrude(box(), [TOP], 0.5);
    sound(out.mesh);
    expect(out.mesh.faces).toHaveLength(10);
    expect(volumeOf(out.mesh)).toBeCloseTo(1.5);
    expect(normalOf(out.mesh, out.faces[0]!)).toEqual([0, 1, 0]);
    expect(volumeOf(extrude(inset(box(), [TOP], 0.1).mesh, [TOP], -0.5).mesh)).toBeCloseTo(1 - 0.8 * 0.8 * 0.5);
  });

  it('P6-03 faces that touch stay together, and faces that do not part', () => {
    const together = extrude(box(), [TOP, FRONT], 0.5).mesh;
    sound(together);
    expect(volumeOf(together)).toBeCloseTo(1.5 * 1.5);
    const apart = extrude(box(), [TOP, 5], 0.5).mesh;
    sound(apart);
    expect(volumeOf(apart)).toBeCloseTo(2);
  });

  it('P6-04 an inset has the same margin all round, and never more than fits', () => {
    const { mesh, faces } = inSize(box(), [4, 1, 1], (m) => inset(m, [TOP], 0.2));
    sound(mesh);
    const inner = mesh.faces[faces[0]!]!.map((c) => mesh.corners[c]!);
    expect(Math.max(...inner.map((c) => c[0] * 4))).toBeCloseTo(1.8, 3);
    expect(Math.max(...inner.map((c) => c[2]))).toBeCloseTo(0.3, 3);
    sound(inset(box(), [TOP], 9).mesh);
  });

  it('P6-05 a bevel cuts the chosen edges at the chosen width', () => {
    const one = bevel(box(), ['6-7'], 0.2).mesh; // The top front edge.
    sound(one);
    expect(one.faces).toHaveLength(7);
    expect(volumeOf(one)).toBeCloseTo(1 - 0.02);
    const all = bevel(box(), edgesOf(box()), 0.2).mesh;
    sound(all);
    expect(all.faces).toHaveLength(6 + 12 + 8);
    const three = bevel(box(), ['6-7', '2-6', '5-6'], 0.1).mesh; // Three that meet in one corner.
    sound(three);
    expect(three.faces).toHaveLength(6 + 3 + 1);
  });

  it('P6-05 a rounded box comes close to a true one, and nothing gets wider than fits', () => {
    const r = 0.3, round = bevel(box(), edgesOf(box()), r, true).mesh;
    sound(round);
    expect(round.faces.length).toBeGreaterThan(80);
    for (const mesh of [bevel(box(), edgesOf(box()), 5).mesh, bevel(box(), ['6-7'], 5, true).mesh]) {
      sound(mesh);
      for (const c of mesh.corners) for (const v of c) expect(Math.abs(v)).toBeLessThanOrEqual(0.5);
    }
    for (const type of ['cylinder', 'sphere'] as const) sound(bevel(meshFor(type), edgesOf(meshFor(type)), 0.02).mesh);
    expect(() => bevel(meshFor('plane'), ['0-1'], 0.1)).toThrow('beside a hole');
  });

  it('P6-06 faces can be deleted, and the hole filled again', () => {
    const open = deleteFaces(box(), [TOP, FRONT]).mesh;
    expect(rimOf(open)).toHaveLength(6);
    const filled = fillHoles(open, new Set()).mesh;
    expect(rimOf(filled)).toEqual([]);
    const two = deleteFaces(box(), [TOP, 5]).mesh;
    const some = fillHoles(two, new Set([two.corners.findIndex((c) => c[1] > 0)])).mesh;
    expect(rimOf(some)).toHaveLength(4); // The other hole is still there.
    sound(fillHoles(two, new Set()).mesh);
    expect(() => fillHoles(box(), new Set())).toThrow('no hole');
    expect(() => deleteFaces(box(), [0, 1, 2, 3, 4, 5])).toThrow('at least one face');
  });

  it('P6-07 random series of operations never open a shape or turn it inside out', () => {
    let done = 0, refused = 0;
    for (let seed = 1; seed <= 250; seed++) {
      const next = random(seed * 7919);
      const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]!;
      const some = <T>(list: T[]) => list.filter(() => next() < 0.3).slice(0, 12).concat(pick(list));
      let mesh = meshFor(pick(['box', 'box', 'box', 'cylinder', 'sphere'] as const));
      for (let step = 0; step < 7; step++) {
        const all = mesh.faces.map((_, f) => f);
        const before = JSON.stringify(mesh);
        const roll = next();
        const amount = 0.02 + next() * 0.4;
        try {
          const old = mesh;
          if (roll < 0.3) mesh = extrude(mesh, some(all), next() < 0.8 ? amount : -amount / 8).mesh;
          else if (roll < 0.5) mesh = inset(mesh, some(all), amount).mesh;
          else if (roll < 0.8) mesh = bevel(mesh, some(edgesOf(mesh)), amount / 2, next() < 0.4).mesh;
          else if (roll < 0.9) mesh = fillHoles(deleteFaces(mesh, [pick(all)]).mesh, new Set()).mesh;
          else mesh = moveCorners(mesh, new Set(mesh.faces[pick(all)]), (c) => [c[0] + amount / 20, c[1], c[2]]);
          expect(JSON.stringify(old)).toBe(before); // The shape before is what undo goes back to.
          done++;
        } catch (e) {
          if (!(e instanceof ShapeError)) throw e;
          refused++;
          expect(e.message).toBe('There is no room for that here.'); // Never because an operation broke something.
        }
        sound(mesh);
      }
    }
    expect(refused / (done + refused)).toBeLessThan(0.15);
  }, 60_000);
});
