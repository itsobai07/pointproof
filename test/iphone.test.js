// The claim behind the font check, tested on a simulated iPhone: it joins Arabic letters only when the font lists Arabic.
// Needs a Mac with Xcode and a simulator that is switched on: IPHONE=<its id> node --test test/iphone.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { execFileSync } = require('child_process');

test('an iPhone leaves Arabic letters apart unless the font lists Arabic', { skip: !process.env.IPHONE }, async () => {
  let answer;
  const result = new Promise((done, failed) => { answer = done; setTimeout(() => failed(new Error('The iPhone did not answer within 4 minutes.')), 240000).unref(); });
  const server = http.createServer((q, r) => {
    if (q.method === 'POST') { let text = ''; q.on('data', (d) => { text += d; }).on('end', () => { r.writeHead(204).end(); answer(JSON.parse(text)); }); return; }
    const file = path.join(__dirname, 'pages', path.basename(q.url));
    if (!path.extname(file) || !fs.existsSync(file)) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'font/woff2' }).end(fs.readFileSync(file));
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  try {
    execFileSync('xcrun', ['simctl', 'openurl', process.env.IPHONE, `http://127.0.0.1:${server.address().port}/iphone.html`]);
    const widths = await result;
    console.log(`as published ${widths[0]}, repaired ${widths[1]}, kept apart on purpose ${widths[2]}`);
    const [published, repaired, apart] = widths;
    assert.strictEqual(published, apart, 'the original font is drawn letter by letter');
    assert.ok(repaired < apart * 0.8, 'the repaired font joins them, which takes less room');
  } finally { server.close(); }
});
