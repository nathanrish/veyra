import { BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader } from '/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { FilesetResolver, PoseLandmarker } from '/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs';
import { MOVES, strike } from './moves.js';
import { anyPose, between, numbers } from './random.js';

const WIDTH = 640, HEIGHT = 480, FPS = 15;
const renderer = new WebGLRenderer({ preserveDrawingBuffer: true });
renderer.setSize(WIDTH, HEIGHT);
renderer.shadowMap.enabled = !location.search.includes('plain'); // Practice needs many pictures more than it needs shadows.
document.body.append(renderer.domElement);
const scene = new Scene(), camera = new PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 30), sun = new DirectionalLight(0xffffff, 2);
scene.background = new Color(0x9a9a94);
sun.castShadow = true;
scene.add(new HemisphereLight(0xfff4e6, 0x6b6258, 1.6), sun);
for (const [size, at, color] of [
  [[8, 0.1, 8], [0, -0.05, 0], 0x8d6e53], [[8, 3, 0.1], [0, 1.5, -2.6], 0xcfc8ba], [[1.2, 1.9, 0.4], [2, 0.95, -2.3], 0x5c4433],
  [[1.8, 0.8, 0.8], [-2, 0.4, -2], 0x46565c], [[0.9, 0.7, 0.05], [-0.6, 1.7, -2.5], 0x3c5f78],
]) {
  const thing = new Mesh(new BoxGeometry(...size), new MeshStandardMaterial({ color, roughness: 0.9 }));
  thing.position.set(...at);
  thing.receiveShadow = thing.castShadow = true;
  scene.add(thing);
}
const loader = new GLTFLoader(), files = await FilesetResolver.forVisionTasks('/node_modules/@mediapipe/tasks-vision/wasm');

async function figure(name) {
  const { scene: model } = await loader.loadAsync(`/figures/${name}.glb`), bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; } });
  scene.add(model);
  const height = bones.mixamorigHips.position.y;
  return { pose(p) { bones.mixamorigHips.position.y = height; strike(bones, p); renderer.render(scene, camera); }, bones, leave() { scene.remove(model); } };
}

const short = (all) => all.map((x) => Number(x.toFixed(4)));
/** Where every joint is, and how what does not bend is turned, as the camera sees it. */
function truth({ bones }) {
  const joints = {}, turns = {}, back = camera.getWorldQuaternion(new Quaternion()).invert();
  for (const name in bones) if (!/Hand[A-Z]/.test(name)) joints[name.slice(9)] = short(bones[name].getWorldPosition(new Vector3()).applyMatrix4(camera.matrixWorldInverse).toArray());
  for (const name of ['Hips', 'Spine2', 'Head']) turns[name] = short(back.clone().multiply(bones[`mixamorig${name}`].getWorldQuaternion(new Quaternion())).toArray());
  return { truth: joints, turn: turns };
}
/** Films so many seconds, with what the pose model sees beside what is true. */
async function film(who, seconds, poseAt) {
  const finder = await PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: '/apps/editor/public/acting/pose.task', delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1 });
  const points = (list) => list?.map((p) => short([p.x, p.y, p.z, p.visibility])), frames = [];
  for (let i = 0; i < seconds * FPS; i++) {
    who.pose(poseAt(i / FPS));
    const { landmarks, worldLandmarks } = finder.detectForVideo(renderer.domElement, (i * 1000) / FPS + 1);
    frames.push({ t: i / FPS, ...truth(who), image: points(landmarks[0]), world: points(worldLandmarks[0]) });
  }
  finder.close();
  who.leave();
  return { fov: camera.fov, aspect: WIDTH / HEIGHT, frames };
}

const inFront = () => {
  camera.position.set(0, 1.1, 2.9);
  camera.lookAt(0, 0.95, 0);
  camera.updateMatrixWorld();
  sun.position.set(2, 4, 3);
};
window.moves = Object.keys(MOVES);
window.move = async (name, who) => { inFront(); return film(await figure(who), MOVES[name][0], MOVES[name][1]); };

/** One clip of random movement: another body, room and webcam each time. */
window.practice = async (seed, seconds) => {
  const random = numbers(seed), from = (a, b) => a + (b - a) * random();
  camera.fov = from(42, 66);
  camera.updateProjectionMatrix();
  camera.position.set(from(-0.4, 0.4), from(0.5, 1.7), (1.25 / Math.tan((camera.fov / 2) * (Math.PI / 180))) * from(0.95, 1.5));
  camera.lookAt(from(-0.2, 0.2), from(0.8, 1.1), 0);
  camera.rotateZ(from(-0.05, 0.05));
  camera.updateMatrixWorld();
  sun.position.set(from(-4, 4), from(2, 5), from(0.5, 4));
  sun.intensity = from(0.6, 2.6);
  scene.background.setHSL(random(), 0.2, from(0.2, 0.8));
  let facing = from(-0.5, 0.5), a = anyPose(random, facing), b = anyPose(random, facing), start = 0, end = from(0.35, 1.3), rest = 0;
  return film(await figure(seed % 12), seconds, (t) => {
    if (t > end + rest) {
      if (random() < 0.12) facing += from(-3, 3);
      [a, b] = [b, anyPose(random, facing)];
      start = end + rest;
      end = start + from(0.35, 1.3);
      rest = random() < 0.4 ? from(0.1, 0.6) : 0;
    }
    return between(a, b, Math.min(1, (t - start) / (end - start)));
  });
};

/** For the film in the browser tests: shows one picture. */
let actor;
window.show = async (name, t) => { inFront(); actor ??= await figure('man'); actor.pose(MOVES[name][1](t)); };
window.ready = true;
