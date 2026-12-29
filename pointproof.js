#!/usr/bin/env node
// pointproof: opens a page like a visitor and says which buttons a real mouse or finger can not press.
const { check, DEVICES } = require('./lib/check');

const HELP = `pointproof <address or file> [options]

  --phone, --desktop   check only this one (both by default)
  --press "<css>"      press this first, for example the button of a cookie notice (can be repeated)
  --set key=value      put a value in localStorage before the page opens (can be repeated)
  --wait <ms>          how long the page gets to settle after loading (default 2500)
  --time <s>           the most time to spend on each device (default 60)
  --shots <folder>     save a picture of every problem, marked in red
  --json               print the result as JSON

It scrolls, points and measures. It never presses anything unless you name it with --press.
Exit code: 0 nothing serious, 1 a visitor would get stuck, 2 the check itself failed.`;

// serious: a visitor gets stuck. The rest deserves a look.
const RULES = {
  covered: ['Can not be pressed', true, (p) => (p.by === 'itself' ? 'it ignores the mouse (pointer-events: none)' : `covered by ${p.by}`)],
  moves: ['Runs away from the mouse', true, () => 'the pointer keeps losing it while standing still'],
  font: ['Arabic letters fall apart on an iPhone', true, () => 'the font does not list Arabic, so an iPhone does not join its letters. A computer shows them correctly.\n        How to fix it: https://github.com/itsobai07/pointproof/blob/main/docs/arabic-fonts.md'],
  spacing: ['Arabic letters pulled apart', true, (p) => `letter-spacing on ${p.what}`],
  direction: ['Arabic page that reads from left to right', true, (p) => p.examples[0]],
  plus: ['Plus sign on the wrong side of a phone number', false, (p) => `wrap it in <bdi dir="ltr"> (${p.what})`],
  arrow: ['Arrow points backwards in Arabic', false, (p) => p.what],
  cut: ['Text cut off at the edge of the screen', false, (p) => p.what],
  wide: ['Page is wider than the phone', false, (p) => `${p.by} px too wide${p.what ? `, because of ${p.what}` : ''}`],
  small: ['Too small for a thumb', false, (p) => `${p.size.join(' × ')} px with a neighbour too close`],
  nameless: ['No name for people who can not see it', false, (p) => `${p.what} needs text or an aria-label`],
};

function options(args) {
  const o = { url: '', devices: Object.keys(DEVICES), press: [], set: [], wait: 2500, time: 60, shots: '', json: false };
  const picked = [];
  const value = (flag) => { const v = args.shift(); if (v === undefined) throw new Error(`${flag} needs a value.`); return v; };
  const number = (flag) => { const n = Number(value(flag)); if (!(n >= 0)) throw new Error(`${flag} needs a number.`); return n; };
  while (args.length) {
    const a = args.shift();
    if (a === '--phone' || a === '--desktop') picked.push(a.slice(2));
    else if (a === '--press' || a === '--set') o[a.slice(2)].push(value(a));
    else if (a === '--wait' || a === '--time') o[a.slice(2)] = number(a);
    else if (a === '--shots') o.shots = value(a);
    else if (a === '--json') o.json = true;
    else if (a.startsWith('-') || o.url) throw new Error(`I do not know "${a}".`);
    else o.url = a;
  }
  if (picked.length) o.devices = picked;
  if (!o.url) throw new Error('Which page? Give an address or a file.');
  if (!/^[a-z]+:\/\//i.test(o.url)) {
    const file = require('path').resolve(o.url);
    o.url = require('fs').existsSync(file) ? require('url').pathToFileURL(file).href : `${/^(localhost|127\.|\[::1)/.test(o.url) ? 'http' : 'https'}://${o.url}`;
  }
  return o;
}

function print(url, results) {
  const color = process.stdout.isTTY && !process.env.NO_COLOR;
  const paint = (n, text) => (color ? `\x1b[${n}m${text}\x1b[0m` : text);
  console.log(`\n  ${paint(1, 'pointproof')}  ${url}\n`);
  for (const r of results) {
    console.log(`  ${r.device.padEnd(8)} ${r.width} × ${r.height}   ${r.controls} control${r.controls === 1 ? '' : 's'}${r.arabic ? ', Arabic text checked' : ''}${r.finished ? '' : paint(33, '   ran out of time before the end of the page, see --time')}`);
  }
  let serious = 0;
  let minor = 0;
  for (const [rule, [title, bad, why]] of Object.entries(RULES)) {
    // The same fault on both devices is one line.
    const lines = new Map();
    for (const r of results) {
      for (const p of r.problems.filter((x) => x.rule === rule)) {
        const what = p.examples ? p.examples.map((e) => `"${e}"`).join('  ') + (p.count > p.examples.length ? `  and ${p.count - p.examples.length} more` : '') : p.name ? `"${p.name}"` : p.what || 'the page';
        const key = `${what}\n${why(p)}`;
        lines.set(key, { what, why: why(p), on: new Set([...(lines.get(key)?.on || []), r.device]) });
      }
    }
    if (!lines.size) continue;
    if (bad) serious += lines.size; else minor += lines.size;
    console.log(`\n  ${bad ? paint(31, '×') : paint(33, '!')} ${paint(1, title)}`);
    const all = [...lines.values()];
    for (const l of all.slice(0, 8)) console.log(`      ${l.what}  ${paint(2, [...l.on].join(', '))}\n        ${paint(2, l.why)}`);
    if (all.length > 8) console.log(`      and ${all.length - 8} more, see --json`);
  }
  console.log(`\n  ${serious ? paint(31, `${serious} serious`) : paint(32, 'Nothing serious')}${minor ? `, ${minor} worth a look` : ''}\n`);
}

const serious = (results) => results.some((r) => r.problems.some((p) => RULES[p.rule][1]));

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) { console.log(HELP); return 0; }
  const o = options(args);
  const results = await check(o.url, o);
  if (o.json) console.log(JSON.stringify({ url: o.url, serious: serious(results), devices: results }, null, 2)); else print(o.url, results);
  return serious(results) ? 1 : 0;
}

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(`pointproof: ${e.message}`); process.exitCode = 2; });
}
module.exports = { check, options };
