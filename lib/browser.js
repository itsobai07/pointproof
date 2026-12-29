// Drives an installed Chrome, Edge or Chromium over its own debugging protocol, so there is nothing to download.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const places = () => {
  const { PROGRAMFILES: a, 'PROGRAMFILES(X86)': b, LOCALAPPDATA: c } = process.env;
  if (process.platform === 'win32') {
    return ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'Chromium/Application/chrome.exe']
      .flatMap((file) => [a, b, c].filter(Boolean).map((dir) => path.join(dir, file)));
  }
  if (process.platform === 'darwin') {
    return ['Google Chrome', 'Microsoft Edge', 'Chromium'].map((name) => `/Applications/${name}.app/Contents/MacOS/${name}`);
  }
  return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']
    .flatMap((name) => (process.env.PATH || '').split(':').map((dir) => path.join(dir, name)));
};

function find() {
  const file = process.env.CHROME_PATH || places().find((f) => fs.existsSync(f));
  if (!file) throw new Error('No Chrome, Edge or Chromium found. Install one, or set CHROME_PATH to its program file.');
  return file;
}

async function open() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pointproof-'));
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--hide-scrollbars', '--enable-unsafe-swiftshader'];
  if (process.env.CI && process.platform === 'linux') args.push('--no-sandbox'); // containers have no user namespaces
  const child = spawn(find(), [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((resolve, reject) => {
    let text = '';
    const late = setTimeout(() => reject(new Error('The browser did not start within 30 seconds.')), 30000);
    child.on('error', reject);
    child.on('exit', (code) => reject(new Error(`The browser closed right away (code ${code}).`)));
    child.stderr.on('data', (part) => {
      text += part;
      const found = text.match(/DevTools listening on (ws:\S+)/);
      if (found) { clearTimeout(late); resolve(found[1]); }
    });
  });

  const socket = new WebSocket(address);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('Could not talk to the browser.')); });
  let last = 0;
  const waiting = new Map();
  const listeners = new Map();
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const { resolve, reject } = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
    } else listeners.get(m.sessionId)?.(m.method, m.params);
  };
  socket.onclose = () => { for (const { reject } of waiting.values()) reject(new Error('The browser closed.')); };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject });
    socket.send(JSON.stringify({ id: last, method, params, sessionId }));
  });

  return {
    async page(onEvent) {
      const { browserContextId } = await send('Target.createBrowserContext');
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      listeners.set(sessionId, onEvent);
      const page = {
        send: (method, params) => send(method, params, sessionId),
        // Runs a function inside the page and brings back its result.
        async run(fn, ...values) {
          const { result, exceptionDetails: wrong } = await page.send('Runtime.evaluate', {
            expression: `(${fn})(${values.map((v) => JSON.stringify(v)).join(',')})`, awaitPromise: true, returnByValue: true,
          });
          if (wrong) throw new Error(wrong.exception?.description || wrong.text);
          return result.value;
        },
        close: () => send('Target.disposeBrowserContext', { browserContextId }),
      };
      return page;
    },
    async close() {
      const gone = new Promise((resolve) => { child.once('exit', resolve); setTimeout(resolve, 3000).unref(); });
      await send('Browser.close').catch(() => {});
      await gone;
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch {} // the system cleans its temp folder
    },
  };
}

module.exports = { open };
