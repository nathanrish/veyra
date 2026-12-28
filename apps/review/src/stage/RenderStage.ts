import type { Anchor, RenderAnchor } from './anchor.ts';
import { frameIn, secondsIn, within, type Manifest } from './frames.ts';
import { shrink, type Listeners, type Pin, type Point, type Stage } from './stage.ts';

/** A finished picture or video. */
export class RenderStage implements Stage {
  readonly element = document.createElement('div');
  /** The frame on screen, as the browser says, not the one that was asked for. */
  frame: number;
  playing = false;
  /** Whether it starts over at the end. */
  loops = true;
  #wanted: number | null = null;
  #resize: ResizeObserver;
  #gone = false;

  private constructor(readonly shown: HTMLVideoElement | HTMLImageElement, readonly manifest: Manifest, readonly on: Listeners) {
    this.frame = manifest.first;
    this.element.className = 'stage render';
    this.element.append(shown);
    this.#resize = new ResizeObserver(() => on.drawn());
    this.#resize.observe(this.element);
    if (shown instanceof HTMLVideoElement) {
      shown.addEventListener('ended', () => { if (this.playing && this.loops) { this.#wanted = null; shown.currentTime = 0; void shown.play(); } });
      const watch = () => shown.requestVideoFrameCallback((_, { mediaTime }) => {
        if (this.#gone) return;
        this.frame = frameIn(manifest, mediaTime);
        on.moved(); on.drawn();
        watch();
      });
      watch();
      // One jump at a time. When it is done, only the last of those asked for meanwhile is of any interest.
      shown.addEventListener('seeked', () => { if (this.#wanted !== null) { const next = this.#wanted; this.#wanted = null; this.#jump(next); } });
    }
  }

  static async open(url: string, kind: string, manifest: Manifest, on: Listeners): Promise<RenderStage> {
    if (kind === 'mp4') {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous'; video.playsInline = true; video.preload = 'auto'; video.tabIndex = -1;
      await new Promise<void>((done, fail) => {
        video.onloadeddata = () => done();
        video.onerror = () => fail(new Error('This browser cannot play the video. H.264 in an MP4 file plays everywhere.'));
        video.src = url;
      });
      const stage = new RenderStage(video, manifest, on);
      stage.show(manifest.first);
      return stage;
    }
    const image = new Image();
    image.crossOrigin = 'anonymous'; image.alt = 'The render'; image.src = url;
    await image.decode().catch(() => { throw new Error('The picture is damaged'); });
    return new RenderStage(image, manifest, on);
  }

  /** Only a video plays by itself. */
  get isVideo() { return !!this.#video; }
  get ended() { return !!this.#video?.ended; }
  get #video() { return this.shown instanceof HTMLVideoElement ? this.shown : null; }
  #jump(frame: number): void {
    const video = this.#video;
    if (!video) return;
    if (video.seeking) { this.#wanted = frame; return; }
    video.currentTime = Math.min(secondsIn(this.manifest, frame), Math.max(0, video.duration - 0.001));
  }
  show(frame: number): void {
    this.#jump(within(this.manifest, frame));
    if (!this.#video) { this.frame = within(this.manifest, frame); this.on.moved(); }
  }
  play(): void {
    const video = this.#video;
    if (!video || this.playing) return;
    this.playing = true;
    if (this.frame >= this.manifest.last) video.currentTime = 0;
    video.play().catch(() => { this.playing = false; this.on.moved(); });
    this.on.moved();
  }
  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.#video?.pause();
    this.on.moved();
  }

  /** The picture's own rectangle inside the page's. */
  #area() {
    const { clientWidth: w, clientHeight: h } = this.element;
    const [width, height] = this.shown instanceof HTMLVideoElement ? [this.shown.videoWidth, this.shown.videoHeight] : [this.shown.naturalWidth, this.shown.naturalHeight];
    const scale = Math.min(w / width, h / height) || 0;
    return { left: (w - width * scale) / 2, top: (h - height * scale) / 2, width: width * scale, height: height * scale };
  }
  pick({ x, y }: Point): Anchor | null {
    const area = this.#area(), at = { x: (x - area.left) / area.width, y: (y - area.top) / area.height };
    return at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1 ? { on: 'render', frame: this.frame, ...at } : null;
  }
  find(anchor: Anchor, exact: boolean): Pin { return { place: anchor, frame: within(this.manifest, anchor.frame), unsure: !exact, near: false }; }
  point({ place }: Pin) {
    const area = this.#area(), { x, y } = place as RenderAnchor;
    return { x: area.left + x * area.width, y: area.top + y * area.height, hidden: false };
  }
  recall(anchor: Anchor): void { this.pause(); this.show(anchor.frame); }
  picture(mark?: Point): string | null {
    const area = this.#area();
    return area.width ? shrink(this.shown, area.width, area.height, mark && { x: mark.x - area.left, y: mark.y - area.top }) : null;
  }
  dispose(): void {
    this.#gone = true;
    this.#resize.disconnect();
    const video = this.#video;
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
    this.element.remove();
  }
}
