// Holds one running engine. Blender starts once and then waits for calls.
//
// in:  { id, call: 'start', url, wasm, data, session }  then any of the calls below
// out: { id, answer } or { id, error }, and { stopped } if the engine ends by itself

const recent = [];
let blender;

const print = (line) => {
  recent.push(line);
  if (recent.length > 40) recent.shift();
};

const start = ({ url, wasm, data, session }) =>
  new Promise((ready, fail) => {
    const stop = (reason) => {
      const message = `The engine stopped: ${reason?.stack ?? reason}\n${recent.join('\n')}`;
      fail(new Error(message));
      self.postMessage({ stopped: message });
    };
    const glue = new URL('blender.js', url).href;
    importScripts(glue);
    createBlenderModule({
      arguments: ['--background', '--factory-startup', '--python', '/veyra/start.py'],
      mainScriptUrlOrBlob: glue,
      instantiateWasm: (imports, done) => {
        WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm), stop);
        return {};
      },
      getPreloadedPackage: () => data,
      print: (line) => (line === 'VEYRA READY' ? ready() : print(line)),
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
          module.FS.writeFile('/veyra/engine_session.py', session);
          module.FS.writeFile(
            '/veyra/start.py',
            'import sys\nsys.path.insert(0, "/veyra")\nimport engine_session\nprint("VEYRA READY", flush=True)\n',
          );
        },
      ],
    }).catch(stop);
  });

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

const calls = {
  start,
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
    : Object.values(answer?.shapes ?? {}).flatMap((shape) =>
        ['places', 'positions', 'normals', 'uvs'].filter((key) => shape[key]).map((key) => shape[key].buffer),
      );

self.onmessage = async ({ data: { id, call, ...input } }) => {
  try {
    const answer = await calls[call](input);
    self.postMessage({ id, answer }, buffers(answer));
  } catch (problem) {
    self.postMessage({ id, error: { message: problem?.message ?? String(problem), trace: problem?.trace } });
  }
};
