import { aroundUp, headingOf, turnedBy, twice, type Turn } from '@veyra/core/take';
import type { Move, Way } from '@veyra/phone/words';

/** Where the phone is and how it is held, as well as its browser can tell. */

const RAD = Math.PI / 180;
/** Metres a second with the thumb stick pushed all the way. */
const PACE = 1.4;
const around = (axis: 0 | 1 | 2, angle: number): Turn => { const q: Turn = [0, 0, 0, Math.cos(angle / 2)]; q[axis] = Math.sin(angle / 2); return q; };

/** What a camera on the back of the phone sees, from the three angles that a browser gives, in degrees. */
export const turnOf = (alpha: number, beta: number, gamma: number, screen: number): Turn =>
  [around(2, alpha * RAD), around(0, beta * RAD), around(1, gamma * RAD), around(2, -screen * RAD)].reduce(twice, around(0, -Math.PI / 2));

export interface Moving { readonly way: Way; /** Thumb sticks, from -1 to 1: to the right, ahead and up. */ push(right: number, ahead: number, up: number): void; /** A finger on the picture, in pixels. */ drag(x: number, y: number): void; stop(): void }

export async function canWalk(): Promise<boolean> {
  try { return await navigator.xr?.isSessionSupported('immersive-ar') ?? false; } catch { return false; }
}

/** Follows the phone through the room. What its camera sees is used by the phone alone, and covered by the scene's picture. */
export async function walk(over: HTMLElement, send: (move: Move) => void, ended: () => void): Promise<Moving> {
  // First of all, because a browser only allows this in answer to a press.
  const session = await navigator.xr!.requestSession('immersive-ar', { requiredFeatures: ['local', 'dom-overlay'], domOverlay: { root: over } });
  const stopped = new Promise<void>((done) => session.addEventListener('end', () => done()));
  try {
    const gl = document.createElement('canvas').getContext('webgl', { xrCompatible: true })!;
    await session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
    const room = await session.requestReferenceSpace('local');
    const each = (time: number, frame: XRFrame) => {
      session.requestAnimationFrame(each);
      const pose = frame.getViewerPose(room);
      if (!pose || pose.emulatedPosition) return; // It has lost its way for a moment.
      const { position: p, orientation: o } = pose.transform;
      send({ t: time / 1000, position: [p.x, p.y, p.z], turn: [o.x, o.y, o.z, o.w] });
    };
    session.requestAnimationFrame(each);
  } catch (e) { void session.end(); throw e; }
  void stopped.then(ended);
  return { way: 'walks', push() {}, drag() {}, stop: () => void session.end().catch(() => {}) };
}

/** How long to wait for a phone to say how it is held. */
const PATIENCE = 1200;

/** Turns the camera as the phone is turned, or as a finger drags it, and moves it with thumb sticks. */
export async function turn(send: (move: Move) => void): Promise<Moving> {
  const asks = globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  const allowed = !asks?.requestPermission || await asks.requestPermission().catch(() => 'denied') === 'granted';
  let held: Turn | null = null;
  const page = new AbortController();
  if (allowed) {
    await new Promise<void>((done) => {
      setTimeout(done, PATIENCE);
      window.addEventListener('deviceorientation', ({ alpha, beta, gamma }) => {
        if (alpha === null || beta === null || gamma === null) return;
        held = turnOf(alpha, beta, gamma, globalThis.screen.orientation?.angle ?? 0);
        done();
      }, { signal: page.signal });
    });
  }
  const way: Way = held ? 'turns' : 'drags';
  let push: [number, number, number] = [0, 0, 0], last: number | null = null, frame = 0, sideways = 0, upwards = 0;
  const position: Move['position'] = [0, 0, 0];
  const each = (time: number) => {
    frame = requestAnimationFrame(each);
    const seconds = Math.min((time - (last ?? time)) / 1000, 0.1);
    last = time;
    const turn = way === 'turns' ? held! : twice(aroundUp(sideways), around(0, upwards));
    const [x, , z] = turnedBy(aroundUp(headingOf(turn)), [push[0], 0, -push[1]]);
    position[0] += x * PACE * seconds; position[1] += push[2] * PACE * 0.6 * seconds; position[2] += z * PACE * seconds;
    send({ t: time / 1000, position: [...position], turn });
  };
  frame = requestAnimationFrame(each);
  return {
    way,
    push: (right, ahead, up) => { push = [right, ahead, up]; },
    drag: (x, y) => { sideways += x * 0.004; upwards = Math.min(Math.max(upwards + y * 0.004, -1.5), 1.5); },
    stop: () => { page.abort(); cancelAnimationFrame(frame); },
  };
}
