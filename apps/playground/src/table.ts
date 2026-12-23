import { BoxHelper, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { mount, type Player } from '@veyra/player';
import type { Toy } from './toy.ts';

const SLOP_PX = 8;

/** A playing scene whose things can be picked and dragged. */
export class Table {
  #outline: BoxHelper | null = null;
  #abort = new AbortController();
  #stop: () => void;

  private constructor(private player: Player, private toy: Toy, private onPick: (id: string | null) => void) {
    player.canvas.style.touchAction = 'none';
    this.#stop = toy.subscribe(() => player.update(toy.scene));
    this.#listen();
  }

  static async open(container: HTMLElement, toy: Toy, robot: string, onPick: (id: string | null) => void): Promise<Table> {
    let table: Table | undefined;
    const player = await mount(container, toy.scene, {
      loadAsset: async () => {
        const response = await fetch(robot);
        if (!response.ok) throw new Error('A part of this scene could not be loaded');
        return response.arrayBuffer();
      },
      onFrame: () => table?.follow(),
    });
    table = new Table(player, toy, onPick);
    return table;
  }

  setSpeed(speed: number): void { this.player.speed = speed; }
  restart(): void { this.player.restart(); }

  select(id: string | null): void {
    this.#outline?.removeFromParent();
    this.#outline?.dispose();
    this.#outline = null;
    if (id && this.toy.node(id)) {
      this.#outline = new BoxHelper(this.player.view.object(id), 0x2447e8);
      this.#outline.material.depthTest = false;
      this.player.view.three.add(this.#outline);
    }
    this.player.view.draw();
  }

  /** Keeps the outline around a thing that moves. */
  follow(): void { this.#outline?.update(); }

  dispose(): void {
    this.#stop();
    this.#abort.abort();
    this.#outline?.dispose();
    this.player.dispose();
  }

  #listen(): void {
    const { signal } = this.#abort;
    const { canvas, view } = this.player;
    const caster = new Raycaster();
    let drag: { pointer: number; x: number; y: number; id: string; plane: Plane; hold: Vector3; moving: boolean } | null = null;

    /** Where a line from the eye through the pointer meets the level the thing is dragged along. */
    const reach = (e: PointerEvent, plane: Plane): Vector3 | null => {
      const box = canvas.getBoundingClientRect();
      caster.setFromCamera(new Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), view.camera);
      return caster.ray.intersectPlane(plane, new Vector3());
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      const id = view.pick(e.clientX, e.clientY).find((n) => this.toy.things.some((t) => t.id === n)) ?? null;
      this.onPick(id);
      if (!id || this.toy.ready.still.includes(id) || this.toy.animates(id, 'position')) return;
      const at = view.object(id).getWorldPosition(new Vector3());
      const plane = new Plane(new Vector3(0, 1, 0), -at.y);
      const grip = reach(e, plane);
      if (!grip) return;
      this.toy.seal();
      drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, id, plane, hold: at.sub(grip), moving: false };
      canvas.setPointerCapture(e.pointerId);
    }, { signal });
    canvas.addEventListener('pointermove', (e) => {
      if (drag?.pointer !== e.pointerId) return;
      drag.moving ||= Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > SLOP_PX;
      const point = drag.moving && reach(e, drag.plane);
      if (!point || point.length() > 60) return; // Towards the horizon, a small move means a long way.
      const parent = view.object(drag.id).parent!;
      parent.updateWorldMatrix(true, false);
      this.toy.move(drag.id, parent.worldToLocal(point.add(drag.hold)).toArray().map((v) => Math.round(v * 1000) / 1000) as [number, number, number]);
    }, { signal });
    const drop = (e: PointerEvent) => { if (drag?.pointer === e.pointerId) { drag = null; this.toy.seal(); } };
    canvas.addEventListener('pointerup', drop, { signal });
    canvas.addEventListener('pointercancel', drop, { signal });
  }
}
