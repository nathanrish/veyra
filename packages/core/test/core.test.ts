import { describe, expect, it, test } from 'vitest';
import { parseScene, Playback, sampleTrack, SceneError, type Track } from '../src/index.ts';

const base = () => ({
  formatVersion: 1,
  assets: [{ id: 'a1', file: 'assets/robot.glb' }],
  nodes: [{ id: 'n1', name: 'Robot', asset: 'a1', parent: null }, { id: 'box', shape: { type: 'box' } }],
  timelines: [{
    id: 't1', duration: 2,
    tracks: [{ node: 'n1', property: 'position.y', keys: [{ t: 0, v: 0, ease: 'inOut' }, { t: 2, v: 1 }] }],
  }],
  interactions: [{ when: { event: 'click', node: 'n1' }, do: [{ action: 'play', timeline: 't1' }] }],
}) as any;

const problemsOf = (change: (s: any) => void): string => {
  const scene = base();
  change(scene);
  try { parseScene(scene); } catch (e) {
    if (e instanceof SceneError) return e.problems.join('\n');
    throw e;
  }
  return '';
};

describe('parseScene', () => {
  it('P7-14 a scene made before materials opens as matt plastic', () => {
    const scene = parseScene({ ...base(), nodes: [{ id: 'old', shape: { type: 'box', color: '#ff0000' } }], timelines: [], interactions: [] });
    expect(scene.nodes[0]!.shape).toEqual({ type: 'box', color: '#ff0000', opacity: 1, roughness: 0.55, metalness: 0, glow: 0 });
  });
  it('reads the example from the baseline document and fills in defaults', () => {
    const scene = parseScene(base());
    expect(scene.nodes[0]).toMatchObject({ position: [0, 0, 0], scale: [1, 1, 1], visible: true });
    expect(scene.camera.fov).toBe(40);
  });

  test.each<[string, (s: any) => void, RegExp]>([
    ['a newer format', (s) => { s.formatVersion = 2; }, /version 2.*Update Veyra/],
    ['a missing format version', (s) => { delete s.formatVersion; }, /formatVersion/],
    ['an unknown field', (s) => { s.nodes[0].onClick = 'alert(1)'; }, /nodes\.0/],
    ['an unknown action', (s) => { s.interactions[0].do = [{ action: 'eval', code: '1' }]; }, /interactions\.0/],
    ['a script link', (s) => { s.interactions[0].do = [{ action: 'openLink', url: 'javascript:alert(1)' }]; }, /https/],
    ['a plain http link', (s) => { s.interactions[0].do = [{ action: 'openLink', url: 'http://a.test' }]; }, /https/],
    ['a model on another site', (s) => { s.assets[0].file = 'https://a.test/x.glb'; }, /relative path/],
    ['a model on another host without a scheme', (s) => { s.assets[0].file = '//a.test/x.glb'; }, /relative path/],
    ['a model outside the folder', (s) => { s.assets[0].file = '../x.glb'; }, /relative path/],
    ['an encoded path outside the folder', (s) => { s.assets[0].file = '%2e%2e/x.glb'; }, /relative path/],
    ['a missing asset', (s) => { s.nodes[0].asset = 'zz'; }, /missing asset "zz"/],
    ['a missing parent', (s) => { s.nodes[0].parent = 'zz'; }, /missing parent/],
    ['a parent loop', (s) => { s.nodes[0].parent = 'box'; s.nodes[1].parent = 'n1'; }, /inside itself/],
    ['a repeated id', (s) => { s.nodes[1].id = 'n1'; }, /used twice/],
    ['a missing timeline', (s) => { s.interactions[0].do[0].timeline = 'zz'; }, /missing timeline/],
    ['colour on a model', (s) => { s.timelines[0].tracks[0].property = 'color'; }, /shapes only/],
    ['a number where a colour belongs', (s) => { Object.assign(s.timelines[0].tracks[0], { node: 'box', property: 'color' }); }, /needs a colour/],
    ['keys out of order', (s) => { s.timelines[0].tracks[0].keys.reverse(); }, /time order/],
    ['a key after the end', (s) => { s.timelines[0].duration = 1; }, /after the end/],
    ['a camera move on a node', (s) => { s.timelines[0].tracks[0].property = 'fov'; }, /only the camera/],
    ['a number that is not finite', (s) => { s.nodes[0].position = [0, Infinity, 0]; }, /position/],
    ['too many nodes', (s) => { s.nodes = Array.from({ length: 2001 }, (_, i) => ({ id: `n${i}`, shape: { type: 'box' } })); s.timelines = []; s.interactions = []; }, /nodes/],
    ['too many assets', (s) => { s.assets = Array.from({ length: 65 }, (_, i) => ({ id: `a${i}`, file: 'assets/x.glb' })); s.nodes = [{ id: 'n1', shape: { type: 'box' } }]; s.timelines = []; s.interactions = []; }, /assets/],
    ['too many timelines', (s) => { s.timelines = Array.from({ length: 201 }, (_, i) => ({ id: `t${i}`, duration: 1, tracks: [{ node: 'n1', property: 'position.y', keys: [{ t: 0, v: 0 }] }] })); s.interactions = []; }, /timelines/],
    ['too many interactions', (s) => { s.interactions = Array.from({ length: 201 }, () => ({ when: { event: 'load' }, do: [{ action: 'play', timeline: 't1' }] })); }, /interactions/],
    ['a name that is too long', (s) => { s.name = 'x'.repeat(121); }, /name/],
    ['a node name that is too long', (s) => { s.nodes[0].name = 'x'.repeat(121); }, /nodes\.0\.name/],
    ['a timeline that lasts too long', (s) => { s.timelines[0].duration = 3601; }, /duration/],
    ['a light that is too strong', (s) => { s.nodes[1] = { id: 'box', light: { type: 'sun', intensity: 51 } }; s.timelines[0].tracks[0].node = 'n1'; }, /intensity/],
  ])('refuses %s', (_name, change, message) => {
    expect(problemsOf(change)).toMatch(message);
  });

  it.each([null, 7, 'x', []])('refuses %j without crashing', (input) => {
    expect(() => parseScene(input)).toThrow(SceneError);
  });
});

const track = (keys: Track['keys'], property: Track['property'] = 'position.x'): Track => ({ node: 'n1', property, keys });

describe('sampleTrack', () => {
  it('holds before the first key and after the last', () => {
    const t = track([{ t: 1, v: 5, ease: 'linear' }, { t: 2, v: 9, ease: 'linear' }]);
    expect([0, 1, 1.5, 2, 3].map((x) => sampleTrack(t, x))).toEqual([5, 5, 7, 9, 9]);
  });
  it.each(['linear', 'in', 'out', 'inOut'] as const)('%s starts and ends on its keys', (ease) => {
    const t = track([{ t: 0, v: 0, ease }, { t: 1, v: 1, ease }]);
    expect(sampleTrack(t, 1e-9)).toBeCloseTo(0, 5);
    expect(sampleTrack(t, 1 - 1e-9)).toBeCloseTo(1, 5);
  });
  it('jumps at the next key when holding', () => {
    const t = track([{ t: 0, v: 0, ease: 'hold' }, { t: 1, v: 1, ease: 'linear' }]);
    expect([0.99, 1].map((x) => sampleTrack(t, x))).toEqual([0, 1]);
  });
  it('mixes colours', () => {
    const t = track([{ t: 0, v: '#000000', ease: 'linear' }, { t: 1, v: '#ff8000', ease: 'linear' }], 'color');
    expect(sampleTrack(t, 0.5)).toBe('#804000');
  });
});

describe('Playback', () => {
  const setup = (change: (s: any) => void = () => {}) => {
    const s = base();
    s.timelines[0].tracks[0].keys[0].ease = 'linear';
    change(s);
    const values: Record<string, number | string> = {};
    return { values, playback: new Playback(parseScene(s), (t, v) => { values[t.property] = v; }) };
  };

  it('plays, stops exactly at the end and starts over', () => {
    const { playback, values } = setup();
    playback.play('t1');
    playback.advance(1);
    expect(values['position.y']).toBe(0.5);
    playback.advance(5);
    expect(values['position.y']).toBe(1);
    expect(playback.active).toBe(false);
    playback.play('t1');
    playback.advance(0.5);
    expect(values['position.y']).toBe(0.25);
  });
  it('resumes from where it was paused', () => {
    const { playback } = setup();
    playback.play('t1'); playback.advance(1); playback.pause('t1'); playback.advance(1);
    expect(playback.timeOf('t1')).toBe(1);
    playback.play('t1'); playback.advance(0.5);
    expect(playback.timeOf('t1')).toBe(1.5);
  });
  it('loops without losing time', () => {
    const { playback } = setup((s) => { s.timelines[0].loop = true; });
    playback.play('t1'); playback.advance(2.5);
    expect(playback.timeOf('t1')).toBe(0.5);
    expect(playback.active).toBe(true);
  });
  it('lets the timeline started last win', () => {
    const { playback, values } = setup((s) => {
      s.timelines.push({ id: 't2', duration: 1, tracks: [{ node: 'n1', property: 'position.y', keys: [{ t: 0, v: 9 }] }] });
    });
    playback.play('t2'); playback.play('t1'); playback.advance(0.5);
    expect(values['position.y']).toBe(0.25);
  });
});
