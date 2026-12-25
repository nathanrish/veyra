// Holds one running engine. Blender starts once and then waits for calls. start.js puts this file behind
// the build's own script, so createBlenderModule is there already.
//
// in:  { id, call: 'start', glue, wasm, data, scripts }  then any of the calls below
// out: { id, answer } or { id, error }, and { stopped } if the engine ends by itself

const recent = [];
let blender;

const print = (line) => {
  recent.push(line);
  if (recent.length > 40) recent.shift();
};

const start = ({ glue, wasm, data, scripts }) =>
  new Promise((ready, fail) => {
    const stop = (reason) => {
      const message = `The engine stopped: ${reason?.stack ?? reason}\n${recent.join('\n')}`;
      fail(new Error(message));
      self.postMessage({ stopped: message });
    };
    createBlenderModule({
      arguments: ['--background', '--factory-startup', '--python', '/veyra/start.py'],
      mainScriptUrlOrBlob: new Blob([glue], { type: 'text/javascript' }),
      instantiateWasm: (imports, done) => {
        WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm), stop);
        return {};
      },
      getPreloadedPackage: () => data,
      print: (line) => (line === 'VEYRA READY' ? listening().then(ready, stop) : print(line)),
      printErr: print,
      onAbort: stop,
      preRun: [
        (module) => {
          blender = module;
          module.ENV.BLENDER_SYSTEM_RESOURCES = '/5.3';
          module.ENV.HOME = '/tmp';
          // Keeps Blender alive after the start script. Calls run between two of these.
          module.ENV.BLENDER_WASM_POLL = 'pass';
          module.FS.mkdir('/veyra');
          for (const [name, text] of Object.entries(scripts)) module.FS.writeFile(`/veyra/${name}`, text);
          module.FS.writeFile(
            '/veyra/start.py',
            'import sys\nsys.path.insert(0, "/veyra")\nimport engine_session\nprint("VEYRA READY", flush=True)\n',
          );
        },
      ],
    }).catch(stop);
  });

/**
 * Waits for a first answer. The start script ends a moment before Blender takes calls, and a call
 * that comes in between is lost without a word. On a busy computer that moment is long enough.
 */
const listening = async () => {
  for (let heard = false; !heard; ) {
    const pause = new Promise((done) => setTimeout(done, 50, false));
    heard = await Promise.race([blender.bwRun('result = True').then(() => true), pause]);
  }
};

const run = async (source) => {
  const answer = JSON.parse(await blender.bwRun(source));
  if (answer.error) throw Object.assign(new Error(answer.error), { trace: answer.trace });
  return answer.result;
};

/** What changed in the shapes since the versions that the page has, and which shapes there are. */
const look = async (versions) => {
  const { all, touched } = JSON.parse(await blender.bwTouched());
  const shapes = {};
  for (const name of touched) {
    const changes = await blender.bwChanges(name, versions[name] ?? 0);
    if (!changes) continue;
    // These arrays are Blender's memory and only last until the next call.
    for (const key of ['places', 'positions', 'normals', 'uvs']) if (changes[key]) changes[key] = changes[key].slice();
    shapes[name] = changes;
  }
  return { all, shapes };
};

/** Text for a Python script. JSON writes strings in a way that Python reads the same. */
const quoted = (value) => JSON.stringify(JSON.stringify(value));
const ask = (name, input) => run(`import shape_work\nresult = shape_work.call("${name}", ${quoted(input)})`);

/** The arrays that shape_work.py has written, each with memory of its own. */
const arrays = (list) => {
  const { buffer, byteOffset } = blender.FS.readFile('/veyra/out.bin');
  const found = {};
  let at = byteOffset;
  for (const [name, kind, length] of list) {
    found[name] = new (kind === 'f' ? Float32Array : Int32Array)(buffer.slice(at, at + length * 4));
    at += length * 4;
  }
  return found;
};

/** What the studio uses. The calls below them are for whole scenes. */
const shaping = {
  /** One of the calls of shape_work.py. With `look`, the shape it leads to comes along, so a step costs one trip. */
  shape: async ({ name, input, file, look }) => {
    if (file) blender.FS.writeFile('/veyra/source.blend', file);
    const answer = await ask(name, input);
    if (name === 'look' && answer.arrays) answer.arrays = arrays(answer.arrays);
    if (look && !answer.cannot && !answer.lost && !answer.over && !answer.unknown) {
      const { looks, arrays: list } = await ask('look', { key: look });
      Object.assign(answer, { looks, arrays: arrays(list) });
    }
    if (name === 'save') answer.file = blender.FS.readFile('/veyra/source.blend').slice();
    return answer;
  },
};

const calls = {
  start,
  ...shaping,
  /** Runs an edit and looks at once, so an edit costs one trip. */
  edit: async ({ source, versions }) => ({ result: await run(source), ...(await look(versions)) }),
  open: async ({ file }) => {
    blender.FS.writeFile('/veyra/open.blend', file);
    await run('bpy.ops.wm.open_mainfile(filepath="/veyra/open.blend", load_ui=False)');
    return look({});
  },
  save: async () => {
    await run('bpy.ops.wm.save_as_mainfile(filepath="/veyra/save.blend", check_existing=False, copy=True, compress=True)');
    const file = blender.FS.readFile('/veyra/save.blend');
    blender.FS.unlink('/veyra/save.blend');
    return file;
  },
  whole: ({ name }) => {
    const mesh = blender.bwMesh(name);
    return { ...mesh, positions: mesh.positions.slice(), normals: mesh.normals.slice(), uvs: mesh.uvs?.slice() };
  },
  faceAt: ({ name, place }) => blender.bwFaceAt(name, place),
};

const buffers = (answer) =>
  answer instanceof Uint8Array
    ? [answer.buffer]
    : [
        ...(answer?.file ? [answer.file.buffer] : []),
        ...Object.values(answer?.arrays ?? {}).map((array) => array.buffer),
        ...Object.values(answer?.shapes ?? {}).flatMap((shape) =>
          ['places', 'positions', 'normals', 'uvs'].filter((key) => shape[key]).map((key) => shape[key].buffer),
        ),
      ];

self.onmessage = async ({ data: { id, call, ...input } }) => {
  try {
    const answer = await calls[call](input);
    self.postMessage({ id, answer }, buffers(answer));
  } catch (problem) {
    self.postMessage({ id, error: { message: problem?.message ?? String(problem), trace: problem?.trace } });
  }
};
