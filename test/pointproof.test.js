const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawnSync } = require('child_process');
const { check, options } = require('../pointproof');
const font = require('../lib/font');

const PAGES = path.join(__dirname, 'pages');
const server = http.createServer((q, r) => {
  const file = path.join(PAGES, path.basename(q.url));
  if (!fs.existsSync(file)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'font/woff2' }).end(fs.readFileSync(file));
});
let home;
test.before(() => new Promise((done) => { server.listen(0, '127.0.0.1', () => { home = `http://127.0.0.1:${server.address().port}`; done(); }); }));
test.after(() => server.close());

const visit = async (page, ...flags) => {
  const [result] = await check(`${home}/${page}`, options([`${home}/${page}`, '--wait', '400', ...flags]));
  return { ...result, of: (rule) => result.problems.filter((p) => p.rule === rule), all: result.problems.map((p) => `${p.rule}: ${p.name || p.what}`) };
};

test('names every control that can not be pressed, and what covers it', async () => {
  const r = await visit('covered.html', '--desktop');
  assert.deepStrictEqual(r.of('covered').map((p) => [p.name, p.by]), [['Under glass', 'div.glass'], ['Asleep', 'itself'], ['Last one on the page', 'div#cookies']]);
});

test('stays quiet about things that only look suspicious', async () => {
  assert.deepStrictEqual((await visit('fine.html', '--desktop')).all, []);
  assert.deepStrictEqual((await visit('fine.html', '--phone')).all, []);
});

test('finds controls that run away from the mouse', async () => {
  const r = await visit('moves.html', '--desktop');
  assert.deepStrictEqual(r.of('moves').map((p) => p.name), ['Trembles', 'Jumps aside']);
});

test('finds small neighbours, missing names and a page that is too wide', async () => {
  const r = await visit('small.html', '--phone');
  assert.deepStrictEqual(r.of('small').map((p) => p.name), ['Tiny one', 'Tiny two']);
  assert.strictEqual(r.of('nameless').length, 1);
  assert.deepStrictEqual(r.of('wide').map((p) => [p.what, p.by]), [['div.poster', 330]]);
});

test('finds the Arabic faults', async () => {
  const r = await visit('arabic-bad.html', '--phone');
  assert.deepStrictEqual(r.problems.map((p) => p.rule).sort(), ['arrow', 'cut', 'direction', 'font', 'plus', 'spacing']);
  assert.strictEqual(r.of('font')[0].name, 'Handjet');
  assert.deepStrictEqual(r.of('plus')[0].examples, ['+963 944 123 456']);
});

test('has nothing to say about a correct Arabic page', async () => {
  const r = await visit('arabic-good.html', '--phone');
  assert.ok(r.arabic);
  assert.deepStrictEqual(r.all, []);
});

test('presses only what it is told to press', async () => {
  const page = path.join(PAGES, 'covered.html');
  const html = fs.readFileSync(page, 'utf8');
  const file = path.join(PAGES, 'dismiss.html');
  fs.writeFileSync(file, html.replace('We use cookies', '<button onclick="document.getElementById(\'cookies\').remove()">OK</button>'));
  try {
    const r = await visit('dismiss.html', '--desktop', '--press', '#cookies button');
    assert.ok(!r.of('covered').some((p) => p.name === 'Last one on the page'));
  } finally { fs.rmSync(file); }
});

test('reads a font straight from its file', () => {
  const read = (name) => font.read(fs.readFileSync(path.join(PAGES, name)));
  assert.deepStrictEqual(read('handjet-as-published.woff2'), { family: 'Handjet', arabic: true, joins: false });
  assert.deepStrictEqual(read('handjet-fixed.woff2'), { family: 'Handjet', arabic: true, joins: true });
});

test('the command line: exit codes, JSON and unknown options', () => {
  const cli = (...args) => spawnSync('node', [path.join(__dirname, '..', 'pointproof.js'), ...args], { encoding: 'utf8' });
  const bad = cli(path.join(PAGES, 'moves.html'), '--desktop', '--wait', '300', '--json');
  assert.strictEqual(bad.status, 1, bad.stderr);
  assert.strictEqual(JSON.parse(bad.stdout).serious, true);
  assert.strictEqual(cli(path.join(PAGES, 'fine.html'), '--phone', '--wait', '300').status, 0);
  const wrong = cli('--nonsense');
  assert.strictEqual(wrong.status, 2);
  assert.match(wrong.stderr, /do not know "--nonsense"/);
});
