/**
 * The triangles of one shape as the graphics card wants them: three corners after another, without an index.
 * Every triangle keeps its place while it stays the same (see shape_changes.hh), so an edit only
 * writes the places that it touched. Unused places hold a triangle without a size.
 */
export class DrawnShape {
  version = 0;
  size = 0;
  triangles = 0;
  /** @type {{ material: number, start: number, count: number }[]} in places */
  ranges = [];
  positions = new Float32Array(0);
  normals = new Float32Array(0);
  /** @type {Float32Array | null} */
  uvs = null;

  /**
   * @returns {{ whole: boolean, written: { start: number, count: number }[] }} `whole` when the arrays are
   * new ones, otherwise the places that changed
   */
  apply(changes) {
    // Room for a quarter more, so that adding faces does not make new arrays every time.
    const grows = changes.whole || changes.size * 9 > this.positions.length;
    if (grows) {
      const room = Math.ceil(changes.size * 1.25);
      const grow = (old, floats) => {
        const bigger = new Float32Array(room * floats);
        if (old && !changes.whole) bigger.set(old);
        return bigger;
      };
      this.positions = grow(this.positions, 9);
      this.normals = grow(this.normals, 9);
      this.uvs = changes.uvs ? grow(this.uvs, 6) : null;
    }
    const written = [];
    const { places } = changes;
    for (let from = 0; from < places.length; ) {
      let to = from + 1;
      while (to < places.length && places[to] === places[to - 1] + 1) to++;
      this.positions.set(changes.positions.subarray(from * 9, to * 9), places[from] * 9);
      this.normals.set(changes.normals.subarray(from * 9, to * 9), places[from] * 9);
      this.uvs?.set(changes.uvs.subarray(from * 6, to * 6), places[from] * 6);
      written.push({ start: places[from], count: to - from });
      from = to;
    }
    this.version = changes.version;
    this.size = changes.size;
    this.triangles = changes.triangles;
    this.ranges = changes.ranges;
    return { whole: grows, written };
  }
}
