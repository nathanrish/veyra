import RAPIER, { type Collider, type ColliderDesc, type RigidBody, type World } from '@dimforge/rapier3d-compat';
import { Box3, Matrix4, Mesh, Object3D, Quaternion, Vector3, type BufferGeometry } from 'three';
import type { Scene, SceneNode } from '@veyra/core';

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
const UP = new Vector3(0, 1, 0);
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
/** The upward part of the direction a slope of 50 degrees faces. Anything steeper is a wall. */
const STEEPEST = Math.cos((50 * Math.PI) / 180);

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
interface Pose { position: Vector3; rotation: Quaternion }

export interface Happened { touched: string[]; fell: boolean }

export const startPhysics = (): Promise<void> => RAPIER.init();

export class Physics {
  #world: World;
  #things: Thing[] = [];
  #falling: Falling[] = [];
  #nodeOf = new Map<number, string>();
  #hero: Hero | null = null;
  #bottom: number;

  /** With an earlier world, carries on in its place after the scene has changed. */
  constructor(scene: Scene, stage: Stage, before?: Physics) {
    this.#world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.#world.timestep = STEP;
    const roles = new Set(scene.nodes.filter((n) => n.body || n.id === scene.player?.node).map((n) => n.id));
    for (const n of scene.nodes) stage.object(n.id).updateWorldMatrix(true, false);
    // Something the player can touch needs an outline, even when nobody gave it a part in the game.
    const touchable = new Set(scene.interactions.flatMap(({ when }) => (when.event === 'touch' ? [when.node] : [])));
    let lowest = Infinity;
    const insidePlayer = (id: string | null): boolean => !!id
      && (id === scene.player?.node || insidePlayer(scene.nodes.find((n) => n.id === id)?.parent ?? null));
    for (const node of scene.nodes) {
      const role = node.body ?? (touchable.has(node.id) ? 'zone' : null);
      if (!role || insidePlayer(node.id)) continue;
      const object = stage.object(node.id);
      const meshes = meshesOf(object, roles);
      const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
      object.matrixWorld.decompose(position, rotation, scale);
      const outline = outlineOf(node, role, object, meshes, scale);
      if (!outline) continue;
      lowest = Math.min(lowest, worldBox(meshes).min.y);
      const desc = role === 'falling' ? RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(0.8).setLinearDamping(0.05) : RAPIER.RigidBodyDesc.fixed();
      const body = this.#world.createRigidBody(desc.setTranslation(position.x, position.y, position.z).setRotation(rotation));
      const collider = this.#world.createCollider(outline.setSensor(role === 'zone').setFriction(0.7), body);
      this.#nodeOf.set(collider.handle, node.id);
      const thing = { node, object, body, collider, matrix: object.matrixWorld.clone() };
      if (role === 'falling') {
        this.#falling.push({ ...thing, before: { position, rotation }, now: { position: position.clone(), rotation: rotation.clone() } });
      } else this.#things.push(thing);
    }
    if (scene.player) {
      this.#hero = new Hero(this.#world, scene.player, stage, roles, before ? before.#hero : null);
      lowest = Math.min(lowest, this.#hero.feet);
    }
    this.#bottom = lowest - FALL_DEPTH;
    this.#syncVisible();
  }

  /** Whether anything still moves by itself, so drawing can stop when nothing does. */
  get active(): boolean {
    return this.#hero !== null || this.#falling.some(({ body }) => body.isEnabled() && !body.isSleeping())
      || [...this.#things, ...this.#falling].some((thing) => this.#changed(thing));
  }

  /** Whether something was hidden or shown since the last step. What fell out of the world stays out. */
  #changed({ object, body, collider }: Thing): boolean { return body.isEnabled() && collider.isEnabled() !== isSeen(object); }

  step(controls: Controls): Happened {
    this.#syncVisible();
    this.#syncMoved();
    for (const f of this.#falling) {
      f.before.position.copy(f.now.position);
      f.before.rotation.copy(f.now.rotation);
    }
    this.#hero?.move(controls);
    this.#world.step();
    for (const { body, now } of this.#falling) {
      now.position.copy(body.translation());
      now.rotation.copy(body.rotation());
      if (now.position.y < this.#bottom) body.setEnabled(false);
    }
    if (!this.#hero) return { touched: [], fell: false };
    const fell = this.#hero.position.y < this.#bottom;
    if (fell) this.#hero.goBack();
    return { touched: this.#hero.arrivedAt(this.#nodeOf), fell };
  }

  /** Moves the picture to a moment between the last two steps, from 0 to 1. */
  show(share: number): void {
    const position = new Vector3(), rotation = new Quaternion();
    for (const { object, before, now } of this.#falling) {
      place(object, position.lerpVectors(before.position, now.position, share), rotation.slerpQuaternions(before.rotation, now.rotation, share));
    }
    this.#hero?.show(share);
  }

  dispose(): void { this.#world.free(); }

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

/** The player: a capsule around the object, moved by the controls rather than by forces. */
class Hero {
  position: Vector3;
  #before: Vector3;
  #start: Vector3;
  #body: RigidBody;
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
  #touching = new Set<string>();

  #cameraAt: Vector3;
  #cameraBefore: Vector3;
  #cameraRest: Vector3;
  #targetRest: Vector3;

  constructor(private world: World, private player: NonNullable<Scene['player']>, private stage: Stage, roles: ReadonlySet<string>, before: Hero | null = null) {
    this.#object = stage.object(player.node);
    const box = worldBox(meshesOf(this.#object, roles));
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

    this.#body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...this.position.toArray()));
    world.createCollider(RAPIER.ColliderDesc.capsule(this.#half, this.#radius), this.#body);
    this.#capsule = new RAPIER.Capsule(this.#half, this.#radius);

    this.#cameraAt = this.#start.clone();
    this.#cameraBefore = this.#start.clone();
    this.#cameraRest = stage.own.position.clone();
    this.#targetRest = stage.own.target.clone();
    if (!before) return;
    this.#start = before.#start;
    this.#cameraRest = before.#cameraRest;
    this.#targetRest = before.#targetRest;
    this.#cameraAt = before.#cameraAt;
    this.#cameraBefore = before.#cameraBefore;
    this.#touching = before.#touching;
  }

  get feet(): number { return this.position.y - this.#half - this.#radius; }

  move({ right, ahead, jump }: Controls): void {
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
    this.#body.setNextKinematicTranslation(this.position);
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
    }, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, this.#body);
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
    this.#body.setTranslation(this.#start, true);
    this.#run.set(0, 0, 0);
    this.#rise = 0;
  }

  /** What the player has started touching. Leaving takes a wider gap than arriving, or a wobble would count twice. */
  arrivedAt(nodeOf: ReadonlyMap<number, string>): string[] {
    const near = (margin: number) => {
      const found = new Set<string>();
      this.world.intersectionsWithShape(
        this.position, UPRIGHT, new RAPIER.Capsule(this.#half, this.#radius * (1 + margin)),
        (c) => { const id = nodeOf.get(c.handle); if (id && c.isEnabled()) found.add(id); return true; },
        undefined, undefined, undefined, this.#body,
      );
      return found;
    };
    const arrived = [...near(0.08)].filter((id) => !this.#touching.has(id));
    const still = near(0.3);
    this.#touching = new Set([...this.#touching].filter((id) => still.has(id)).concat(arrived));
    return arrived;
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

/** The shorter way round from one heading to another. */
const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

function isSeen(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** Puts an object at a place in the world, whatever it is inside. */
function place(object: Object3D, position: Vector3, rotation: Quaternion): void {
  const parent = object.parent!;
  parent.updateWorldMatrix(true, false);
  object.position.copy(parent.worldToLocal(position.clone()));
  object.quaternion.copy(parent.getWorldQuaternion(new Quaternion()).invert().multiply(rotation));
}

/** Everything drawn as part of an object, leaving out contents with a part of their own. */
function meshesOf(root: Object3D, roles: ReadonlySet<string>): Mesh[] {
  const found: Mesh[] = [];
  const visit = (o: Object3D) => {
    if (o instanceof Mesh) found.push(o);
    for (const child of o.children) if (!roles.has(child.userData.veyraId as string)) visit(child);
  };
  root.updateWorldMatrix(true, true);
  visit(root);
  return found;
}

/** A mesh's corners in the world, as it is posed now. */
function cornersOf(mesh: Mesh): Float32Array {
  const count = (mesh.geometry as BufferGeometry).getAttribute('position').count;
  const corners = new Float32Array(count * 3);
  const corner = new Vector3();
  for (let i = 0; i < count; i++) mesh.getVertexPosition(i, corner).applyMatrix4(mesh.matrixWorld).toArray(corners, i * 3);
  return corners;
}

function worldBox(meshes: Mesh[]): Box3 {
  const box = new Box3();
  for (const mesh of meshes) box.union(new Box3().setFromArray(cornersOf(mesh)));
  return box;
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
    const hull = ColliderDesc.convexHull(parts[0]!.corners);
    if (hull) return hull; // Something flat has none, and gets a thin box.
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
