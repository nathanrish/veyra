import type { Counter, Scene } from '@veyra/core';
import type { Controls } from './physics.ts';
import type { Offer } from './things.ts';

/** What a game shows over the scene, and how it is controlled. The page around it has styles for buttons too, so hovering is spelled out. */

const CSS = `
.veyra-game { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; padding: 16px; box-sizing: border-box; pointer-events: none; font: 400 18px/1.5 system-ui, sans-serif; color: #15172b; user-select: none; -webkit-user-select: none }
.veyra-score { position: absolute; top: 14px; right: 14px; margin: 0; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; max-width: calc(100% - 28px) }
.veyra-score span { padding: 6px 14px; border-radius: 99px; background: rgb(255 255 255 / .94); font-weight: 600; font-variant-numeric: tabular-nums }
.veyra-dialog { box-sizing: border-box; width: min(400px, 100%); max-height: 100%; overflow-y: auto; padding: 26px 28px; border-radius: 20px; background: #fff; text-align: center; pointer-events: auto; overflow-wrap: anywhere }
.veyra-dialog h2 { margin: 0 0 8px; font-size: 28px; line-height: 1.15; text-wrap: balance }
.veyra-dialog p { margin: 0 0 18px; white-space: pre-line }
.veyra-game .veyra-go { position: static; min-height: 48px; padding: 0 30px; border: 0; border-radius: 12px; background: #2447e8; color: #fff; font: 600 18px system-ui, sans-serif; cursor: pointer }
.veyra-game button.veyra-go:hover:not(:disabled) { background: #1b37bd }
.veyra-go:focus-visible { outline: 3px solid #15172b; outline-offset: 3px }
.veyra-stick, .veyra-jump { position: absolute; bottom: max(24px, env(safe-area-inset-bottom)); pointer-events: auto; touch-action: none; border: 2px solid rgb(255 255 255 / .9); border-radius: 50%; background: rgb(21 23 43 / .55) }
.veyra-stick { left: 24px; width: 124px; height: 124px }
.veyra-stick i { position: absolute; inset: 34px; border-radius: 50%; background: #fff }
.veyra-game .veyra-jump { right: 28px; width: 88px; height: 88px; padding: 0; color: #fff; font: 600 17px system-ui, sans-serif; cursor: pointer }
.veyra-jump.veyra-held { background: #15172b }
.veyra-game .veyra-use { position: absolute; left: 50%; bottom: max(28px, env(safe-area-inset-bottom)); translate: -50%; min-height: 48px; max-width: min(320px, 100% - 300px); padding: 0 20px; border: 0; border-radius: 99px; background: rgb(255 255 255 / .94); color: #15172b; font: 600 17px system-ui, sans-serif; cursor: pointer; pointer-events: auto; touch-action: manipulation }
@media (max-width: 640px) { .veyra-game .veyra-use { bottom: 172px; max-width: calc(100% - 32px) } }
.veyra-game button.veyra-use:hover:not(:disabled) { background: #fff }
.veyra-use:focus-visible { outline: 3px solid #2447e8; outline-offset: 3px }
.veyra-use kbd { margin-left: 8px; padding: 1px 8px; border-radius: 6px; background: #15172b; color: #fff; font: 600 14px system-ui, sans-serif }
.veyra-things { position: absolute; left: 50%; bottom: max(28px, env(safe-area-inset-bottom)); translate: -50% }
.veyra-things .veyra-use { position: static; translate: none; max-width: none }
.veyra-things .veyra-use:not(:focus-visible) { position: absolute; width: 1px; min-height: 0; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%) }
.veyra-game [hidden] { display: none }`;

const KEYS: Record<string, keyof typeof NOTHING_HELD> = {
  ArrowUp: 'ahead', KeyW: 'ahead', ArrowDown: 'back', KeyS: 'back',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'jump',
};
const NOTHING_HELD = { ahead: false, back: false, left: false, right: false, jump: false };

/** Whether something on the page needs the keys itself, such as a field that is being typed in. */
export const isUsingKeys = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest('button, input, textarea, select, a, [contenteditable]');

export class GameScreen {
  #scene: Scene;
  #root = document.createElement('div');
  #score = document.createElement('p');
  #time = document.createElement('span');
  #counts = new Map<string, HTMLElement>();
  #dialog = document.createElement('div');
  #stick = document.createElement('div');
  #jump = document.createElement('button');

  #playing = false;
  #held = { ...NOTHING_HELD };
  #lean = { right: 0, ahead: 0 };
  #thumbDown = false;
  #touch = matchMedia('(pointer: coarse)').matches;
  #abort = new AbortController();

  /** Whether a car is being driven, which goes without jumping. */
  #driving = false;
  #offers: Offer[] = [];
  /** The one thing within reach of the player. */
  #offer = document.createElement('button');
  /** Without a player everything is within reach, by keyboard too. */
  #all = document.createElement('div');
  /** Whether the keyboard is the game's to use. The studio lends it out. */
  listening = true;

  /** use() is called when the visitor wants to work a thing, such as a door. */
  constructor(container: HTMLElement, scene: Scene, private use: (id: string) => void) {
    this.#scene = scene;
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    this.#root.className = 'veyra-game';
    const style = document.createElement('style');
    style.textContent = CSS;

    this.#score.className = 'veyra-score';
    this.#time.setAttribute('role', 'timer');
    this.#time.hidden = true;
    this.#fillScore();
    this.#offer.className = 'veyra-use';
    this.#offer.tabIndex = -1; // The E key does the same.
    this.#offer.hidden = true;
    this.#offer.addEventListener('pointerdown', (e) => e.preventDefault()); // The keyboard stays with the game.
    this.#offer.addEventListener('click', () => this.#useNearest());
    this.#all.className = 'veyra-things';

    this.#dialog.className = 'veyra-dialog';
    this.#dialog.hidden = true;
    this.#root.append(style, this.#score, this.#dialog, this.#all);
    this.#addTouchControls();
    this.#root.append(this.#offer);
    container.append(this.#root);
    this.#listen();
  }

  #fillScore(): void {
    this.#counts.clear();
    this.#score.replaceChildren(...this.#scene.counters.filter((c) => c.show).map((counter) => {
      const count = document.createElement('span');
      count.setAttribute('role', 'status');
      this.#counts.set(counter.id, count);
      return count;
    }), this.#time);
  }

  /** Carries on with another version of the scene. */
  replace(scene: Scene): void {
    const { counters } = this.#scene;
    this.#scene = scene;
    if (scene.counters !== counters) this.#fillScore();
    this.#showTouchControls();
  }

  set driving(driving: boolean) {
    if (driving === this.#driving) return;
    this.#driving = driving;
    this.#showTouchControls();
  }

  /** What can be used now: the nearest thing for a player, or everything there is without one. */
  offer(offers: Offer[], nearest: boolean): void {
    const words = (o: Offer) => `${o.verb} ${this.#scene.nodes.find((n) => n.id === o.id)?.name || o.id}`;
    const said = (o: Offer[]) => o.map((x) => `${x.id} ${words(x)}`).join();
    if (said(offers) === this.#said && nearest === this.#nearest) return;
    this.#said = said(offers);
    this.#offers = offers;
    this.#nearest = nearest;
    this.#offer.hidden = !nearest || !offers.length;
    if (nearest) {
      const key = document.createElement('kbd');
      key.textContent = 'E';
      if (offers[0]) this.#offer.replaceChildren(words(offers[0]), ...(this.#touch ? [] : [key]));
      this.#all.replaceChildren();
      return;
    }
    // Kept in place, so the one with the keyboard does not lose it when its words change.
    const buttons = new Map([...this.#all.children].map((b) => [(b as HTMLElement).dataset.id, b as HTMLButtonElement]));
    for (const [id, b] of buttons) if (!offers.some((o) => o.id === id)) b.remove();
    for (const o of offers) {
      let b = buttons.get(o.id);
      if (!b) {
        b = document.createElement('button');
        b.className = 'veyra-use';
        b.dataset.id = o.id;
        b.addEventListener('click', () => { if (this.#playing) this.use(o.id); });
        this.#all.append(b);
      }
      b.textContent = words(o);
    }
  }
  #said = '';
  #nearest = false;

  #useNearest(): void { if (this.#playing && this.#nearest && this.#offers[0]) this.use(this.#offers[0].id); }

  get controls(): Controls {
    const { ahead, back, left, right, jump } = this.#held;
    return {
      right: Number(right) - Number(left) + this.#lean.right,
      ahead: Number(ahead) - Number(back) + this.#lean.ahead,
      jump: jump || this.#thumbDown,
    };
  }

  /** Shows a window with one button, and settles when it is pressed. */
  #ask(title: string, text: string, button: string): Promise<void> {
    this.setPlaying(false);
    const heading = document.createElement('h2');
    heading.textContent = title;
    const words = document.createElement('p');
    words.textContent = text;
    const go = document.createElement('button');
    go.className = 'veyra-go';
    go.textContent = button;
    this.#dialog.replaceChildren(heading, ...(text ? [words] : []), go);
    this.#dialog.setAttribute('role', 'group');
    this.#dialog.setAttribute('aria-label', title);
    this.#dialog.hidden = false;
    return new Promise((done) => {
      go.addEventListener('click', () => { this.#dialog.hidden = true; done(); }, { once: true });
    });
  }

  /** Gives the keyboard to the window's button, if there is one. */
  focus(): void { this.#dialog.querySelector('button')?.focus({ preventScroll: true }); }

  start(): Promise<void> { return this.#ask(this.#scene.name || 'Ready?', this.#howToPlay(), 'Start'); }

  end({ result, message }: { result: 'win' | 'lose'; message: string }): Promise<void> {
    const asked = this.#ask(result === 'win' ? 'You won' : 'You lost', message, 'Play again');
    // Someone still holding Space should not start again by accident.
    setTimeout(() => { if (!this.#dialog.hidden) this.focus(); }, 500);
    return asked;
  }

  close(): void { this.#dialog.hidden = true; }

  setPlaying(playing: boolean): void {
    this.#playing = playing;
    this.release();
    this.#showTouchControls();
  }

  show(value: (counter: string) => number, secondsLeft: number | null): void {
    const say = (element: HTMLElement, text: string) => { if (element.textContent !== text) element.textContent = text; };
    for (const { id, name } of this.#scene.counters as Counter[]) {
      const count = this.#counts.get(id);
      // Adding tenths leaves dust such as 0.30000000000000004.
      if (count) say(count, `${name} ${Number(value(id).toFixed(6))}`.trim());
    }
    this.#time.hidden = secondsLeft === null;
    if (secondsLeft !== null) say(this.#time, `Time ${Math.ceil(secondsLeft - 1e-6)}`);
  }

  dispose(): void {
    this.#abort.abort();
    this.#root.remove();
  }

  #howToPlay(): string {
    const { player } = this.#scene;
    if (!player) return '';
    const works = this.#scene.nodes.some((n) => n.kind);
    if (this.#touch) return `Move with the stick on the left.${player.jump > 0 ? ' Jump with the button on the right.' : ''}${works ? ' Tap things to use them.' : ''}`;
    return `Move with the arrow keys, or W, A, S and D.${player.jump > 0 ? ' Jump with Space.' : ''}${works ? ' Use things with E, or click them.' : ''}`;
  }

  /** Lets go of every key and the stick. */
  release(): void {
    this.#held = { ...NOTHING_HELD };
    this.#lean = { right: 0, ahead: 0 };
    this.#thumbDown = false;
    this.#jump.classList.remove('veyra-held');
    const knob = this.#stick.firstElementChild as HTMLElement | null;
    if (knob) knob.style.transform = '';
  }

  #listen(): void {
    const { signal } = this.#abort;
    window.addEventListener('keydown', (e) => {
      const key = KEYS[e.code];
      if (!this.listening || !this.#playing || !this.#moves || e.ctrlKey || e.metaKey || e.altKey || isUsingKeys(e.target)) return;
      if (e.code === 'KeyE' && !e.repeat) this.#useNearest();
      if (!key) return;
      e.preventDefault(); // They would scroll the page.
      this.#held[key] = true;
    }, { signal });
    window.addEventListener('keyup', (e) => { const key = KEYS[e.code]; if (key) this.#held[key] = false; }, { signal });
    window.addEventListener('blur', () => this.release(), { signal });
    document.addEventListener('visibilitychange', () => this.release(), { signal });
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || this.#touch) return;
      this.#touch = true;
      this.#showTouchControls();
    }, { signal, capture: true });
  }

  /** Whether there is anything to move with the keys or the stick. */
  get #moves(): boolean { return this.#driving || !!this.#scene.player; }

  #showTouchControls(): void {
    this.#stick.hidden = !(this.#touch && this.#playing && this.#moves);
    this.#jump.hidden = this.#stick.hidden || this.#driving || !this.#scene.player?.jump;
  }

  #addTouchControls(): void {
    const { signal } = this.#abort;
    this.#stick.className = 'veyra-stick';
    this.#stick.setAttribute('aria-hidden', 'true'); // The keyboard does the same.
    const knob = document.createElement('i');
    this.#stick.append(knob);
    let finger: number | null = null;
    const lean = (e: PointerEvent) => {
      const box = this.#stick.getBoundingClientRect();
      const reach = box.width / 2;
      let x = (e.clientX - box.left - reach) / reach, y = (e.clientY - box.top - reach) / reach;
      const length = Math.hypot(x, y);
      if (length > 1) { x /= length; y /= length; }
      knob.style.transform = `translate(${x * reach * 0.6}px, ${y * reach * 0.6}px)`;
      this.#lean = length < 0.15 ? { right: 0, ahead: 0 } : { right: x, ahead: -y };
    };
    this.#stick.addEventListener('pointerdown', (e) => {
      if (finger !== null) return;
      finger = e.pointerId;
      this.#stick.setPointerCapture(finger);
      lean(e);
    }, { signal });
    this.#stick.addEventListener('pointermove', (e) => { if (e.pointerId === finger) lean(e); }, { signal });
    this.#stick.addEventListener('lostpointercapture', () => {
      finger = null;
      knob.style.transform = '';
      this.#lean = { right: 0, ahead: 0 };
    }, { signal });

    this.#jump.className = 'veyra-jump';
    this.#jump.textContent = 'Jump';
    this.#jump.tabIndex = -1;
    const hold = (down: boolean) => { this.#thumbDown = down; this.#jump.classList.toggle('veyra-held', down); };
    this.#jump.addEventListener('pointerdown', (e) => { e.preventDefault(); this.#jump.setPointerCapture(e.pointerId); hold(true); }, { signal });
    this.#jump.addEventListener('lostpointercapture', () => hold(false), { signal });
    this.#jump.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    this.#showTouchControls();
    this.#root.append(this.#stick, this.#jump);
  }
}
