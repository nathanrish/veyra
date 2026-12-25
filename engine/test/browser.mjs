// Opens a browser for the engine's tests, picked by the BROWSER variable.
//
//   chromium (the default)  CHROME=/path/to/chrome
//   firefox                 GECKODRIVER=/path/to/geckodriver FIREFOX=/path/to/firefox
//   webkit                  WEBDRIVER=/path/to/WebKitWebDriver MINIBROWSER=/path/to/MiniBrowser
//
// WebKit is the engine inside Safari. This is its Linux version, so a pass here
// says a lot about Safari but does not replace trying it on a Mac.
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const env = process.env;

const drivers = {
  firefox: () => ({
    program: env.GECKODRIVER ?? 'geckodriver',
    options: { 'moz:firefoxOptions': { binary: env.FIREFOX, args: ['-headless'] } },
  }),
  webkit: () => ({
    program: env.WEBDRIVER ?? 'WebKitWebDriver',
    // MiniBrowser needs a screen, so run the tests under xvfb-run where there is none.
    // Safari gives an isolated page shared memory, this browser only when asked.
    env: { JSC_useSharedArrayBuffer: '1' },
    options: { 'webkitgtk:browserOptions': { binary: env.MINIBROWSER, args: ['--automation'] } },
  }),
};

/** The few calls the tests need, over the WebDriver protocol. */
async function drive({ program, options, env: more }) {
  const port = 20000 + (process.pid % 20000);
  const driver = spawn(program, [`--port=${port}`], { stdio: 'ignore', env: { ...env, ...more } });
  let missing;
  driver.on('error', (problem) => (missing = problem));
  const send = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const { value } = await response.json();
    if (value?.error) throw new Error(`${value.error}: ${value.message}`);
    return value;
  };
  for (let tries = 0; ; tries++) {
    if (missing) throw missing;
    try {
      await send('GET', '/status');
      break;
    } catch (problem) {
      if (tries > 50) throw problem;
      await new Promise((later) => setTimeout(later, 100));
    }
  }
  const { sessionId, capabilities } = await send('POST', '/session', { capabilities: { alwaysMatch: options } });
  const at = `/session/${sessionId}`;
  await send('POST', `${at}/timeouts`, { script: 280_000, pageLoad: 60_000 });
  const page = {
    on() {},
    goto: (url) => send('POST', `${at}/url`, { url }),
    async evaluate(work, input) {
      const script = `const done = arguments[arguments.length - 1];
        Promise.resolve(arguments[0]).then(${work}).then(
          (value) => done(JSON.stringify({ value })), (problem) => done(JSON.stringify({ problem: problem + ' ' + (problem?.stack ?? '') })));`;
      const answer = JSON.parse(await send('POST', `${at}/execute/async`, { script, args: [input ?? null] }));
      if (answer.problem) throw new Error(answer.problem);
      return answer.value;
    },
  };
  return {
    name: `${capabilities.browserName} ${capabilities.browserVersion}`,
    newPage: async () => page,
    async close() {
      await send('DELETE', at).catch(() => {});
      driver.kill();
    },
  };
}

export async function openBrowser(name = env.BROWSER ?? 'chromium') {
  if (name !== 'chromium') {
    if (!drivers[name]) throw new Error(`BROWSER is ${name}, but has to be chromium, firefox or webkit`);
    return drive(drivers[name]());
  }
  const browser = await chromium.launch({ executablePath: env.CHROME ?? '/usr/bin/google-chrome' });
  return { name: `chromium ${browser.version()}`, newPage: () => browser.newPage(), close: () => browser.close() };
}
