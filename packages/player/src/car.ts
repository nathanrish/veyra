import type RAPIER from '@dimforge/rapier3d-compat';
import type { DynamicRayCastVehicleController, RigidBody, World } from '@dimforge/rapier3d-compat';
import { Box3, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { sameStand, type Scene, type SceneNode } from '@veyra/core';
import type { Controls } from './physics.ts';
import { boxOf, meshesOf, PAST_SHARDS, place, turn, UP } from './space.ts';
import { placeObject } from './view.ts';
import type { KindOf, Objects, Upright } from './working.ts';

const RAD = Math.PI / 180;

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
    world.createCollider(rapier.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2).setTranslation(...middle.toArray()).setFriction(0.3).setDensity(0).setCollisionGroups(PAST_SHARDS), this.body);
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
    vehicle.updateVehicle(this.step, this.rapier.QueryFilterFlags.EXCLUDE_SENSORS, PAST_SHARDS, (c) => c.parent()?.handle !== body.handle);
  }

  release(): void {
    this.#still = 0;
    if (this.parked) this.body.setBodyType(this.rapier.RigidBodyType.Dynamic, true);
  }

  /** How far down the ground is under each wheel. */
  #soundings(): number[] {
    const down = new Vector3(0, -1, 0).applyQuaternion(this.#now.rotation);
    return this.#wheels.map(({ middle, radius }) => this.world.castRay(
      new this.rapier.Ray(this.#inWorld(middle), down), radius * 2, true, this.rapier.QueryFilterFlags.EXCLUDE_SENSORS, PAST_SHARDS, undefined, this.body,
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
