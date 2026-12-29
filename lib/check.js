const fs = require('fs');
const path = require('path');
const { open } = require('./browser');
const page_ = require('./look');
const font = require('./font');

const DEVICES = {
  phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function onDevice(browser, url, device, options) {
  const screen = DEVICES[device];
  const fonts = [];
  let loaded;
  const arrived = new Promise((done) => { loaded = done; });
  const page = await browser.page((event, data) => {
    if (event === 'Network.responseReceived' && data.type === 'Font') fonts.push(data.requestId);
    if (event === 'Page.loadEventFired') loaded();
    if (event === 'Page.javascriptDialogOpening') page.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
  });
  try {
    await page.send('Page.enable');
    await page.send('Network.enable');
    await page.send('Emulation.setDeviceMetricsOverride', screen);
    if (screen.mobile) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    for (const pair of options.set) {
      const [key, ...rest] = pair.split('=');
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem(${JSON.stringify(key)},${JSON.stringify(rest.join('='))})}catch{}` });
    }
    const { errorText } = await page.send('Page.navigate', { url });
    if (errorText) throw new Error(`Could not open ${url} (${errorText}).`);
    await Promise.race([arrived, new Promise((done) => { setTimeout(done, 30000).unref(); })]);
    await wait(options.wait);
    const mouse = (type, x, y, extra) => page.send('Input.dispatchMouseEvent', { type, x, y, ...extra });

    for (const selector of options.press) {
      const at = await page.run((s) => {
        const e = document.querySelector(s);
        if (!e) return null;
        e.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = e.getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2];
      }, selector);
      if (!at) throw new Error(`Nothing on the page matches --press "${selector}".`);
      for (const type of ['mousePressed', 'mouseReleased']) await mouse(type, ...at, { button: 'left', clickCount: 1 });
      await wait(800);
    }

    await page.run(page_.prepare);
    const until = Date.now() + options.time * 1000;
    const shaky = new Set();
    let before = -1;
    let finished = false;
    while (Date.now() < until) {
      await page.run(page_.look);
      if (!screen.mobile) {
        for (const [id, x, y] of await page.run(page_.spots)) {
          if (Date.now() > until) break;
          await mouse('mouseMoved', x, y);
          await wait(120);
          // A first quick look. Whatever slips away here gets a slow, careful second one.
          const first = await page.run(page_.lost, id, x, y);
          await mouse('mouseMoved', 1, 1);
          if (!first.times && !first.away) continue;
          const at = await page.run(page_.settle, id);
          if (!at) continue;
          for (let i = 0; i < 9; i++) { await mouse('mouseMoved', at[0] + (i % 2), at[1]); await wait(130); } // no hand is perfectly still
          const { times, away } = await page.run(page_.lost, id, ...at);
          if (times > 1 || (times && away)) shaky.add(id);
          await mouse('mouseMoved', 1, 1);
        }
      }
      await page.run((step) => scrollBy({ top: step, behavior: 'instant' }), Math.round(screen.height * 0.55));
      await wait(300);
      const now = await page.run(() => scrollY);
      if (Math.abs(now - before) < 2) { finished = true; break; }
      before = now;
    }
    // A last chance for what was not reached yet: strips that are swiped sideways, boxes that scroll on their own.
    const left = await page.run(() => [...window.__pp.seen.values()].filter((m) => !m.reached).map((m) => m.id).slice(0, 40));
    for (const id of left) {
      await page.run(page_.toCenter, id);
      await wait(250);
      await page.run(page_.look);
    }

    const found = await page.run(() => [...window.__pp.seen].filter(([e]) => e.isConnected && window.__pp.visible(e)).map(([, m]) => m));
    const total = await page.run(() => window.__pp.seen.size);
    const problems = [];
    const add = (rule, m, more) => problems.push({ rule, name: m.name, what: m.what, id: m.id, ...more });
    for (const m of found) {
      if (m.shown && !m.reached) add('covered', m, { by: m.by });
      if (shaky.has(m.id)) add('moves', m);
    }
    if (screen.mobile) for (const m of await page.run(page_.small)) add('small', m, { size: m.size });
    for (const m of found.filter((x) => !x.name)) {
      // The browser's own answer decides, because there are many ways to name a control.
      const { result } = await page.send('Runtime.evaluate', { expression: `[...window.__pp.seen.keys()][${m.id}]` });
      const { nodes } = await page.send('Accessibility.getPartialAXTree', { objectId: result.objectId, fetchRelatives: false });
      if (!nodes[0]?.ignored && !nodes[0]?.name?.value) add('nameless', m);
    }

    const facts = await page.run(page_.whole, screen.width);
    if (facts.wide) problems.push({ rule: 'wide', name: '', what: facts.widest, by: facts.wide });
    for (const p of facts.problems) problems.push({ ...p, name: '' });
    if (facts.arabic) {
      for (const requestId of fonts) {
        try {
          const { body, base64Encoded } = await page.send('Network.getResponseBody', { requestId });
          const f = font.read(Buffer.from(body, base64Encoded ? 'base64' : 'latin1'));
          if (f.arabic && !f.joins) problems.push({ rule: 'font', name: f.family, what: 'font' });
        } catch {} // a font Chrome itself could not use, or a format this tool does not know
      }
    }

    if (options.shots) {
      fs.mkdirSync(options.shots, { recursive: true });
      for (const p of problems.filter((x) => x.id !== undefined).slice(0, 12)) {
        await page.run(page_.toCenter, p.id);
        await page.run(page_.mark, p.id);
        await wait(250);
        const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
        p.shot = path.join(options.shots, `${device}-${p.rule}-${p.id}.png`);
        fs.writeFileSync(p.shot, Buffer.from(data, 'base64'));
        await page.run(() => document.getElementById('pointproof-mark').remove());
      }
    }
    return { device, width: screen.width, height: screen.height, controls: total, arabic: facts.arabic, finished, problems };
  } finally {
    await page.close().catch(() => {});
  }
}

/** Opens a page on each device and returns what a visitor would run into. */
async function check(url, options) {
  const browser = await open();
  try {
    const out = [];
    for (const device of options.devices) out.push(await onDevice(browser, url, device, options));
    return out;
  } finally {
    await browser.close();
  }
}

module.exports = { check, DEVICES };
