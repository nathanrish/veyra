import type { Anchor } from './anchor.ts';
import type { Manifest } from './frames.ts';

/** Where a pin is in the stage, in pixels from its corner. */
export interface Point { x: number; y: number }
/** A comment's place in the version on show. unsure: somebody should look whether it belongs there. */
export interface Pin { place: unknown; frame: number; unsure: boolean; near: boolean }

/** Shows one version of one thing, in 3D or as a picture, one frame at a time. */
export interface Stage {
  readonly element: HTMLElement;
  readonly manifest: Manifest;
  readonly frame: number;
  readonly playing: boolean;
  show(frame: number): void;
  play(): void;
  pause(): void;
  /** What is under this point, as a comment would remember it. */
  pick(point: Point): Anchor | null;
  /** Finds a comment's place here. exact: it was made on, or pinned to, this very version. */
  find(anchor: Anchor, exact: boolean): Pin;
  point(pin: Pin): (Point & { hidden: boolean }) | null;
  /** Brings back what somebody saw when they wrote a comment. */
  recall(anchor: Anchor): void;
  /** A small picture of what is on show, marked if a point is given. */
  picture(mark?: Point): string | null;
  dispose(): void;
}

export interface Listeners {
  /** The frame changed, or playing began or ended. */
  moved(): void;
  /** Something was drawn, so pins may have to move. */
  drawn(): void;
}

/** 320 pixels wide is enough to recognise a view, and weighs about 10 KB. */
export function shrink(source: CanvasImageSource, width: number, height: number, mark?: Point): string | null {
  const scale = Math.min(320 / width, 240 / height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext('2d')!;
  pen.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (mark) {
    pen.beginPath(); pen.arc(mark.x * scale, mark.y * scale, 9, 0, Math.PI * 2);
    pen.lineWidth = 5; pen.strokeStyle = '#000a'; pen.stroke();
    pen.lineWidth = 2.5; pen.strokeStyle = '#ffd166'; pen.stroke();
  }
  try { return canvas.toDataURL('image/jpeg', 0.72); } catch { return null; } // A picture from another address that does not allow it.
}
