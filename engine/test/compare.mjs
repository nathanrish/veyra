// Finds where two descriptions of the test scene (scene.py) differ.

// 32-bit and 64-bit builds round differently in the last digits.
const near = (a, b) => Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(a), Math.abs(b));

const same = (a, b) =>
  typeof a === 'number' && typeof b === 'number'
    ? near(a, b)
    : Array.isArray(a) && Array.isArray(b)
      ? a.length === b.length && a.every((v, i) => same(v, b[i]))
      : a === b;

/** @returns {string[]} one line for each difference, none when the scenes match */
export function differences(expected, actual) {
  if (!actual?.objects) return [`could not be read: ${actual?.error ?? 'no description'}`];
  const lines = [];
  for (const name of new Set([...Object.keys(expected.objects), ...Object.keys(actual.objects)])) {
    const [want, got] = [expected.objects[name], actual.objects[name]];
    if (!want || !got) {
      lines.push(`${name}: ${want ? 'missing' : 'not expected'}`);
      continue;
    }
    // Counts must be equal, not only close.
    for (const key of new Set([...Object.keys(want), ...Object.keys(got)])) {
      const exact = ['before', 'vertices', 'faces'].includes(key);
      if (exact ? want[key] !== got[key] : !same(want[key], got[key]))
        lines.push(`${name}: ${key} should be ${JSON.stringify(want[key])}, is ${JSON.stringify(got[key])}`);
    }
  }
  if (!same(expected.materials, actual.materials)) lines.push(`materials: ${actual.materials}`);
  if (expected.actions !== actual.actions) lines.push(`actions: ${actual.actions}`);
  return lines;
}
