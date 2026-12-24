import type RAPIER from '@dimforge/rapier3d-compat';
import type { DynamicRayCastVehicleController, RigidBody, World } from '@dimforge/rapier3d-compat';
import { Box3, Matrix4, Mesh, Quaternion, Vector3, type MeshStandardMaterial, type Object3D, type PointLight } from 'three';
import { sameStand, withDescendants, type Kind, type Scene, type SceneNode } from '@veyra/core';
import type { Controls, Stage } from './physics.ts';
import { boxOf, meshesOf, place, turn, UP } from './space.ts';
import { placeObject } from './view.ts';

/** How things with a kind work. Loaded only for scenes that have one. */

const RAD = Math.PI / 180;
type KindOf<Is extends Kind['is']> = Extract<Kind, { is: Is }>;
type Objects = Pick<Stage, 'object'>;

/** Someone or something standing upright: the player, or a stretch of a car. */
export interface Upright { x: number; z: number; radius: number; low: number; high: number }

/** What a visitor could do with a thing now, in words for a button. */
export interface Offer { id: string; verb: string }

// Doors

/** A door opens for someone this near, and shuts once they are this much further away. */
const NEAR = 1.3;
const AWAY = 0.5;
/** Degrees a second. */
const SWING = 200;

class Door {
  angle = 0;
  wanted = false;
  /** Which way round it opens, chosen as it sets off from being shut. */
  way = 1;
  #near = false;
  #leaf: Object3D;
  #rest: Vector3;
  #restTurn: Quaternion;
  /** In the space the leaf is in: the hinge, along the leaf from it, upwards, and across. */
  #hinge = new Vector3();
  #along: Vector3;
  #up: Vector3;
  #width: number;
  #thick: number;
  #low: number;
  #high: number;

  constructor(readonly node: SceneNode, readonly kind: KindOf<'door'>, leafNode: SceneNode, objects: Objects, before?: Door) {
    const leaf = this.#leaf = objects.object(leafNode.id);
    placeObject(leaf, { ...leafNode, visible: leaf.visible }); // Measured shut.
    this.#rest = leaf.position.clone();
    this.#restTurn = leaf.quaternion.clone();
    leaf.updateWorldMatrix(true, true);
    const parent = leaf.parent!;
    const toParent = parent.matrixWorld.clone().invert();
    const turned = parent.getWorldQuaternion(new Quaternion()).invert().multiply(objects.object(node.id).getWorldQuaternion(new Quaternion()));
    const axis = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(turned);
    // Handles stick out, but they do not make a leaf thicker.
    const box = boxOf(leafNode.shape ? [leaf as Mesh] : meshesOf(leaf, new Set()), new Matrix4().makeRotationFromQuaternion(turned.clone().invert()).multiply(toParent));
    const size = box.getSize(new Vector3()), middle = box.getCenter(new Vector3());
    const sideways = size.z > size.x; // Built facing the X axis.
    this.#up = axis(0, 1, 0);
    const right = sideways ? axis(0, 0, -1) : axis(1, 0, 0);
    this.#along = this.kind.hinge === 'left' ? right : right.clone().negate();
    const wide = sideways ? size.z : size.x;
    this.#thick = Math.min(sideways ? size.x : size.z, wide / 4);
    this.#width = wide - this.#thick / 2;
    // Half its thickness in from the edge, so the leaf turns within its opening and never into the frame.
    this.#hinge.copy(middle).applyQuaternion(turned).addScaledVector(this.#along, -wide / 2 + this.#thick / 2);
    this.#low = -size.y / 2;
    this.#high = size.y / 2;
    if (before) { this.angle = Math.min(before.angle, kind.widest); this.wanted = before.wanted; this.way = before.way; this.#near = before.#near; }
    this.pose();
  }

  get active(): boolean { return this.angle !== (this.wanted ? this.kind.widest : 0); }

  /** Someone's place as the door sees it: along the leaf, across it, and whether they are at its height. */
  #seen({ x, z, low, high }: Upright): { along: number; across: number; level: boolean; size: number } {
    const world = this.#leaf.parent!.matrixWorld;
    const hinge = this.#hinge.clone().applyMatrix4(world);
    const size = new Vector3().setFromMatrixColumn(world, 0).length();
    const along = this.#along.clone().transformDirection(world), up = this.#up.clone().transformDirection(world);
    const to = new Vector3(x, (low + high) / 2, z).sub(hinge);
    const height = to.dot(up), half = (high - low) / 2;
    return { along: to.dot(along), across: to.dot(up.cross(along)), size, level: height + half > this.#low * size && height - half < this.#high * size };
  }

  distance(who: Upright): number {
    const { along, across, level, size } = this.#seen(who);
    return level ? Math.hypot(Math.max(0, -along, along - this.#width * size), across) - who.radius : Infinity;
  }

  /** How deep someone would stand in the leaf at an angle. */
  #depth(who: Upright, angle: number): number {
    const { along, across, level, size } = this.#seen(who);
    if (!level) return -Infinity;
    const cos = Math.cos(angle * this.way * RAD), sin = Math.sin(angle * this.way * RAD);
    const out = along * cos + across * sin, aside = Math.abs(across * cos - along * sin);
    const half = (this.#thick / 2) * size;
    return who.radius + 0.02 - Math.hypot(Math.max(0, -half - out, out - this.#width * size), Math.max(0, aside - half));
  }

  /** Sets off, away from whoever opens it. */
  open(from: { x: number; y: number; z: number }): boolean {
    const shut = this.angle === 0;
    if (shut) this.way = this.#seen({ x: from.x, z: from.z, low: from.y, high: from.y, radius: 0 }).across > 0 ? -1 : 1;
    this.wanted = true;
    return shut;
  }

  /** Answers whether it has begun to open. */
  step(seconds: number, visitor: Upright | null, inTheWay: Upright[]): boolean {
    let opened = false;
    const gap = visitor ? this.distance(visitor) : Infinity;
    if (!this.#near && gap < NEAR) {
      this.#near = true;
      opened = !this.wanted && this.open({ ...visitor!, y: (visitor!.low + visitor!.high) / 2 });
    } else if (this.#near && gap > NEAR + AWAY) {
      this.#near = false;
      this.wanted = false;
    }
    const left = (this.wanted ? this.kind.widest : 0) - this.angle;
    if (left) {
      const by = Math.min(Math.abs(left), Math.max(15, Math.min(SWING, Math.abs(left) * 7)) * seconds);
      const next = this.angle + Math.sign(left) * by;
      // It waits for whoever stands in its way, and never pushes them.
      const blocked = inTheWay.some((who) => { const depth = this.#depth(who, next); return depth > 0 && depth > this.#depth(who, this.angle) - 1e-6; });
      if (!blocked) { this.angle = Math.abs(left) - by < 1e-4 ? (this.wanted ? this.kind.widest : 0) : next; this.pose(); }
    }
    return opened;
  }

  pose(): void {
    const by = new Quaternion().setFromAxisAngle(this.#up, this.angle * this.way * RAD);
    this.#leaf.position.copy(this.#rest).sub(this.#hinge).applyQuaternion(by).add(this.#hinge);
    this.#leaf.quaternion.copy(by).multiply(this.#restTurn);
  }
}

// Lamps

/** Lights up a lamp's bulbs and glowing parts, or puts them out. */
export function showLamp(scene: Scene, id: string, objects: Objects, on: boolean): void {
  const inside = withDescendants(scene, id);
  for (const { id: part, light, shape } of scene.nodes) {
    if (!inside.has(part)) continue;
    // Its strength rather than its visibility: fewer lamps would mean building every material again.
    if (light?.type === 'lamp') (objects.object(part) as PointLight).intensity = on ? light.intensity : 0;
    if (shape?.glow) ((objects.object(part) as Mesh).material as MeshStandardMaterial).emissiveIntensity = on ? shape.glow : 0;
  }
}

/** Doors and lamps. Cars need physics, and are driven by it. */
export class Things {
  #doors = new Map<string, Door>();
  #lamps = new Map<string, boolean>();

  /** With earlier things, carries on from how they stand. */
  constructor(private scene: Scene, private objects: Objects, before?: Things) {
    const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
    for (const node of scene.nodes) {
      if (node.kind?.is === 'door') {
        const leaf = nodes.get(node.kind.leaf ?? node.id)!;
        if (!canWork(scene, node) || !meshesOf(objects.object(leaf.id), new Set()).length) continue;
        this.#doors.set(node.id, new Door(node, node.kind, leaf, objects, before ? before.#doors.get(node.id) : undefined));
      }
      if (node.kind?.is !== 'lamp') continue;
      const old = before?.scene.nodes.find((n) => n.id === node.id)?.kind;
      this.#light(node.id, old?.is === 'lamp' && old.on === node.kind.on ? before!.#lamps.get(node.id)! : node.kind.on);
    }
  }

  get active(): boolean { return [...this.#doors.values()].some((d) => d.active); }

  #light(id: string, on: boolean): void { this.#lamps.set(id, on); showLamp(this.scene, id, this.objects, on); }

  /** Puts out again what a new colour has lit. */
  refresh(): void { for (const [id, on] of this.#lamps) this.#light(id, on); }

  isOpen(id: string): boolean { return !!this.#doors.get(id)?.angle; }
  isOn(id: string): boolean { return !!this.#lamps.get(id); }

  has(id: string): boolean { return this.#doors.has(id) || this.#lamps.has(id); }

  /** Works a door or a lamp. Answers whether a door has begun to open. */
  use(id: string, from: { x: number; y: number; z: number }): boolean {
    const door = this.#doors.get(id);
    if (!door) { this.#light(id, !this.#lamps.get(id)); return false; }
    if (!door.wanted) return door.open(from);
    door.wanted = false;
    return false;
  }

  /** Answers which doors have begun to open. */
  step(seconds: number, visitor: Upright | null, inTheWay: Upright[]): string[] {
    return [...this.#doors.values()].filter((d) => d.step(seconds, visitor, inTheWay)).map((d) => d.node.id);
  }

  offers(): Offer[] {
    return [
      ...[...this.#doors].map(([id, d]) => ({ id, verb: d.wanted ? 'Shut' : 'Open' })),
      ...[...this.#lamps].map(([id, on]) => ({ id, verb: on ? 'Turn off' : 'Turn on' })),
    ];
  }

  distance(id: string, who: Upright): number {
    const door = this.#doors.get(id);
    if (door) return door.distance(who);
    const at = this.objects.object(id).getWorldPosition(new Vector3());
    return at.y > who.high + 1 || at.y < who.low - 3 ? Infinity : Math.hypot(at.x - who.x, at.z - who.z) - who.radius;
  }
}

/** Whether a thing can move by itself: not while it carries the player's own object, or is carried by it. */
export function canWork(scene: Scene, node: SceneNode): boolean {
  const player = scene.player?.node;
  return !player || (!withDescendants(scene, node.id).has(player) && !withDescendants(scene, player).has(node.id));
}

// Cars

/** Units a second, gained in a second. */
const PULL = 9;
const FURTHEST_STEER = 34 * RAD;
const REVERSE = 0.4;
/** How firm the springs are, for a car of any weight. */
const SPRING = 70;
const TRAVEL = 0.25;
/** A car that has stood still for this many steps is parked, and costs nothing. */
const SETTLED = 40;

interface Wheel { object: Object3D; middle: Vector3; origin: Vector3; turned: Quaternion; radius: number; steers: boolean; spin: number; last: number; before: WheelPose; now: WheelPose }
interface WheelPose { drop: number; spin: number; steer: number }
interface Standing { position: Vector3; rotation: Quaternion }

export class Car {
  readonly body: RigidBody;
  readonly id: string;
  #vehicle: DynamicRayCastVehicleController;
  #object: Object3D;
  #wheels: Wheel[];
  #box: Box3;
  #start: Standing;
  #before: Standing;
  #now: Standing;
  #steer = 0;
  #still = 0;
  #driven = false;
  /** How far down the ground was when it parked. */
  #ground: number[] = [];
  #fresh = true;
  /** How far the wheels hang down under the car's own weight. */
  #hang: number;
  #heading = 0;
  #headingBefore = 0;

  constructor(private rapier: typeof RAPIER, private world: World, private step: number, gravity: number, private node: SceneNode, private kind: KindOf<'car'>, scene: Scene, stage: Objects, before?: Car) {
    this.id = node.id;
    const object = this.#object = stage.object(node.id);
    const wheels = kind.wheels.map((id) => {
      const wheel = stage.object(id);
      placeObject(wheel, { ...scene.nodes.find((n) => n.id === id)!, visible: wheel.visible }); // Measured before it has turned.
      return wheel;
    });
    object.updateWorldMatrix(true, true);
    const at = { position: object.getWorldPosition(new Vector3()), rotation: object.getWorldQuaternion(new Quaternion()) };
    const inside = new Matrix4().compose(at.position, at.rotation, new Vector3(1, 1, 1)).invert();
    const skip = new Set(kind.wheels);
    const rims = wheels.map((w) => boxOf(meshesOf(w, new Set()), inside));
    const box = boxOf(meshesOf(object, skip), inside);
    if (box.isEmpty()) for (const rim of rims) box.union(rim);
    if (box.isEmpty()) box.setFromCenterAndSize(new Vector3(0, 0.5, 0), new Vector3(1, 0.5, 2));
    this.#box = box;

    const middles = rims.map((rim, i) => (rim.isEmpty() ? wheels[i]!.getWorldPosition(new Vector3()).applyMatrix4(inside) : rim.getCenter(new Vector3())));
    const half = middles.reduce((sum, m) => sum + m.z, 0) / middles.length;
    this.#wheels = wheels.map((wheel, i) => {
      const size = rims[i]!.isEmpty() ? new Vector3(0, 0.6, 0.6) : rims[i]!.getSize(new Vector3());
      const pose = { drop: 0, spin: 0, steer: 0 };
      return {
        object: wheel, middle: middles[i]!, radius: Math.max(size.y, size.z, 0.1) / 2, steers: middles[i]!.z > half + 1e-3, spin: 0, last: 0,
        origin: wheel.getWorldPosition(new Vector3()).applyMatrix4(inside), turned: at.rotation.clone().invert().multiply(wheel.getWorldQuaternion(new Quaternion())), before: pose, now: pose,
      };
    });

    this.#start = { position: at.position.clone(), rotation: at.rotation.clone() };
    const carriesOn = before && sameStand(before.node, node);
    if (carriesOn) {
      this.#start = before.#start;
      at.position.copy(before.body.translation());
      at.rotation.copy(before.body.rotation());
    }
    this.#before = { position: at.position.clone(), rotation: at.rotation.clone() };
    this.#now = { position: at.position.clone(), rotation: at.rotation.clone() };
    this.#heading = this.#headingBefore = carriesOn ? before.#heading : headingOf(at.rotation);

    const size = box.getSize(new Vector3()), middle = box.getCenter(new Vector3());
    const mass = Math.max(size.x * size.y * size.z * 3, 1);
    this.body = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setTranslation(...at.position.toArray()).setRotation(at.rotation).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.6));
    world.createCollider(rapier.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2).setTranslation(...middle.toArray()).setFriction(0.3).setDensity(0), this.body);
    // Heavy at the bottom, so it leans in a bend rather than rolling over.
    const lowest = new Vector3(middle.x, Math.min(middle.y, middles.reduce((sum, m) => sum + m.y, 0) / middles.length), middle.z);
    this.body.setAdditionalMassProperties(mass, lowest, new Vector3(size.y ** 2 + size.z ** 2, size.x ** 2 + size.z ** 2, size.x ** 2 + size.y ** 2).multiplyScalar(mass / 12), { x: 0, y: 0, z: 0, w: 1 }, true);
    if (carriesOn) {
      this.body.setLinvel(before.body.linvel(), true);
      this.body.setAngvel(before.body.angvel(), true);
      this.#steer = before.#steer;
      if (before.parked) { this.body.setBodyType(rapier.RigidBodyType.Fixed, false); this.#ground = before.#ground; }
      this.#wheels.forEach((w) => {
        const old = before.#wheels.find((b) => b.object === w.object);
        if (old) Object.assign(w, { spin: old.spin, before: old.before, now: old.now });
      });
    }

    const vehicle = this.#vehicle = world.createVehicleController(this.body);
    vehicle.indexUpAxis = 1;
    vehicle.setIndexForwardAxis = 2;
    // Springs give this much under the car's own weight, so it stands as high as it was built.
    this.#hang = TRAVEL - gravity / (SPRING * this.#wheels.length);
    this.#wheels.forEach(({ middle: { x, y, z }, radius }, i) => {
      vehicle.addWheel({ x, y: y + this.#hang, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, TRAVEL, radius);
      vehicle.setWheelSuspensionStiffness(i, SPRING);
      vehicle.setWheelSuspensionCompression(i, 0.4 * 2 * Math.sqrt(SPRING));
      vehicle.setWheelSuspensionRelaxation(i, 0.6 * 2 * Math.sqrt(SPRING));
      vehicle.setWheelMaxSuspensionTravel(i, TRAVEL);
      vehicle.setWheelMaxSuspensionForce(i, mass * gravity * 4);
      vehicle.setWheelFrictionSlip(i, 2.2);
      vehicle.setWheelSideFrictionStiffness(i, 1);
    });
    this.show(1);
  }

  get parked(): boolean { return this.body.isFixed(); }
  /** Whether it still moves by itself. */
  get active(): boolean { return !this.parked; }
  get position(): Vector3 { return this.#now.position.clone(); }
  get rotation(): Quaternion { return this.#now.rotation.clone(); }
  /** Units a second, backwards below zero. */
  get speed(): number { return new Vector3().copy(this.body.linvel()).dot(this.#front()); }
  #front(): Vector3 { return new Vector3(0, 0, 1).applyQuaternion(this.rotation); }
  get lowestPoint(): number { return this.#now.position.y + Math.min(this.#box.min.y, ...this.#wheels.map((w) => w.middle.y - w.radius)); }

  /** One step, with whoever sits in it or by itself. */
  drive(controls: Controls | null): void {
    const { body } = this, vehicle = this.#vehicle;
    this.#driven = !!controls;
    this.#before = { position: this.#now.position.clone(), rotation: this.#now.rotation.clone() };
    this.#headingBefore = this.#heading;
    for (const w of this.#wheels) w.before = w.now;
    if (controls && this.parked) this.release();
    if (this.parked) { if (this.#groundMoved()) this.release(); else return; }

    const mass = body.mass(), { speed } = this;
    const ahead = controls?.ahead ?? 0;
    const against = Math.abs(speed) > 0.6 && ahead * speed < 0;
    const most = this.kind.topSpeed * (ahead < 0 ? REVERSE : 1);
    const push = against ? 0 : ahead * Math.min(1, Math.max(0, (most - Math.abs(speed)) / (most * 0.12)));
    // Slower steering at speed, or a tap would throw it round.
    const wanted = -(controls?.right ?? 0) * FURTHEST_STEER / (1 + Math.abs(speed) / 9);
    this.#steer += (wanted - this.#steer) * 0.16;
    const braking = !controls ? 12 : against ? 14 : ahead ? 0 : 3;
    this.#wheels.forEach(({ steers }, i) => {
      vehicle.setWheelEngineForce(i, (push * mass * PULL) / this.#wheels.length);
      vehicle.setWheelBrake(i, (braking * mass * this.step) / this.#wheels.length);
      vehicle.setWheelSteering(i, steers ? this.#steer : 0);
    });
    vehicle.updateVehicle(this.step, this.rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, (c) => c.parent()?.handle !== body.handle);
  }

  release(): void {
    this.#still = 0;
    if (this.parked) this.body.setBodyType(this.rapier.RigidBodyType.Dynamic, true);
  }

  /** How far down the ground is under each wheel. */
  #soundings(): number[] {
    const down = new Vector3(0, -1, 0).applyQuaternion(this.#now.rotation);
    return this.#wheels.map(({ middle, radius }) => this.world.castRay(
      new this.rapier.Ray(this.#inWorld(middle), down), radius * 2, true, this.rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, this.body,
    )?.timeOfImpact ?? radius * 2);
  }

  /** Whether what a parked car stands on has gone, or come up. */
  #groundMoved(): boolean {
    if (this.#fresh) return this.#fresh = false; // A new world has to take a step before anything can be found in it.
    const now = this.#soundings();
    return now.some((d, i) => Math.abs(d - this.#ground[i]!) > 0.03);
  }

  #inWorld(point: Vector3): Vector3 { return point.clone().applyQuaternion(this.#now.rotation).add(this.#now.position); }

  /** Reads where the step has taken it. */
  arrive(): void {
    if (!this.active) return;
    this.#now.position.copy(this.body.translation());
    this.#now.rotation.copy(this.body.rotation());
    this.#heading += turn(this.#heading, headingOf(this.#now.rotation)) * 0.07;
    this.#wheels.forEach((w, i) => {
      const spun = this.#vehicle.wheelRotation(i) ?? 0;
      w.spin += spun - w.last;
      w.last = spun;
      w.now = { drop: (this.#vehicle.wheelSuspensionLength(i) ?? this.#hang) - this.#hang, spin: w.spin, steer: w.steers ? this.#steer : 0 };
    });
    // Measured by where it is: the springs push against gravity in every step, so its speed is never nought.
    const slow = this.#now.position.distanceTo(this.#before.position) < 0.0006 && this.#now.rotation.angleTo(this.#before.rotation) < 0.002;
    this.#still = !this.#driven && slow && this.#wheels.some((_, i) => this.#vehicle.wheelIsInContact(i)) ? this.#still + 1 : 0;
    if (this.#still > SETTLED) { this.#ground = this.#soundings(); this.body.setBodyType(this.rapier.RigidBodyType.Fixed, false); }
  }

  show(share: number): void {
    const { position, rotation } = this.#between(share);
    place(this.#object, position, rotation);
    this.#object.updateWorldMatrix(false, false);
    for (const w of this.#wheels) {
      const mix = (key: keyof WheelPose) => w.before[key] + (w.now[key] - w.before[key]) * share;
      const by = new Quaternion().setFromAxisAngle(UP, mix('steer')).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), mix('spin')));
      const at = w.origin.clone().sub(w.middle).applyQuaternion(by).add(w.middle);
      at.y -= mix('drop');
      place(w.object, at.applyQuaternion(rotation).add(position), rotation.clone().multiply(by).multiply(w.turned));
    }
  }

  #between(share: number): Standing {
    return {
      position: new Vector3().lerpVectors(this.#before.position, this.#now.position, share),
      rotation: new Quaternion().slerpQuaternions(this.#before.rotation, this.#now.rotation, share),
    };
  }

  /** A view from behind it, which comes round slowly as it turns. */
  view(share: number): { position: Vector3; target: Vector3 } {
    const heading = this.#headingBefore + turn(this.#headingBefore, this.#heading) * share;
    const size = this.#box.getSize(new Vector3());
    const middle = this.#box.getCenter(new Vector3()).add(this.#between(share).position);
    const away = Math.max(size.z, size.x) * 1.3 + 3;
    const front = new Vector3(Math.sin(heading), 0, Math.cos(heading));
    return { target: middle.clone().addScaledVector(front, 1), position: middle.addScaledVector(front, -away).setY(middle.y + away * 0.42) };
  }

  /** Its outline a little wider, for noticing what it touches. */
  outline(margin: number): { shape: InstanceType<typeof RAPIER.Cuboid>; position: Vector3; rotation: Quaternion } {
    const size = this.#box.getSize(new Vector3()).divideScalar(2).addScalar(margin);
    return { shape: new this.rapier.Cuboid(size.x, size.y, size.z), position: this.#inWorld(this.#box.getCenter(new Vector3())), rotation: this.rotation };
  }

  /** The room it takes up, as three upright posts along its length. */
  posts(): Upright[] {
    const { min, max } = this.#box, radius = (max.x - min.x) / 2;
    const ends = Math.max((max.z - min.z) / 2 - radius, 0), middle = this.#box.getCenter(new Vector3());
    return [-ends, 0, ends].map((z) => {
      const at = this.#inWorld(new Vector3(middle.x, 0, middle.z + z));
      return { x: at.x, z: at.z, radius, low: at.y, high: at.y + max.y };
    });
  }

  distance({ x, z, radius, low, high }: Upright): number {
    const at = new Vector3(x, (low + high) / 2, z).sub(this.#now.position).applyQuaternion(this.rotation.invert());
    return Math.max(0, this.#box.distanceToPoint(at) - Math.max(radius, 0));
  }

  /** Places to step out to for someone of this size, the best one first. The last is on top of it. */
  exits(radius: number, height: number): Vector3[] {
    const { min, max } = this.#box, gap = radius + 0.15;
    const middle = this.#box.getCenter(new Vector3());
    const ground = Math.min(...this.#wheels.map((w) => w.middle.y - w.radius));
    const y = ground + height / 2 + 0.05;
    return [
      ...[0, 0.7, -0.7].flatMap((z) => [new Vector3(max.x + gap, y, middle.z + z), new Vector3(min.x - gap, y, middle.z + z)]),
      new Vector3(middle.x, y, min.z - gap), new Vector3(middle.x, y, max.z + gap), new Vector3(middle.x, max.y + height / 2 + 0.05, middle.z),
    ].map((p) => p.applyAxisAngle(UP, headingOf(this.#now.rotation)).add(this.#now.position));
  }

  /** Puts a car that lies on its side or its roof back on its wheels. */
  right(): void {
    if (new Vector3(0, 1, 0).applyQuaternion(this.#now.rotation).y > 0.5) return;
    this.#moveTo({ position: this.position.setY(this.#now.position.y + 0.6), rotation: new Quaternion().setFromAxisAngle(UP, headingOf(this.#now.rotation)) });
  }

  goBack(): void { this.#moveTo(this.#start); this.#heading = this.#headingBefore = headingOf(this.#start.rotation); }

  #moveTo({ position, rotation }: Standing): void {
    this.release();
    this.body.setTranslation(position, true);
    this.body.setRotation(rotation, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.#now = { position: position.clone(), rotation: rotation.clone() };
    this.#before = { position: position.clone(), rotation: rotation.clone() };
  }

  /** Stands wherever its author holds it. */
  hold(): void {
    this.#object.updateWorldMatrix(true, false);
    this.#moveTo({ position: this.#object.getWorldPosition(new Vector3()), rotation: this.#object.getWorldQuaternion(new Quaternion()) });
  }
}

/** Which way something faces, seen from above. */
function headingOf(rotation: Quaternion): number {
  const front = new Vector3(0, 0, 1).applyQuaternion(rotation);
  return Math.atan2(front.x, front.z);
}
