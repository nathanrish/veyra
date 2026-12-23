import {
  BackSide, Color, Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3,
  type Texture, type WebGLRenderer,
} from 'three';
import type { SceneNode } from '@veyra/core';

type Light = NonNullable<SceneNode['light']>;

/** Where the light panels hang, which way they are turned from there is always towards the middle: place, size, brightness. */
const PANELS: { at: [number, number, number]; size: [number, number]; bright: number }[] = [
  { at: [-5, 5, 4], size: [4, 4], bright: 5 },
  { at: [6, 3, -3], size: [2, 6], bright: 4 },
  { at: [5, 1.5, 6], size: [1.6, 6], bright: 3 },
  { at: [-7, 1, -1], size: [1, 7], bright: 3 },
];

/** Several soft lights as one. */
export function blend(lights: Light[]): { sky: Color; ground: Color; intensity: number } {
  const intensity = lights.reduce((sum, l) => sum + l.intensity, 0);
  const mix = (colour: (l: Light) => string) => lights.reduce(
    (sum, l) => sum.add(new Color(colour(l)).multiplyScalar(l.intensity / (intensity || 1))), new Color(0, 0, 0));
  return { sky: mix((l) => l.color), ground: mix((l) => l.ground ?? l.color), intensity };
}

/**
 * Turns a scene's soft light into a small photo studio around it: a sky, a ground and a few light panels.
 * Its reflection in things is what gives them form, which an even light from everywhere cannot.
 */
export class Surroundings {
  #maker: PMREMGenerator;
  #made: { texture: Texture; dispose(): void } | null = null;
  #key = '';

  constructor(renderer: WebGLRenderer) { this.#maker = new PMREMGenerator(renderer); }

  /** The studio for these lights, made anew only when their colours change, and how bright it is. */
  of(lights: Light[]): { texture: Texture | null; intensity: number } {
    const { sky, ground, intensity } = blend(lights);
    if (!intensity) return { texture: null, intensity: 0 };
    const key = [...sky.toArray(), ...ground.toArray()].map((v) => v.toFixed(4)).join();
    if (key !== this.#key) {
      this.#made?.dispose();
      this.#made = this.#make(sky, ground);
      this.#key = key;
    }
    return { texture: this.#made!.texture, intensity: intensity / Math.PI }; // Light of strength 1 from every side adds up to pi.
  }

  #make(sky: Color, ground: Color) {
    const studio = new Scene();
    studio.add(new Mesh(new SphereGeometry(20, 32, 16), new ShaderMaterial({
      side: BackSide, depthWrite: false, uniforms: { sky: { value: sky }, ground: { value: ground.clone().multiplyScalar(0.7) } },
      vertexShader: 'varying float up; void main() { up = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform vec3 sky, ground; varying float up; void main() { gl_FragColor = vec4(mix(ground, sky * 1.15, smoothstep(-.12, .35, up)), 1.); }',
    })));
    for (const { at, size, bright } of PANELS) {
      const panel = new Mesh(new PlaneGeometry(...size), new MeshBasicMaterial({ color: sky.clone().multiplyScalar(bright) }));
      panel.position.set(...at);
      panel.lookAt(new Vector3());
      studio.add(panel);
    }
    const made = this.#maker.fromScene(studio, 0, 0.1, 100, { size: 128 });
    for (const o of studio.children as Mesh[]) { o.geometry.dispose(); (o.material as MeshBasicMaterial).dispose(); }
    return made;
  }

  dispose(): void { this.#made?.dispose(); this.#maker.dispose(); }
}
