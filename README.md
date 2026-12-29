# pointproof

**Finds the buttons on your website that a real mouse or finger can not press.**

[![tests](https://github.com/itsobai07/pointproof/actions/workflows/test.yml/badge.svg)](https://github.com/itsobai07/pointproof/actions/workflows/test.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

```bash
npx github:itsobai07/pointproof https://your-site.com
```

<p align="center"><img src="docs/images/demo.png" alt="pointproof checks a small flower shop. It reports that the button Place the order is covered by the cookie bar, and that the gift button runs away from the mouse. Beside it, the shop on a phone with the covered button marked in red." width="100%"></p>

My own site looked finished. Every test passed. Then I tried to click a slider and nothing happened: an invisible box lay on top of it. Tests usually press a button from the inside, so they never notice what is in front of it. pointproof looks at your page the way a visitor does, as a phone and as a desktop.

Nothing to install and no dependencies. It uses the Chrome, Edge or Chromium you already have, and needs Node.js 22 or later.

## What it finds

**A visitor would get stuck**

- Buttons, links and fields that can never be pressed, and **what is lying on top of them**
- Buttons that run away or tremble when you point at them
- Arabic text whose letters are pulled apart by spacing, or that reads in the wrong direction
- Arabic web fonts whose letters [fall apart on iPhone and Mac](docs/arabic-fonts.md) but look fine on Windows

**Worth a look**

- Targets too small for a thumb, with a neighbour too close
- Controls without a name for people who can not see them
- A page that is wider than the phone, and which element is to blame
- In right-to-left text: a plus sign on the wrong side of a phone number, arrows that point backwards, text cut off at the edge

It scrolls, points and measures. **It never presses anything** unless you name it, so it is safe to run on a live shop.

## Options

```
--phone, --desktop   check only this one (both by default)
--press "<css>"      press this first, for example the button of a cookie notice
--set key=value      put a value in localStorage before the page opens
--shots <folder>     save a picture of every problem, marked in red
--time <s>           the most time to spend on each device (default 60)
--wait <ms>          how long the page gets to settle after loading (default 2500)
--json               print the result as JSON
```

The exit code is 1 when a visitor would get stuck, so it can stop a release:

```yaml
- run: npx github:itsobai07/pointproof http://localhost:3000 --shots shots
```

Try it on the shop from the picture. It looks fine and has six faults:

```bash
git clone https://github.com/itsobai07/pointproof
cd pointproof
node pointproof.js example/shop.html
```

## How it avoids crying wolf

A checker that reports things nobody would notice gets switched off. So pointproof

- scrolls the page and tries again before it calls something covered, also inside strips you swipe and boxes that scroll
- ignores what is hidden, faded out, disabled or moving by itself
- points twice, the second time slowly, before it says a button runs away
- lets the browser's own accessibility tree decide whether a control has a name
- measures where the plus sign was really drawn, instead of guessing from the code

`test/pages/fine.html` collects things that look suspicious and are not. Did you get a false alarm? [Open an issue](https://github.com/itsobai07/pointproof/issues) with the page or a small copy of it, and it goes in there.

## Limits

- It checks the page as it opens. Menus and windows that need a press first are not opened, except with `--press`.
- It does not look inside frames from other sites or closed shadow roots.
- Pages opened as files can not load web fonts, so the font check needs an address.
- It is not a full accessibility audit. [axe](https://github.com/dequelabs/axe-core) covers much more of that, and the two go well together.

## Contributing

```bash
npm test
```

A new rule needs two pages: one with the fault, and one that looks similar and is fine.

## License

[MIT](LICENSE). The font in `test/pages` is [Handjet](https://github.com/rosettatype/handjet), under the [SIL Open Font License](test/pages/Handjet-OFL.txt).
