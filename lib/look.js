// These functions run inside the page that is being checked. They only look and measure; they never press anything.

/** Puts the helpers on window.__pp. Everything else in this file uses them. */
function prepare() {
  const CONTROLS = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=switch],[role=checkbox],[role=menuitem]';
  const describe = (e) => {
    const names = [...e.classList].slice(0, 2).map((c) => `.${c}`).join('');
    return e.tagName.toLowerCase() + (e.id ? `#${e.id}` : names);
  };
  const words = (e) => {
    const from = (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent);
    const pictures = [...e.querySelectorAll('img[alt],svg title,[aria-label]')].map((p) => p.alt || p.getAttribute('aria-label') || p.textContent);
    const all = [from.join(' '), e.getAttribute('aria-label'), e.innerText, /^(submit|button|reset)$/.test(e.type) && e.value,
      e.labels?.[0]?.innerText, pictures.join(' '), e.title, e.placeholder];
    return (all.find((t) => t && t.trim()) || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  };
  // Invisible things are nobody's problem: closed menus, faded pages, texts for screen readers.
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    let opacity = 1;
    for (let q = e; q; q = q.parentElement) {
      const s = getComputedStyle(q);
      opacity *= +s.opacity;
      if (/^inset\((50|100)%/.test(s.clipPath) || s.clip === 'rect(0px, 0px, 0px, 0px)') return false;
    }
    return opacity > 0.1;
  };
  const belongs = (control, hit) => !!hit && (control.contains(hit) || hit.closest('label')?.control === control || [...(control.labels || [])].some((l) => l.contains(hit)));
  const spot = (r) => [r.x + r.width / 2, r.bottom - Math.max(6, r.height / 5)];
  window.__pp = { CONTROLS, describe, words, visible, belongs, spot, seen: new Map() };
}

/** Looks at everything on the screen right now and remembers which controls a pointer can reach. */
function look() {
  const { CONTROLS, describe, words, visible, belongs, seen } = window.__pp;
  for (const e of document.querySelectorAll(CONTROLS)) {
    if (seen.get(e)?.reached || e.disabled || e.closest('[aria-hidden=true],[inert]') || !visible(e)) continue;
    const r = e.getBoundingClientRect();
    const m = seen.get(e) || { id: seen.size, name: words(e), what: describe(e), size: [r.width, r.height], reached: false, shown: false, by: '' };
    seen.set(e, m);
    for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.2], [0.5, 0.8]]) {
      const x = r.x + r.width * fx;
      const y = r.y + r.height * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      m.shown = true;
      const hit = document.elementFromPoint(x, y);
      if (belongs(e, hit)) { m.reached = true; m.by = ''; break; }
      if (hit && !m.by) m.by = getComputedStyle(e).pointerEvents === 'none' ? 'itself' : describe(hit);
    }
  }
}

/** Reachable controls that have not been pointed at yet, with a spot in their lower fifth. That is where shaking starts;
 *  the last few pixels are left out, because a button that rises a little when pointed at always loses those. */
function spots() {
  const { belongs, seen } = window.__pp;
  const out = [];
  for (const [e, m] of seen) {
    if (!m.reached || m.pointed || !e.isConnected) continue;
    const r = e.getBoundingClientRect();
    const [x, y] = window.__pp.spot(r);
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight || !belongs(e, document.elementFromPoint(x, y))) continue;
    m.pointed = true;
    m.lost = 0;
    e.addEventListener('pointerleave', () => { m.lost++; });
    out.push([m.id, x, y]);
  }
  return out;
}

/** Waits until a control stands still, then forgets how often the pointer lost it so far. */
async function settle(id) {
  const [e, m] = [...window.__pp.seen][id];
  const place = () => window.__pp.spot(e.getBoundingClientRect());
  let before = place();
  for (let i = 0; i < 12; i++) {
    await new Promise((done) => setTimeout(done, 150));
    const now = place();
    const still = Math.hypot(now[0] - before[0], now[1] - before[1]) < 0.5;
    before = now;
    if (!still) continue;
    m.lost = 0;
    return window.__pp.belongs(e, document.elementFromPoint(...now)) ? now : null;
  }
  return null; // it moves by itself, so the pointer is not to blame
}

/** How often the pointer lost a control while standing still at this spot, and whether it is gone now. */
function lost(id, x, y) {
  const [e, m] = [...window.__pp.seen][id];
  return { times: m.lost, away: e.isConnected && !window.__pp.belongs(e, document.elementFromPoint(x, y)) };
}

function toCenter(id) {
  [...window.__pp.seen.keys()][id].scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
}

/** A red frame around a control, above everything else, because what is wrong is often hidden under something. */
function mark(id) {
  const r = [...window.__pp.seen.keys()][id].getBoundingClientRect();
  const frame = document.createElement('div');
  frame.id = 'pointproof-mark';
  frame.style.cssText = `all:initial;position:fixed;z-index:2147483647;left:${r.x - 5}px;top:${r.y - 5}px;width:${r.width + 10}px;height:${r.height + 10}px;`
    + 'box-sizing:border-box;border:4px solid #ff3b30;border-radius:8px;background:#ff3b3022;pointer-events:none';
  document.documentElement.append(frame);
}

/** Targets under 24 by 24 points that also have a neighbour too close (WCAG 2.5.8), without links inside a sentence. */
function small() {
  const { seen, visible } = window.__pp;
  const all = [...seen].filter(([e, m]) => m.reached && e.isConnected && visible(e)).map(([e, m]) => ({ e, m, r: e.getBoundingClientRect() }));
  const tiny = ({ r }) => r.width < 24 || r.height < 24;
  const gap = (x, y, r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
  return all.filter((a) => {
    if (!tiny(a) || a.e.labels?.length) return false; // a label makes the target larger
    if (getComputedStyle(a.e).display === 'inline' && a.e.parentElement.innerText.trim().length > a.e.innerText.trim().length + 3) return false;
    const [x, y] = [a.r.x + a.r.width / 2, a.r.y + a.r.height / 2];
    return all.some((b) => b !== a && !a.e.contains(b.e) && !b.e.contains(a.e)
      && (gap(x, y, b.r) < 12 || (tiny(b) && Math.hypot(x - b.r.x - b.r.width / 2, y - b.r.y - b.r.height / 2) < 24)));
  }).map(({ m, r }) => ({ ...m, size: [Math.round(r.width), Math.round(r.height)] }));
}

/** Page-wide facts that need one look: width, direction, Arabic text. */
function whole(width) {
  const { describe, visible } = window.__pp;
  const root = document.scrollingElement;
  const out = { bottom: scrollY + innerHeight >= root.scrollHeight - 4, wide: 0, widest: '', arabic: false, problems: [] };
  const hides = (e) => /hidden|clip/.test(getComputedStyle(e).overflowX);
  if (root.scrollWidth > width + 1 && !hides(document.documentElement) && !hides(document.body)) {
    out.wide = Math.round(root.scrollWidth - width);
    for (const e of document.body.querySelectorAll('*')) {
      if (e.getBoundingClientRect().right + scrollX < root.scrollWidth - 2) continue;
      let boxed = false;
      for (let q = e.parentElement; q && q !== document.body; q = q.parentElement) if (getComputedStyle(q).overflowX !== 'visible') boxed = true;
      if (!boxed) { out.widest = describe(e); break; } // the outermost one is the cause
    }
  }

  const LETTERS = /[\u0620-\u064a\u066e-\u06d3]/g;
  const texts = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    const text = node.data.trim();
    if (text && !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(node.parentElement.tagName)) texts.push([node, text]);
  }
  const count = (re) => texts.reduce((n, [, t]) => n + (t.match(re) || []).length, 0);
  const arabic = count(LETTERS);
  out.arabic = arabic >= 20;
  if (!out.arabic) return out;

  const say = (rule, node, text) => {
    const same = out.problems.find((p) => p.rule === rule);
    const example = text.replace(/\s+/g, ' ').slice(0, 40);
    if (same) { same.count++; if (same.examples.length < 3 && !same.examples.includes(example)) same.examples.push(example); } else out.problems.push({ rule, what: describe(node.parentElement), examples: [example], count: 1 });
  };
  const rtl = (e) => getComputedStyle(e).direction === 'rtl';
  if (arabic > count(/[a-z]/gi) && !rtl(document.body)) say('direction', document.body.firstChild || document.body, `dir="${document.documentElement.dir || 'not set'}"`);
  for (const [node, text] of texts) {
    const e = node.parentElement;
    if (!visible(e)) continue;
    const style = getComputedStyle(e);
    if (/[\u0620-\u064a]{2}/.test(text) && parseFloat(style.letterSpacing)) say('spacing', node, text);
    if (!rtl(e)) continue;
    // A leading plus must stand left of its number. Measured where it is drawn, so any fix the page uses counts.
    for (const found of node.data.matchAll(/\+\s?\d[\d\s()-]{5,}\d/g)) {
      const left = (i) => { const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1); return r.getBoundingClientRect(); };
      const [plus, digit] = [left(found.index), left(found.index + found[0].search(/\d/))];
      if (plus.width && Math.abs(plus.top - digit.top) < digit.height / 2 && plus.left > digit.left) say('plus', node, found[0]);
    }
    if (/\S\s*[→⟶➔➜]$/.test(text) && e.closest('a,button')) say('arrow', node, text);
    const r = document.createRange();
    r.selectNodeContents(node);
    const box = r.getBoundingClientRect();
    if (box.width > 8 && ((box.left < -3 && box.right > 12) || (box.right > width + 3 && box.left < width - 12))) {
      let swiped = false;
      for (let q = e; q; q = q.parentElement) if (/auto|scroll/.test(getComputedStyle(q).overflowX) || q.getAnimations().length || getComputedStyle(q).transform !== 'none') swiped = true;
      if (!swiped) say('cut', node, text);
    }
  }
  return out;
}

module.exports = { prepare, look, spots, settle, lost, toCenter, mark, small, whole };
