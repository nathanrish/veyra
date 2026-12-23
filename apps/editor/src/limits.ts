import { Mesh, type BufferGeometry, type Material, type Texture } from 'three';
import type { Model } from '@veyra/player/models';

/** What a visitor's phone can take. Checked on import only, so projects that hold more still open. */
export const LIMITS = { fileMB: 10, projectMB: 40, triangles: 500_000, texture: 4096 };
const MB = 1024 * 1024;
const mb = (bytes: number) => (bytes / MB).toFixed(1);

export function checkSize(name: string, size: number, already: number): void {
  if (size > LIMITS.fileMB * MB) throw new Error(`${name} is ${mb(size)} MB. The most is ${LIMITS.fileMB} MB for one model.`);
  if (already + size > LIMITS.projectMB * MB) {
    throw new Error(`${name} would bring this project's models to ${mb(already + size)} MB. The most is ${LIMITS.projectMB} MB.`);
  }
}

export function checkDetail(name: string, model: Model): void {
  let triangles = 0;
  let texture = 0;
  model.root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const geometry = o.geometry as BufferGeometry;
    triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    for (const material of [o.material].flat() as Material[]) {
      for (const value of Object.values(material)) {
        const image = (value as Texture | null)?.isTexture ? (value as Texture).image as { width?: number; height?: number } | null : null;
        if (image) texture = Math.max(texture, image.width ?? 0, image.height ?? 0);
      }
    }
  });
  if (triangles > LIMITS.triangles) {
    throw new Error(`${name} has ${Math.round(triangles).toLocaleString('en')} triangles. The most is ${LIMITS.triangles.toLocaleString('en')}.`);
  }
  if (texture > LIMITS.texture) throw new Error(`${name} has a texture ${texture} pixels wide or high. The most is ${LIMITS.texture}.`);
}
