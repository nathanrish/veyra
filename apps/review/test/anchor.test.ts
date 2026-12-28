import { readFileSync } from 'node:fs';
import {
  AnimationMixer, Group, Mesh, MeshBasicMaterial, Object3D, Raycaster, SphereGeometry, Vector3, type BufferGeometry, type SkinnedMesh,
} from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { SimplifyModifier } from 'three/addons/modifiers/SimplifyModifier.js';
import { beforeAll, describe as group, expect, it, vi } from 'vitest';
import { readModel } from '@veyra/player/models';
import { carry, describe, hitAt, whereIs, type Hit, type ModelAnchor } from '../src/stage/anchor.ts';

const VIEW = { position: [0, 0, 5], target: [0, 0, 0], camera: false, fov: 35, aspect: 1.5 } as ModelAnchor['view'];
const anchorOf = (hit: Hit): ModelAnchor => ({ ...describe(hit), frame: 1, view: VIEW });

/** An object as a file from Blender has it. */
function thing(geometry: BufferGeometry, id = 'head-1', name = 'Head') {
  const root = new Group(), mesh = new Mesh(geometry, new MeshBasicMaterial());
  mesh.name = name;
  Object.assign(mesh.userData, { place: 0, veyra_id: id });
  root.add(mesh);
  root.updateMatrixWorld(true);
  return { root, mesh };
}
/** The same head every time: a ball with a face pushed out of it, so that no two places are alike. */
function head(wide = 40, high = 28) {
  const geometry = new SphereGeometry(1, wide, high), at = geometry.attributes.position!;
  const v = new Vector3();
  for (let i = 0; i < at.count; i++) {
    v.fromBufferAttribute(at, i);
    v.multiplyScalar(1 + 0.25 * Math.max(0, v.z) * Math.exp(-6 * (v.x * v.x + (v.y - 0.1) ** 2)) + 0.05 * Math.sin(5 * v.y));
    at.setXYZ(i, Number(v.x.toFixed(5)), Number(v.y.toFixed(5)), Number(v.z.toFixed(5)));
  }
  geometry.computeVertexNormals();
  return geometry;
}
/** The same hundred places every time, met by rays from all around. */
function places(root: Object3D, mesh: Mesh): { anchor: ModelAnchor; spot: Vector3 }[] {
  const found = [];
  for (let i = 0; i < 100; i++) {
    const y = 1 - (i * 2 + 1) / 100, turn = i * 2.399963, r = Math.sqrt(1 - y * y);
    const from = new Vector3(Math.cos(turn) * r, y, Math.sin(turn) * r).multiplyScalar(10).add(new Vector3().setFromMatrixPosition(mesh.matrixWorld));
    const [met] = new Raycaster(from, new Vector3().setFromMatrixPosition(mesh.matrixWorld).sub(from).normalize()).intersectObject(root);
    if (met) { const hit = hitAt(met.object as Mesh, met.faceIndex!, met.point)!; found.push({ anchor: anchorOf(hit), spot: met.point.clone() }); }
  }
  expect(found.length).toBe(100);
  return found;
}

group('a comment in the next version', () => {
  const before = thing(head());
  const comments = places(before.root, before.mesh);

  it('P17-19 P17-22 is on the spot that was pressed, and stays there when the object is moved, renamed or held by something else', () => {
    for (const { anchor, spot } of comments) expect(whereIs(carry(anchor, before.root)!.hit).spot.distanceTo(spot)).toBeLessThan(1e-4);
    const after = thing(head(), 'head-1', 'Kopf');
    const holder = new Object3D();
    holder.userData.place = 1; holder.name = 'Body';
    after.root.add(holder); holder.add(after.mesh);
    after.mesh.position.set(3, 1, 0); after.mesh.rotation.y = 1; after.mesh.scale.setScalar(2);
    after.root.updateMatrixWorld(true);
    for (const { anchor, spot } of comments) {
      const carried = carry(anchor, after.root)!;
      expect(carried.how).toBe('same');
      expect(whereIs(carried.hit).spot.distanceTo(after.mesh.localToWorld(spot.clone()))).toBeLessThan(1e-4);
    }
  });

  it('P17-22 moves along when the same mesh is given another form, also when its corners are split and listed differently', () => {
    // The nose is pulled out by more than half the head, and every face gets corners of its own.
    const grown = head(), at = grown.attributes.position!;
    const pull = (v: Vector3) => { v.z += v.z > 0.6 ? 0.8 : 0; return v; };
    for (let i = 0; i < at.count; i++) { const v = pull(new Vector3().fromBufferAttribute(at, i)); at.setXYZ(i, v.x, v.y, v.z); }
    for (const geometry of [grown, grown.toNonIndexed(), mergeVertices(grown.clone().deleteAttribute('uv').deleteAttribute('normal'))]) {
      const after = thing(geometry);
      for (const { anchor } of comments) expect(carry(anchor, after.root)).toMatchObject({ how: 'same', hit: { triangle: anchor.triangle, inside: anchor.inside } });
    }
  });

  it('P17-22 P17-23 finds its place on a rebuilt mesh', async () => {
    const rebuilt = {
      finer: head(97, 71), coarser: head(23, 17),
      cut: new TessellateModifier(0.08, 3).modify(head()),
      reduced: await new SimplifyModifier().modify(mergeVertices(head().deleteAttribute('uv').deleteAttribute('normal')), 500),
    };
    for (const [how, geometry] of Object.entries(rebuilt)) {
      const after = thing(geometry);
      const landed = comments.map(({ anchor, spot }) => { const c = carry(anchor, after.root); return c && { how: c.how, off: whereIs(c.hit).spot.distanceTo(spot) / anchor.size }; });
      const placed = landed.filter((l) => l !== null);
      expect(placed.every((l) => l.how === 'near'), how).toBe(true);
      expect(landed.filter((l) => !l || l.off < 0.03).length, `${how}: right, or says that it is not sure`).toBeGreaterThanOrEqual(90);
      expect(placed.length, `${how}: still placed`).toBeGreaterThanOrEqual(90);
    }
  });

  it('P17-22 says that it cannot tell, rather than being somewhere wrong', () => {
    const { anchor } = comments.find((c) => c.anchor.rest[2] > 1.1)!; // On the nose.
    expect(carry(anchor, thing(head(), 'another').root)).toBe(null);
    expect(carry(anchor, new Group())).toBe(null);
    const ball = thing(new SphereGeometry(1, 30, 20)); // The nose is gone.
    expect(carry(anchor, ball.root)).toBe(null);
    // A wall is thin, and its back is near but not what was meant.
    const inside = head(41, 29);
    inside.scale(0.99, 0.99, 0.99);
    inside.setIndex([...inside.index!.array].reverse());
    const turned = carry(anchor, thing(inside).root);
    expect(turned).toBe(null);
  });

  it('P17-22 tells two copies of one thing apart by what holds them', () => {
    const file = (names: string[]) => {
      const root = new Group();
      for (const [i, name] of names.entries()) {
        const holder = new Group(), { mesh } = thing(head());
        Object.assign(holder.userData, { place: i * 2, veyra_id: name });
        mesh.userData.place = i * 2 + 1;
        holder.position.x = i * 4;
        holder.add(mesh); root.add(holder);
      }
      root.updateMatrixWorld(true);
      return root;
    };
    const old = file(['left', 'right']);
    const anchor = anchorOf({ mesh: old.children[1]!.children[0] as Mesh, triangle: 40, inside: [0.3, 0.3, 0.4] });
    const now = file(['middle', 'left', 'right']);
    expect(carry(anchor, now)!.hit.mesh).toBe(now.children[2]!.children[0]);
    expect(carry(anchor, file(['middle', 'left']))).toBe(null);
  });
});

group('a real character', () => {
  let knight: Awaited<ReturnType<typeof readModel>>;
  beforeAll(async () => {
    vi.stubGlobal('self', globalThis);
    // Pictures need a browser. Where the triangles are does not.
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
    const file = readFileSync('apps/editor/public/characters/knight.glb');
    knight = await readModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer, 'knight');
  });

  it('P17-19 keeps the pin on the spot while it walks', () => {
    const meshes: SkinnedMesh[] = [];
    knight.root.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh); });
    const mixer = new AnimationMixer(knight.root), walk = mixer.clipAction(knight.clips.find((c) => /walk/i.test(c.name))!);
    walk.play();
    const pose = (at: number) => { mixer.setTime(at); knight.root.updateMatrixWorld(true); };
    pose(0.2);
    const mesh = meshes.sort((a, b) => b.geometry.attributes.position!.count - a.geometry.attributes.position!.count)[0]!;
    const hit: Hit = { mesh, triangle: 100, inside: [0.2, 0.5, 0.3] };
    const then = whereIs(hit).spot;
    const anchor = anchorOf(hit);
    pose(0.7);
    const now = whereIs(carry(anchor, knight.root)!.hit).spot;
    // It is on the surface of that triangle in the new pose, which a ray through it proves.
    const back = hitAt(mesh, 100, now)!;
    expect(back.inside.map((n, i) => Math.abs(n - hit.inside[i]!)).every((d) => d < 1e-3)).toBe(true);
    pose(0.2);
    expect(whereIs(hit).spot.distanceTo(then)).toBeLessThan(1e-6);
  });
});
