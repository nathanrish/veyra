import type { Parts } from '@veyra/core';

export { cornersOf, inMode, meshOf, middleIn, moveParts, partsIn, type Mode, type Movement3, type Operation } from '@veyra/core';

/** Which kind of part is being chosen, and the chosen ones. */
export interface Shaping extends Parts { several: boolean }
export type Vec3 = [number, number, number];
