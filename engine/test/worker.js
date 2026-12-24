// Runs one Python script in the engine and sends back what it wrote to /out.
// Blender's main() never returns, so a line that the script prints marks the end.
const END = 'ENGINE-TEST-END';

self.onmessage = ({ data: { script, files } }) => {
  const began = performance.now();
  const lines = [];
  let blender;
  let started = 0;
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    const written = {};
    if (blender)
      for (const name of blender.FS.readdir('/out').filter((n) => !n.startsWith('.')))
        written[`/out/${name}`] = blender.FS.readFile(`/out/${name}`);
    self.postMessage({ output: lines.join('\n'), started, files: written });
  };
  const print = (text) => {
    lines.push(text);
    if (text.includes('ENGINE-TEST-START')) started = Math.round((performance.now() - began) / 100) / 10;
    if (text.includes(END)) finish();
  };
  const runner = `
import runpy, traceback
print("ENGINE-TEST-START", flush=True)
try:
    runpy.run_path(${JSON.stringify(script)}, run_name="__main__")
except BaseException:
    traceback.print_exc()
print("${END}", flush=True)
`;
  importScripts('/blender.js');
  createBlenderModule({
    arguments: ['--background', '--factory-startup', '--python', '/in/runner.py'],
    mainScriptUrlOrBlob: '/blender.js',
    locateFile: (name) => `/${name}`,
    print,
    printErr: print,
    onAbort: (reason) => {
      lines.push(`aborted: ${reason}`);
      finish();
    },
    preRun: [
      (module) => {
        blender = module;
        module.ENV.BLENDER_SYSTEM_RESOURCES = '/5.3';
        module.ENV.HOME = '/tmp';
        module.FS.mkdir('/in');
        module.FS.mkdir('/out');
        for (const [name, bytes] of Object.entries(files)) module.FS.writeFile(name, bytes);
        module.FS.writeFile('/in/runner.py', runner);
      },
    ],
  }).catch((problem) => {
    lines.push(String(problem?.stack ?? problem));
    finish();
  });
};
