import type { KindName } from '@veyra/core';
import { matrixOf, needsDecoder, readGlb, STRAIGHT, times, type Glb, type Matrix } from './glb.ts';
import { netOf, outlineOf, piecesOf, type Outline, type Vec3 } from './outline.ts';
import { asKind, recognise, withPart, type Guess } from './rules.ts';
import { split } from './split.ts';

/** Looks at models away from the page, which goes on answering meanwhile. Nothing leaves the browser. */

export interface Asks {
  look(model: Model): { guesses: Guess[]; hash: string };
  choose(model: Model, is: KindName): Guess | string;
  press(model: Model, guess: Guess, at: Vec3): Guess | string;
  split(model: Model, guess: Guess): { bytes: ArrayBuffer; guess: Guess } | string;
}
export interface Model { file: string; bytes: ArrayBuffer }

async function read({ bytes }: Model): Promise<Glb> {
  const glb = readGlb(bytes);
  if (needsDecoder(glb)) {
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    await MeshoptDecoder.ready;
    glb.decode = (target, count, size, source, mode, filter) => MeshoptDecoder.decodeGltfBuffer(target, count, size, source, mode, filter);
  }
  return glb;
}

const ANSWERS: { [K in keyof Asks]: (...ask: Parameters<Asks[K]>) => Promise<ReturnType<Asks[K]>> } = {
  async look(model) {
    const digest = await crypto.subtle.digest('SHA-256', model.bytes);
    return { guesses: recognise(outlineOf(await read(model), model.file)), hash: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') };
  },
  async choose(model, is) { return asKind(outlineOf(await read(model), model.file), is); },
  async press(model, guess, at) {
    const glb = await read(model), outline = outlineOf(glb, model.file), found = nearest(glb, outline, at);
    return found ? withPart(outline, guess, found.place, found.first) : 'Nothing of the model is there.';
  },
  async split(model, guess) {
    const loose = guess.parts.filter((p) => p.pieces);
    const done = split(await read(model), loose.map((p) => ({ place: p.place, pieces: p.pieces! })));
    if (typeof done === 'string') return done;
    return { bytes: done.bytes, guess: { ...guess, parts: guess.parts.map((p) => { const { pieces, ...rest } = p; return pieces ? { ...rest, place: done.places[loose.indexOf(p)]! } : p; }) } };
  },
};

/** The loose piece that is nearest to a point in the model. */
function nearest(glb: Glb, outline: Outline, at: Vec3): { place: number; first: number | null } | null {
  let best: { place: number; first: number | null } | null = null, least = Infinity;
  for (const { place, min, max } of outline.things) {
    const away = Math.hypot(...at.map((v, a) => Math.max(min[a]! - v, 0, v - max[a]!)));
    if (away >= least) continue;
    const net = netOf(glb, glb.json.nodes![place]!.mesh!);
    if (!net) { least = away; best = { place, first: null }; continue; }
    const matrix = matrixIn(glb, place), points = net.points;
    for (let i = 0; i < points.length; i += 3) {
      const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
      for (let a = 0; a < 3; a++) points[i + a] = matrix[a]! * x + matrix[4 + a]! * y + matrix[8 + a]! * z + matrix[12 + a]! - at[a]!;
    }
    let hit = -1;
    for (let t = 0; t < net.index.length; t += 3) {
      const d = fromTriangle(points, net.index[t]! * 3, net.index[t + 1]! * 3, net.index[t + 2]! * 3);
      if (d < least) { least = d; hit = t / 3; }
    }
    if (hit < 0) continue;
    const { of } = piecesOf(netOf(glb, glb.json.nodes![place]!.mesh!)!);
    best = { place, first: of.indexOf(of[hit]!) };
  }
  return best;
}

function matrixIn({ json }: Glb, place: number): Matrix {
  const chain: number[] = [];
  for (let at = place; at >= 0; at = json.nodes!.findIndex((n) => n.children?.includes(at))) { if (chain.includes(at)) break; chain.unshift(at); }
  return chain.reduce<Matrix>((m, i) => times(m, matrixOf(json.nodes![i]!)), STRAIGHT);
}

/** How far the origin is from a triangle. */
function fromTriangle(p: Float64Array, a: number, b: number, c: number): number {
  const [ax, ay, az] = [p[a]!, p[a + 1]!, p[a + 2]!];
  const ux = p[b]! - ax, uy = p[b + 1]! - ay, uz = p[b + 2]! - az, vx = p[c]! - ax, vy = p[c + 1]! - ay, vz = p[c + 2]! - az;
  const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, uv = ux * vx + uy * vy + uz * vz;
  const au = -(ax * ux + ay * uy + az * uz), av = -(ax * vx + ay * vy + az * vz), all = uu * vv - uv * uv;
  const at = (s: number, t: number) => Math.hypot(ax + s * ux + t * vx, ay + s * uy + t * vy, az + s * uz + t * vz);
  if (all > 0) {
    const s = (vv * au - uv * av) / all, t = (uu * av - uv * au) / all;
    if (s >= 0 && t >= 0 && s + t <= 1) return at(s, t);
  }
  // On one of its edges, then.
  const clamp = (v: number) => (v > 0 ? Math.min(v, 1) : 0), ww = uu + vv - 2 * uv, k = clamp((au * -1 + av + uu - uv) / (ww || 1));
  return Math.min(at(clamp(au / (uu || 1)), 0), at(0, clamp(av / (vv || 1))), at(1 - k, k));
}

const page = globalThis as unknown as { onmessage: (e: MessageEvent<{ id: number; do: keyof Asks; with: never[] }>) => void; postMessage(answer: unknown, move?: Transferable[]): void };
page.onmessage = async ({ data }) => {
  try {
    const answer = await (ANSWERS[data.do] as (...ask: never[]) => Promise<unknown>)(...data.with);
    page.postMessage({ id: data.id, answer }, data.do === 'split' && typeof answer === 'object' ? [(answer as { bytes: ArrayBuffer }).bytes] : []);
  } catch (e) {
    page.postMessage({ id: data.id, failed: e instanceof Error ? e.message : String(e) });
  }
};
