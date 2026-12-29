// The claim behind the font check, tested in real Safari: a font that does not list Arabic draws other shapes there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

test('Safari leaves Arabic letters unjoined unless the font lists Arabic', { skip: process.platform !== 'darwin' || !process.env.CI }, async () => {
  const server = http.createServer((q, r) => {
    const file = path.join(__dirname, 'pages', path.basename(q.url));
    if (!fs.existsSync(file)) { r.writeHead(404).end(); return; } // Safari also asks for an icon
    r.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'font/woff2' }).end(fs.readFileSync(file));
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  const driver = spawn('safaridriver', ['-p', '4460']);
  const call = async (method, where, body) => {
    const { value } = await (await fetch(`http://127.0.0.1:4460/${where}`, { method, body: body && JSON.stringify(body) })).json();
    if (value?.error) throw new Error(value.message);
    return value;
  };
  let id;
  try {
    for (let i = 0; !id; i++) {
      await new Promise((done) => { setTimeout(done, 1000); });
      try { id = (await call('POST', 'session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })).sessionId; } catch (e) { if (i > 20) throw e; }
    }
    await call('POST', `session/${id}/url`, { url: `http://127.0.0.1:${server.address().port}/apple.html` });
    await new Promise((done) => { setTimeout(done, 3000); });
    fs.writeFileSync('safari.png', Buffer.from(await call('GET', `session/${id}/screenshot`), 'base64'));
    const answer = await call('POST', `session/${id}/execute/async`, { args: [], script: `
      const done = arguments[0], text = 'ببب', state = () => [...document.fonts].map((f) => f.family + ' ' + f.status).join(', ');
      setTimeout(() => done('no answer in time; ' + state()), 15000);
      Promise.all(['A', 'B'].map((f) => document.fonts.load('100px ' + f, text))).then(() => {
        const draw = (f) => { const c = document.createElement('canvas'); c.width = 700; c.height = 220; const x = c.getContext('2d'); x.font = '100px ' + f; x.fillText(text, 20, 130); return x.getImageData(0, 0, 700, 220).data; };
        const a = draw('A'), b = draw('B'); let n = 0, ink = 0;
        for (let i = 3; i < a.length; i += 4) { if (Math.abs(a[i] - b[i]) > 60) n++; if (b[i] > 60) ink++; }
        done([n, ink]);
      }).catch((e) => done(String(e) + '; ' + state()));` });
    assert.ok(Array.isArray(answer), String(answer));
    const [changed, ink] = answer;
    console.log(`Safari: ${changed} of ${ink} points differ`);
    assert.ok(changed > ink * 0.1, `only ${changed} of ${ink} points differ`);
  } finally {
    if (id) await call('DELETE', `session/${id}`).catch(() => {});
    driver.kill();
    server.close();
  }
});
