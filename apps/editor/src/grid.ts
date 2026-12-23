import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';

const AXIS_X = new Color('#e5484d'), AXIS_Z = new Color('#3e63dd');

/** A floor grid without an end: a line every unit and a stronger one every ten, fading out with distance. */
class Grid extends Mesh<PlaneGeometry, ShaderMaterial> {
  constructor() {
    super(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -8,
      uniforms: { ink: { value: new Color() }, middle: { value: new Vector3() }, reach: { value: 1 }, axisX: { value: AXIS_X }, axisZ: { value: AXIS_Z } },
      vertexShader: 'varying vec3 at; void main() { vec4 p = modelMatrix * vec4(position, 1.); at = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: `
        varying vec3 at; uniform vec3 ink, middle, axisX, axisZ; uniform float reach;
        float line(vec2 p, float every) {
          vec2 q = p / every, w = max(fwidth(q), 1e-5), d = abs(fract(q - .5) - .5) / w;
          // Lines closer together than a few pixels would only shimmer.
          return (1. - min(min(d.x, d.y), 1.)) * (1. - smoothstep(.1, .5, max(w.x, w.y)));
        }
        void main() {
          vec2 near = abs(at.xz) / max(fwidth(at.xz), vec2(1e-5));
          float alpha = max(line(at.xz, 1.) * .16, line(at.xz, 10.) * .34);
          vec3 color = ink;
          if (near.y < 1.2) { color = axisX; alpha = .6; }
          else if (near.x < 1.2) { color = axisZ; alpha = .6; }
          alpha *= 1. - smoothstep(reach * .3, reach, distance(at, middle));
          gl_FragColor = vec4(color, alpha);
          #include <colorspace_fragment>
        }`,
    }));
    this.renderOrder = 1;
  }

  /** Light lines on a dark background and dark ones on a light one, reaching further when seen from further away. */
  show(target: Vector3, from: Vector3, background: Color): void {
    const { ink, middle, reach } = this.material.uniforms;
    const { r, g, b } = background; // Linear, where 0.18 looks half bright.
    ink!.value.set(0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#000000' : '#ffffff');
    middle!.value.copy(target).setY(0);
    const far = Math.max(30, from.distanceTo(target) * 5);
    reach!.value = far;
    // No larger than what shows, because graphics chips place the inside of a huge plane too roughly to keep it on top of a floor.
    this.position.set(target.x, 0.002, target.z);
    this.scale.set(far, 1, far);
  }
}

export const createGrid = () => new Grid();
