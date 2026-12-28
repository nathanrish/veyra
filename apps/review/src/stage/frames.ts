/** What a sender says about time in a file. Frame numbers are the artist's own, so a shot can begin at 1001. */
export interface Manifest { fps: number; clock?: number; first: number; last: number; zero: number; camera?: string; aspect?: number; together?: boolean; sentWith?: string }

export const within = ({ first, last }: Pick<Manifest, 'first' | 'last'>, frame: number): number => Math.min(last, Math.max(first, Math.round(frame)));

/** Seconds into a 3D file, which can count its frames at another speed than they play at. */
export const secondsOf = ({ fps, clock = fps, zero }: Manifest, frame: number): number => (frame - zero) / clock;

/** Seconds into a video, in the middle of the frame, because the exact edge can fall on either side. */
export const secondsIn = ({ fps, first }: Manifest, frame: number): number => (frame - first + 0.5) / fps;

/** The frame that a video shows, from the time that the browser gives for the picture on screen. */
export const frameIn = (manifest: Manifest, mediaTime: number): number => within(manifest, manifest.first + Math.round(mediaTime * manifest.fps));

/** How many frames a video of that length has. */
export const lengthOf = (seconds: number, fps: number): number => Math.max(1, Math.round(seconds * fps));

/** Where playing has got to after some time, starting over at the end. */
export function playedTo({ fps, first, last }: Manifest, from: number, seconds: number): number {
  const length = last - first + 1;
  return first + (((from - first + Math.floor(seconds * fps + 1e-6)) % length) + length) % length;
}
