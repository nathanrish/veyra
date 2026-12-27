import RAPIER, { type Collider, type ColliderDesc, type RigidBody, type World } from '@dimforge/rapier3d-compat';
import { Box3, Matrix4, Quaternion, Vector3, type BufferGeometry, type Mesh, type Object3D } from 'three';
import { sameStand, type Scene, type SceneNode } from '@veyra/core';
import type { Stand } from '@veyra/core/room';
import { boxOf, cornersOf, meshesOf, PAST_SHARDS, place, skinAround, turn, UP } from './space.ts';
import type { Car, Company, Glass, Place, Round, Upright } from './things.ts';

/** Loaded only for scenes that need it: Rapier is larger than the rest of the player. */

/** Seconds in one step. Steps are always this long, so a game plays the same on every screen. */
export const STEP = 1 / 60;
/** Stronger than on Earth, so a jump feels quick rather than like floating. */
const GRAVITY = 20;
/** How quickly the player reaches full speed and stops, and the camera catches up. */
const GRIP = 14;
const CAMERA_CATCH_UP = 8;
/** A jump still counts this many steps after an edge, or when pressed this many steps before landing. */
const LENIENCE = 6;
/** This far below everything solid, something has left the world. */
const FALL_DEPTH = 8;
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
/** The upward part of the direction a slope of 50 degrees faces. Anything steeper is a wall. */
const STEEPEST = Math.cos((50 * Math.PI) / 180);

/** How a kicked ball sets off, in units a second. */
const KICK = { away: 7, up: 2.6 };

export interface Controls {
  /** Sideways and forwards as seen by the camera, each from -1 to 1. */
  right: number; ahead: number;
  jump: boolean;
}

/** What the physics needs from the picture. */
export interface Stage {
  object(id: string): Object3D;
  /** The scene's own camera, which can follow the player. */
  own: { position: Vector3; target: Vector3 };
  /** What the picture is taken with now, which "forwards" is seen from. */
  camera: { position: Vector3 };
  target: Vector3;
  moveShadows(x: number, y: number, z: number): void;
}

interface Thing { node: SceneNode; object: Object3D; body: RigidBody; collider: Collider; matrix: Matrix4 }
interface Falling extends Thing { before: Pose; now: Pose }
/** How things with a kind work, for scenes that have any. */
export type Works = typeof import('./things.ts');
export interface PhysicsOptions {
  /** An earlier world, to carry on in its place after the scene has changed. */
  before?: Physics;
  works?: Works | null;
  /** Nothing falls until something touches it. */
  still?: boolean;
  /** The player may begin inside something solid, and then goes to the nearest free place. */
  findRoom?: boolean;
}
interface Pose { position: Vector3; rotation: Quaternion }

export interface Happened { touched: string[]; /** Panes that have just been broken. */ broke: string[]; fell: boolean }

export const startPhysics = (): Promise<void> => RAPIER.init();

export class Physics {
  #world: World;
  #scene: Scene;
  #things: Thing[] = [];
  #falling: Falling[] = [];
  #nodeOf = new Map<number, string>();
  #hero: Hero | null = null;
  #cars = new Map<string, Car>();
  #glass: Glass[] = [];
  #driven: Car | null = null;
  #touching = new Set<string>();
  /** What an author is moving by hand right now. */
  #held: string | null = null;
  #bottom: number;

  constructor(scene: Scene, private stage: Stage, { before, works, still, findRoom }: PhysicsOptions = {}) {
    this.#scene = scene;
    this.#world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.#world.timestep = STEP;
    const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
    const within = (id: string | null, test: (id: string) => boolean): boolean => !!id && (test(id) || within(nodes.get(id)?.parent ?? null, test));
    const cars = works ? scene.nodes.filter((n) => n.kind?.is === 'car' && works.canWork(scene, n)
      && !within(n.parent, (id) => nodes.get(id)?.kind?.is === 'car')) : [];
    // What moves or breaks is solid by itself, whatever part its author gave it.
    const leaves = new Set<string>(), balls = new Set<string>(), sliding = new Set<string>(), panes = new Map<string, SceneNode>();
    for (const n of works ? scene.nodes : []) {
      if (!n.kind || !works!.canWork(scene, n)) continue;
      if (n.kind.is === 'door') leaves.add(n.kind.leaf ?? n.id);
      if (n.kind.is === 'ball') balls.add(n.id);
      if (n.kind.is === 'glass') panes.set(n.kind.pane ?? n.id, n);
      if (n.kind.is === 'drawer') for (const id of n.kind.drawers.length ? n.kind.drawers : [n.id]) sliding.add(id);
    }
    const cloths = new Set(works ? scene.nodes.flatMap((n) => (n.kind?.is === 'cloth' ? [n.kind.sheet ?? n.id] : [])) : []);
    const working = new Set([...leaves, ...balls, ...sliding, ...panes.keys()]);
    const roles = new Set(scene.nodes.filter((n) => n.body || working.has(n.id) || n.id === scene.player?.node).map((n) => n.id));
    for (const n of scene.nodes) stage.object(n.id).updateWorldMatrix(true, false);
    // Something the player can touch needs an outline, even when nobody gave it a part in the game.
    const touchable = new Set(scene.interactions.flatMap(({ when }) => (when.event === 'touch' ? [when.node] : [])));
    let lowest = Infinity;
    const insidePlayer = (id: string) => within(id, (x) => x === scene.player?.node);
    const insideCar = (id: string) => within(id, (x) => cars.some((c) => c.id === x));
    for (const node of scene.nodes) {
      const leaf = leaves.has(node.id), ball = balls.has(node.id);
      const role = ball ? 'falling' : working.has(node.id) ? 'solid' : cloths.has(node.id) ? null : node.body ?? (touchable.has(node.id) ? 'zone' : null);
      if (!role || insidePlayer(node.id) || insideCar(node.id)) continue;
      const object = stage.object(node.id);
      // A handle would make a leaf as thick as it sticks out.
      const meshes = leaf && node.shape ? [object as Mesh] : meshesOf(object, roles);
      const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
      object.matrixWorld.decompose(position, rotation, scale);
      const outline = ball ? roundOf(object, meshes) : outlineOf(leaf ? { ...node, shape: undefined } : node, leaf ? 'falling' : role, object, meshes, scale);
      if (!outline) continue;
      lowest = Math.min(lowest, boxOf(meshes).min.y);
      if (ball && node.kind?.is === 'ball') outline.setRestitution(node.kind.bounce).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max);
      const desc = role === 'falling' ? RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(ball ? 0.35 : 0.8).setLinearDamping(0.05) : RAPIER.RigidBodyDesc.fixed();
      const body = this.#world.createRigidBody(desc.setTranslation(position.x, position.y, position.z).setRotation(rotation));
      const collider = this.#world.createCollider(outline.setSensor(role === 'zone').setFriction(0.7), body);
      this.#nodeOf.set(collider.handle, node.id);
      const thing = { node, object, body, collider, matrix: object.matrixWorld.clone() };
      if (role === 'falling') {
        const falling = { ...thing, before: { position, rotation }, now: { position: position.clone(), rotation: rotation.clone() } };
        const old = (before ? before.#falling : []).find((f) => f.node === node);
        if (old) carryOn(falling, old); else if (still) body.sleep();
        this.#falling.push(falling);
      } else this.#things.push(thing);
      const pane = panes.get(node.id);
      if (pane?.kind?.is !== 'glass') continue;
      this.#glass.push(new works!.Glass(RAPIER, this.#world, pane, pane.kind, node, collider, stage, before ? before.#glass.find((g) => g.id === pane.id) : undefined));
    }
    for (const node of cars) {
      if (node.kind?.is !== 'car') continue;
      const car = new works!.Car(RAPIER, this.#world, STEP, GRAVITY, node, node.kind, scene, stage, before ? before.#cars.get(node.id) : undefined);
      this.#cars.set(node.id, car);
      if (!before) lowest = Math.min(lowest, car.lowestPoint);
    }
    if (scene.player) {
      const player = nodes.get(scene.player.node)!;
      const old = before ? before.#scene.nodes.find((n) => n.id === player.id) : undefined;
      const moved = !!old && !sameStand(old, player);
      this.#hero = new Hero(this.#world, scene.player, stage, roles, before ? before.#hero : null, moved);
      if (findRoom) this.#hero.findRoom();
      lowest = Math.min(lowest, this.#hero.start.y);
    }
    if (before) {
      this.#touching = before.#touching;
      this.#held = before.#held;
      this.#driven = (before.#driven && this.#cars.get(before.#driven.id)) ?? null;
      // Whoever sat in a car that is gone stands where it was.
      if (this.#driven) this.#hero?.hide(); else if (before.#driven && this.#hero) this.#hero.stepOut([before.#driven.position.add(new Vector3(0, 0.1, 0)), before.#driven.position.add(new Vector3(0, 1, 0))], null);
    }
    this.#bottom = (Number.isFinite(lowest) ? lowest : 0) - FALL_DEPTH;
    this.#syncVisible();
  }

  /** Whether anything still moves by itself, so drawing can stop when nothing does. */
  get active(): boolean {
    return this.#hero !== null || this.#driven !== null || this.#falling.some(({ body }) => body.isEnabled() && !body.isSleeping())
      || [...this.#cars.values()].some((c) => c.active) || this.#glass.some((g) => g.active) || [...this.#things, ...this.#falling].some((thing) => this.#changed(thing));
  }

  /** Whether something was hidden or shown since the last step. What fell out of the world stays out. */
  #changed({ object, body, collider }: Thing): boolean { return body.isEnabled() && collider.isEnabled() !== isSeen(object); }

  step(controls: Controls): Happened {
    this.#hold();
    this.#syncVisible();
    this.#syncMoved();
    for (const f of this.#falling) {
      f.before.position.copy(f.now.position);
      f.before.rotation.copy(f.now.rotation);
    }
    for (const car of this.#cars.values()) car.drive(car === this.#driven ? controls : null);
    if (!this.#driven) this.#hero?.move(controls);
    const speeds = this.#glass.some((g) => !g.broken) ? this.#speeds() : null;
    this.#world.step();
    const broke = speeds ? this.#hits(speeds) : [];
    for (const glass of this.#glass) glass.arrive(this.#bottom);
    for (const { body, now } of this.#falling) {
      now.position.copy(body.translation());
      now.rotation.copy(body.rotation());
      if (now.position.y < this.#bottom) body.setEnabled(false);
    }
    let fell = false;
    for (const car of this.#cars.values()) {
      car.arrive();
      if (car.position.y > this.#bottom) continue;
      car.goBack();
      fell ||= car === this.#driven;
    }
    if (this.#driven) this.#hero?.sitIn(this.#driven.position);
    else if (this.#hero && this.#hero.position.y < this.#bottom) { this.#hero.goBack(); fell = true; }
    return { touched: this.#arrived(), broke, fell };
  }

  /** How fast everything goes that could break something. */
  #speeds(): { body: RigidBody; speed: Vector3 }[] {
    const bodies = [...this.#falling.map((f) => f.body), ...[...this.#cars.values()].map((c) => c.body)];
    return bodies.filter((b) => b.isEnabled() && b.isDynamic() && !b.isSleeping()).map((body) => ({ body, speed: new Vector3().copy(body.linvel()) }));
  }

  /** Breaks the panes that were hit hard enough. What broke them flies on, a little slower. */
  #hits(before: { body: RigidBody; speed: Vector3 }[]): string[] {
    const broke: string[] = [];
    for (const glass of this.#glass) {
      if (glass.broken || !glass.collider.isEnabled()) continue;
      for (const { body, speed } of before) {
        if (Math.abs(speed.dot(glass.through)) < glass.kind.strength) continue;
        let met = false;
        this.#world.contactPair(glass.collider, body.collider(0), (contact) => { met ||= contact.numContacts() > 0; });
        if (!met) continue;
        glass.shatter(new Vector3().copy(body.translation()), speed);
        body.setLinvel(speed.clone().multiplyScalar(0.8), true);
        broke.push(glass.id);
        break;
      }
    }
    return broke;
  }

  /** What the player, or the car it drives, has started touching. Leaving takes a wider gap than arriving, or a wobble would count twice. */
  #arrived(): string[] {
    const who = this.#driven ?? this.#hero;
    if (!who) return [];
    const near = (margin: number) => {
      const found = new Set<string>();
      const { shape, position, rotation } = who.outline(margin);
      this.#world.intersectionsWithShape(position, rotation, shape, (c) => {
        const id = this.#nodeOf.get(c.handle);
        if (id && c.isEnabled()) found.add(id);
        return true;
      }, undefined, undefined, undefined, who.body);
      return found;
    };
    const arrived = [...near(0.04)].filter((id) => !this.#touching.has(id));
    const still = near(0.15);
    this.#touching = new Set([...this.#touching].filter((id) => still.has(id)).concat(arrived));
    return arrived;
  }

  /** Moves the picture to a moment between the last two steps, from 0 to 1. */
  show(share: number): void {
    const position = new Vector3(), rotation = new Quaternion();
    for (const { node, object, before, now } of this.#falling) {
      if (node.id === this.#held) continue;
      place(object, position.lerpVectors(before.position, now.position, share), rotation.slerpQuaternions(before.rotation, now.rotation, share));
    }
    for (const car of this.#cars.values()) if (car.id !== this.#held) car.show(share);
    for (const glass of this.#glass) glass.show(share);
    if (!this.#driven) { if (this.#scene.player?.node !== this.#held) this.#hero?.show(share); return; }
    if (this.#scene.player?.camera === 'fixed') return;
    const { position: from, target } = this.#driven.view(share);
    this.stage.own.position.copy(from);
    this.stage.own.target.copy(target);
    this.stage.moveShadows(...(target.round().toArray() as [number, number, number]));
  }

  dispose(): void {
    for (const glass of this.#glass) glass.leave();
    this.#world.free();
  }

  // Driving

  get driving(): string | null { return this.#driven?.id ?? null; }
  hasCar(id: string): boolean { return this.#cars.has(id); }
  get carIds(): string[] { return [...this.#cars.keys()]; }
  car(id: string): Car | undefined { return this.#cars.get(id); }

  getIn(id: string): void {
    this.getOut();
    this.#driven = this.#cars.get(id)!;
    this.#driven.right();
    this.#driven.release();
    this.#hero?.hide();
  }

  getOut(): void {
    const car = this.#driven;
    if (!car) return;
    this.#driven = null;
    this.#hero?.stepOut(car.exits(this.#hero.radius, this.#hero.height), car);
  }

  /** A pane, for tests. */
  glass(id: string): Glass | undefined { return this.#glass.find((g) => g.id === id); }

  // Balls

  get balls(): (Round & { id: string })[] {
    return this.#falling.flatMap(({ node, body, collider, now }) => (node.kind?.is === 'ball' && body.isEnabled() ? [{ id: node.id, ...middleOf(collider, now), radius: collider.radius() }] : []));
  }

  /** Sends a ball off, away from someone. */
  kick(id: string, from: Place): boolean {
    const ball = this.balls.find((b) => b.id === id);
    if (!ball) return false;
    const way = new Vector3(ball.x - from.x, 0, ball.z - from.z);
    if (way.lengthSq() < 1e-6) way.set(0, 0, -1);
    this.throw(id, way.setLength(KICK.away).setY(KICK.up));
    return true;
  }
  /** Gives a ball a speed, rolling along as it goes. */
  throw(id: string, { x, y, z }: Place): void {
    const { body, collider } = this.#falling.find((f) => f.node.id === id)!;
    body.setLinvel({ x, y, z }, true);
    body.setAngvel({ x: z / collider.radius(), y: 0, z: -x / collider.radius() }, true);
  }

  /** Where the player's own object is, for other browsers. In a car it is where the car is. */
  get stand(): Stand | null { return this.#hero?.stand ?? null; }
  /** Puts the player somewhere, or back to where it began. */
  putAt(at: Stand | null): void { if (at) this.#hero?.putAt(at); else this.#hero?.goBack(); }

  /** How fast the player walks, for whoever moves its legs. */
  get pace(): number { return this.#hero && !this.#driven ? this.#hero.pace : 0; }

  /** Who and what is around, for things that work without physics. */
  get company(): Company { return { visitor: this.visitor, inTheWay: this.inTheWay, balls: this.balls }; }

  /** Whoever doors open for: the player, or a car with someone in it. */
  get visitor(): Upright | null {
    if (this.#driven) {
      const posts = this.#driven.posts();
      const [back, middle, front] = posts as [Upright, Upright, Upright];
      return { ...middle, radius: middle.radius + Math.hypot(front.x - back.x, front.z - back.z) / 2 };
    }
    return this.#hero?.upright ?? null;
  }
  /** Everyone a door must not push. */
  get inTheWay(): Upright[] {
    return [...(this.#hero && !this.#driven ? [this.#hero.upright] : []), ...[...this.#cars.values()].flatMap((c) => c.posts())];
  }

  // Building while it runs

  /** Lets an author move something by hand, until null lets go of it. */
  hold(id: string | null): void { this.#held = id; }

  #hold(): void {
    if (!this.#held) return;
    this.#cars.get(this.#held)?.hold();
    if (this.#held === this.#scene.player?.node && !this.#driven) this.#hero?.hold();
    const falling = this.#falling.find((f) => f.node.id === this.#held);
    if (!falling) return;
    const { object, body, now } = falling;
    object.updateWorldMatrix(true, false);
    object.getWorldPosition(now.position);
    object.getWorldQuaternion(now.rotation);
    body.setTranslation(now.position, true);
    body.setRotation(now.rotation, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Hidden things cannot be bumped into or touched. */
  #syncVisible(): void {
    let changed = false;
    for (const thing of [...this.#things, ...this.#falling]) {
      if (!this.#changed(thing)) continue;
      thing.collider.setEnabled(!thing.collider.isEnabled());
      changed = true;
    }
    // What was leaning on it at rest has to notice that it is gone.
    if (changed) for (const { body } of this.#falling) if (body.isEnabled()) body.wakeUp();
  }

  /** Solid things and zones go where an animation has put them, pushing what is in the way. */
  #syncMoved(): void {
    const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
    for (const thing of this.#things) {
      thing.object.updateWorldMatrix(true, false);
      if (thing.matrix.equals(thing.object.matrixWorld)) continue;
      thing.matrix.copy(thing.object.matrixWorld);
      thing.matrix.decompose(position, rotation, scale);
      // Only from its first move on, since things never come to rest on something that could move.
      if (thing.body.isFixed()) thing.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      thing.body.setNextKinematicTranslation(position);
      thing.body.setNextKinematicRotation(rotation);
    }
  }
}

/** Something that was falling goes on as it was. What it rests on may have changed, so it wakes up. */
function carryOn(now: Falling, old: Falling): void {
  now.before = old.before;
  now.now = old.now;
  now.body.setTranslation(old.body.translation(), true);
  now.body.setRotation(old.body.rotation(), true);
  now.body.setLinvel(old.body.linvel(), true);
  now.body.setAngvel(old.body.angvel(), true);
  if (!old.body.isEnabled()) now.body.setEnabled(false);
}

/** The player: a capsule around the object, moved by the controls rather than by forces. */
class Hero {
  position: Vector3;
  #before: Vector3;
  #start: Vector3;
  readonly body: RigidBody;
  #capsule: InstanceType<typeof RAPIER.Capsule>;
  #radius: number;
  #half: number;
  #grounded = false;

  #object: Object3D;
  /** From the capsule's middle to the object's own origin, and how the object was turned. */
  #toOrigin: Vector3;
  #turned = new Quaternion();
  #scale: Vector3;
  #facing: number;
  #heading: number;
  #headingBefore: number;

  #run = new Vector3();
  #rise = 0;
  #sinceGround = LENIENCE;
  #sinceJump = LENIENCE;
  #held = false;

  #cameraAt: Vector3;
  #cameraBefore: Vector3;
  #cameraRest: Vector3;
  #targetRest: Vector3;

  constructor(private world: World, private player: NonNullable<Scene['player']>, private stage: Stage, roles: ReadonlySet<string>, before: Hero | null = null, moved = false) {
    this.#object = stage.object(player.node);
    const box = boxOf(meshesOf(this.#object, roles));
    const origin = this.#object.getWorldPosition(new Vector3());
    if (box.isEmpty()) box.setFromCenterAndSize(origin, new Vector3(0.6, 1, 0.6)); // An empty group still gets a body.
    const size = box.getSize(new Vector3());
    const height = Math.max(size.y, 0.1);
    this.#radius = Math.min(Math.max(Math.min(size.x, size.z) / 2, height * 0.15), height / 2);
    this.#half = height / 2 - this.#radius;
    this.#start = box.getCenter(new Vector3());
    this.position = this.#start.clone();
    this.#before = this.#start.clone();
    const at = origin.clone();
    this.#toOrigin = origin.sub(this.#start);
    this.#object.getWorldQuaternion(this.#turned);
    const front = new Vector3(0, 0, 1).applyQuaternion(this.#turned);
    this.#facing = this.#heading = this.#headingBefore = Math.atan2(front.x, front.z);

    this.#scale = this.#object.getWorldScale(new Vector3());
    if (before && before.#object === this.#object && before.#scale.distanceTo(this.#scale) < 1e-6) {
      // Measured before it turned, when its size was plain to see.
      this.#radius = before.#radius;
      this.#half = before.#half;
      this.#toOrigin = before.#toOrigin;
      this.#turned = before.#turned;
      this.#facing = before.#facing;
      this.#heading = this.#headingBefore = before.#heading;
      const by = new Quaternion().setFromAxisAngle(UP, this.#heading - this.#facing);
      this.position.copy(at).sub(this.#toOrigin.clone().applyQuaternion(by));
      this.#before.copy(this.position);
    }

    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...this.position.toArray()));
    world.createCollider(RAPIER.ColliderDesc.capsule(this.#half, this.#radius).setCollisionGroups(PAST_SHARDS), this.body);
    this.#capsule = new RAPIER.Capsule(this.#half, this.#radius);

    this.#cameraAt = this.#start.clone();
    this.#cameraBefore = this.#start.clone();
    this.#cameraRest = stage.own.position.clone();
    this.#targetRest = stage.own.target.clone();
    if (!before) return;
    // Moved by its author, it starts from there from now on.
    this.#start = moved ? this.position.clone() : before.#start;
    this.#cameraRest = before.#cameraRest;
    this.#targetRest = before.#targetRest;
    this.#cameraAt = before.#cameraAt;
    this.#cameraBefore = before.#cameraBefore;
    this.#run = before.#run;
    this.#rise = moved ? 0 : before.#rise;
    this.#grounded = before.#grounded;
    this.#sinceGround = before.#sinceGround;
  }

  get radius(): number { return this.#radius; }
  get pace(): number { return Math.hypot(this.position.x - this.#before.x, this.position.z - this.#before.z) / STEP; }
  get height(): number { return 2 * (this.#half + this.#radius); }
  get start(): Vector3 { return this.#start.clone().setY(this.#start.y - this.height / 2); }
  get upright(): Upright {
    const { x, y, z } = this.position;
    return { x, z, radius: this.#radius, low: y - this.height / 2, high: y + this.height / 2 };
  }

  get stand(): Stand {
    const facing = this.#heading - this.#facing, at = this.position.clone().add(this.#toOrigin.clone().applyQuaternion(new Quaternion().setFromAxisAngle(UP, facing)));
    return { at: at.toArray(), facing };
  }
  putAt({ at, facing }: Stand): void {
    this.#heading = this.#headingBefore = facing + this.#facing;
    this.position.set(...at).sub(this.#toOrigin.clone().applyQuaternion(new Quaternion().setFromAxisAngle(UP, facing)));
    this.#before.copy(this.position);
    this.#cameraAt.copy(this.position);
    this.#cameraBefore.copy(this.position);
    this.#rise = 0;
  }

  /** Out of sight, in a car. */
  hide(): void { this.#object.visible = false; this.body.setEnabled(false); }
  /** Goes along with the car it sits in. */
  sitIn(at: Vector3): void {
    this.position.copy(at);
    this.#before.copy(at);
    this.#cameraAt.copy(at);
    this.#cameraBefore.copy(at);
  }
  /** Stands at the first of some places that is free and not behind a wall. */
  stepOut(places: Vector3[], car: Car | null): void {
    const free = places.find((at) => {
      if (!this.#fits(at)) return false;
      if (!car) return true;
      const from = car.position.setY(at.y), way = at.clone().sub(from);
      const wall = this.world.castRay(new RAPIER.Ray(from, way), 1, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, car.body, (c) => c.parent()?.handle !== this.body.handle);
      return !wall;
    }) ?? places.at(-1)!;
    this.position.copy(free);
    this.#before.copy(free);
    this.#object.visible = true;
    this.body.setEnabled(true);
    this.body.setTranslation(free, true);
    this.#run.set(0, 0, 0);
    this.#rise = 0;
    this.show(1);
  }
  /** Stands wherever its author holds it. */
  hold(): void {
    this.#object.updateWorldMatrix(true, false);
    const by = new Quaternion().setFromAxisAngle(UP, this.#heading - this.#facing);
    this.position.copy(this.#object.getWorldPosition(new Vector3())).sub(this.#toOrigin.clone().applyQuaternion(by));
    this.#before.copy(this.position);
    this.#run.set(0, 0, 0);
    this.#rise = 0;
  }

  /** A new world finds nothing before its first step, so it waits for the second. */
  findRoom(): void { this.#looksIn = 2; }
  #looksIn = 0;
  /** Out of whatever has been put around it: beside it if there is room, or else on top. */
  #getFree(): void {
    // Less than this is a floor that rose a little, or a wall that came nearer, and is walked out of.
    if (this.#contacts(this.position).every(({ depth }) => depth < this.#radius)) return;
    const from = this.position.clone(), ways = Array.from({ length: 12 }, (_, i) => (i / 12) * 2 * Math.PI), step = this.#radius * 1.5;
    for (let far = step; far < 16 * step; far += step) {
      for (const way of ways) if (this.#fits(this.position.set(from.x + Math.sin(way) * far, from.y, from.z + Math.cos(way) * far))) return;
    }
    this.position.copy(from);
    for (let up = 0; up < 400 && !this.#fits(this.position); up++) this.position.y += this.#radius;
  }

  move({ right, ahead, jump }: Controls): void {
    if (this.#looksIn && !--this.#looksIn) this.#getFree();
    this.#before.copy(this.position);
    this.#headingBefore = this.#heading;
    this.#cameraBefore.copy(this.#cameraAt);

    const forward = this.stage.target.clone().sub(this.stage.camera.position).setY(0);
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1); // Looking straight down.
    forward.normalize();
    const wanted = forward.clone().cross(UP).multiplyScalar(right).addScaledVector(forward, ahead).clampLength(0, 1);
    if (wanted.lengthSq() > 0.01) this.#heading += turn(this.#heading, Math.atan2(wanted.x, wanted.z)) * 0.25;
    this.#run.lerp(wanted.multiplyScalar(this.player.speed), 1 - Math.exp(-GRIP * STEP));

    // Holding the button is one jump, not many.
    this.#sinceJump = jump && !this.#held ? 0 : this.#sinceJump + 1;
    this.#held = jump;
    if (this.player.jump > 0 && this.#sinceJump < LENIENCE && this.#sinceGround < LENIENCE) {
      this.#rise = Math.sqrt(2 * GRAVITY * this.player.jump);
      this.#sinceJump = this.#sinceGround = LENIENCE;
    }

    const rising = this.#rise > 0;
    const climb = this.#rise * STEP - (GRAVITY * STEP * STEP) / 2;
    this.#rise = Math.max(this.#rise - GRAVITY * STEP, -40);
    this.#walk(this.#run.clone().multiplyScalar(STEP), rising);
    const { ground, ceiling } = this.#slide(new Vector3(0, climb, 0));
    // Keeps its feet on the ground when walking down a slope or a step.
    this.#grounded = !rising && (ground || (this.#grounded && this.#reach(-this.#stepHeight)));
    if (this.#grounded) { this.#rise = 0; this.#sinceGround = 0; } else this.#sinceGround++;
    if (ceiling) this.#rise = Math.min(this.#rise, 0);
    this.body.setNextKinematicTranslation(this.position);
    this.#cameraAt.lerp(this.position, 1 - Math.exp(-CAMERA_CATCH_UP * STEP));
  }

  get #stepHeight(): number { return (this.#half + this.#radius) * 0.4; }

  /** Goes sideways, and up onto anything low enough to step on. */
  #walk(way: Vector3, rising: boolean): void {
    const from = this.position.clone();
    this.#slide(way);
    const got = this.position.clone().sub(from).dot(way);
    if (rising || !this.#grounded || got > way.lengthSq() * 0.5) return;
    const slid = this.position.clone();
    this.position.copy(from).setY(from.y + this.#stepHeight);
    // A little further than asked, to have something to stand on.
    const ahead = way.clone().setLength(Math.max(way.length(), this.#radius * 0.3));
    if (this.#fits(this.position) && this.#fits(this.position.add(ahead)) && this.#reach(-this.#stepHeight * 1.1) && this.position.y > from.y) return;
    this.position.copy(slid);
  }

  /** Moves up or down to the ground if it is that near. Otherwise stays. */
  #reach(distance: number): boolean {
    const before = this.position.clone();
    const { ground } = this.#slide(new Vector3(0, distance, 0));
    if (!ground) this.position.copy(before);
    return ground;
  }

  #fits(at: Vector3): boolean { return this.#contacts(at).every(({ depth }) => depth < this.#radius * 0.05); }

  /** Moves, keeping out of everything solid, and says what it met. */
  #slide(way: Vector3): { ground: boolean; ceiling: boolean } {
    const met = { ground: false, ceiling: false };
    // Short enough that nothing thin is jumped over.
    const parts = Math.max(1, Math.ceil(way.length() / (this.#radius * 0.5)));
    for (let part = 0; part < parts; part++) {
      this.position.addScaledVector(way, 1 / parts);
      for (let round = 0; round < 6; round++) {
        const contact = this.#contacts(this.position).sort((a, b) => b.depth - a.depth)[0];
        if (!contact) break;
        const { normal, depth, body } = contact;
        if (normal.y > STEEPEST) {
          met.ground = true;
          this.position.y += depth / normal.y; // Straight up, so nobody slides down a gentle slope.
        } else {
          if (normal.y < -STEEPEST) met.ceiling = true;
          else if (normal.y > 0) normal.setY(0).normalize(); // Too steep to climb, so it is a wall.
          this.position.addScaledVector(normal, depth);
          if (body?.isDynamic()) this.#push(body, normal);
        }
      }
    }
    return met;
  }

  #contacts(at: Vector3): { normal: Vector3; depth: number; body: RigidBody | null }[] {
    const found: { normal: Vector3; depth: number; body: RigidBody | null }[] = [];
    this.world.intersectionsWithShape(at, UPRIGHT, this.#capsule, (c) => {
      const contact = c.isEnabled() ? c.contactShape(this.#capsule, at, UPRIGHT, 0) : null;
      if (contact && contact.distance < -1e-5) {
        found.push({ normal: new Vector3().copy(contact.normal1), depth: -contact.distance, body: c.parent() });
      }
      return true;
    }, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PAST_SHARDS, undefined, this.body);
    return found;
  }

  /** Brings something that can fall up to the player's own speed, more slowly if it is heavy. */
  #push(body: RigidBody, normal: Vector3): void {
    const way = normal.clone().negate().setY(0).normalize();
    const lacking = way.dot(this.#run) - way.dot(new Vector3().copy(body.linvel()));
    if (lacking > 0) body.applyImpulse(way.multiplyScalar(lacking * Math.min(body.mass(), 1) * 0.5), true);
  }

  goBack(): void {
    this.position.copy(this.#start);
    this.#before.copy(this.#start);
    this.body.setTranslation(this.#start, true);
    this.#run.set(0, 0, 0);
    this.#rise = 0;
    this.#looksIn = 1; // Something may stand there by now.
  }

  outline(margin: number): { shape: InstanceType<typeof RAPIER.Capsule>; position: Vector3; rotation: typeof UPRIGHT } {
    return { shape: new RAPIER.Capsule(this.#half, this.#radius * (1 + margin * 2)), position: this.position, rotation: UPRIGHT };
  }

  show(share: number): void {
    const turned = this.#headingBefore + turn(this.#headingBefore, this.#heading) * share - this.#facing;
    const by = new Quaternion().setFromAxisAngle(UP, turned);
    const middle = new Vector3().lerpVectors(this.#before, this.position, share);
    place(this.#object, middle.add(this.#toOrigin.clone().applyQuaternion(by)), by.multiply(this.#turned));
    if (this.player.camera !== 'follow') return;
    const gone = new Vector3().lerpVectors(this.#cameraBefore, this.#cameraAt, share).sub(this.#start);
    this.stage.own.position.copy(this.#cameraRest).add(gone);
    this.stage.own.target.copy(this.#targetRest).add(gone);
    this.stage.moveShadows(...(gone.round().toArray() as [number, number, number])); // Whole steps, so edges do not shimmer.
  }
}

function isSeen(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** The middle of a ball, which is not always the origin of its object. */
const middleOf = (collider: Collider, { position, rotation }: Pose): Place => {
  const from = collider.translationWrtParent();
  const { x, y, z } = new Vector3(from?.x, from?.y, from?.z).applyQuaternion(rotation).add(position);
  return { x, y, z };
};

/** A ball around everything that is drawn. */
function roundOf(object: Object3D, meshes: Mesh[]): ColliderDesc | null {
  const toBody = new Matrix4().compose(object.getWorldPosition(new Vector3()), object.getWorldQuaternion(new Quaternion()), new Vector3(1, 1, 1)).invert();
  const box = boxOf(meshes, toBody);
  if (box.isEmpty()) return null;
  const size = box.getSize(new Vector3());
  return RAPIER.ColliderDesc.ball(Math.max(size.x + size.y + size.z, 0.03) / 6).setTranslation(...box.getCenter(new Vector3()).toArray());
}

const PLANE_THICKNESS = 0.1;

/** The shape something has for bumping into, around its own origin. Nothing, if there is nothing to see. */
function outlineOf(node: SceneNode, role: string, object: Object3D, meshes: Mesh[], scale: Vector3): ColliderDesc | null {
  const { ColliderDesc } = RAPIER;
  if (!meshes.length) return null;
  const x = Math.abs(scale.x) / 2, y = Math.abs(scale.y) / 2, z = Math.abs(scale.z) / 2;
  if (!(x && y && z)) return null;
  const round = Math.max(x, z) - Math.min(x, z) < 1e-3;
  if (node.shape && !node.shape.mesh && meshes.length === 1) {
    switch (node.shape.type) {
      case 'box': return ColliderDesc.cuboid(x, y, z);
      // Solid behind its face, so what lies on it rests exactly at its height.
      case 'plane': return ColliderDesc.cuboid(x, y, PLANE_THICKNESS / 2).setTranslation(0, 0, -PLANE_THICKNESS / 2);
      case 'cylinder': if (round) return ColliderDesc.cylinder(y, x); break;
      case 'sphere': if (round && Math.abs(x - y) < 1e-3) return ColliderDesc.ball(x); break;
    }
  }
  const toBody = new Matrix4().compose(object.getWorldPosition(new Vector3()), object.getWorldQuaternion(new Quaternion()), new Vector3(1, 1, 1)).invert();
  const parts = meshes.map((mesh) => {
    const corners = cornersOf(mesh);
    const corner = new Vector3();
    for (let i = 0; i < corners.length; i += 3) corner.fromArray(corners, i).applyMatrix4(toBody).toArray(corners, i);
    return { corners, index: (mesh.geometry as BufferGeometry).getIndex() };
  });
  // An edited shape stands with all its hollows. When it falls, or only notices, the tightest skin around it has to do.
  if (node.shape && meshes.length === 1 && !(node.shape.mesh && role === 'solid')) {
    const skin = skinAround(RAPIER, parts[0]!.corners);
    if (skin) return skin;
  }
  if (role !== 'solid') {
    const box = new Box3();
    for (const { corners } of parts) box.union(new Box3().setFromArray(corners));
    const size = box.getSize(new Vector3()).divideScalar(2).clampScalar(0.01, Infinity);
    return ColliderDesc.cuboid(size.x, size.y, size.z).setTranslation(...box.getCenter(new Vector3()).toArray());
  }
  const corners = new Float32Array(parts.reduce((sum, p) => sum + p.corners.length, 0));
  const triangles: number[] = [];
  let at = 0;
  for (const part of parts) {
    corners.set(part.corners, at * 3);
    const count = part.index?.count ?? part.corners.length / 3;
    for (let i = 0; i < count; i++) triangles.push(at + (part.index ? part.index.getX(i) : i));
    at += part.corners.length / 3;
  }
  return ColliderDesc.trimesh(corners, new Uint32Array(triangles), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES);
}
