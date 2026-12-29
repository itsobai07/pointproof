# Arabic letters that fall apart on iPhone and Mac

Your Arabic heading looks right on Windows and Android. On an iPhone the same letters stand alone, as if every one of them were the last in its word.

## Why

A font file lists the scripts it was made for, in two tables called `GSUB` and `GPOS`. Arabic letters change their shape inside a word, and the browser asks the font for those shapes under the script tag `arab`.

Some fonts contain all Arabic shapes but never list `arab`. Windows and Android look under the default entry and find them anyway. Apple's text engine does not, so it draws the unjoined letters. No error appears anywhere.

pointproof reads the list from every web font your page loads.

## The fix

Copy the default entry under the name `arab`. Nothing is redrawn. With Python and [fontTools](https://github.com/fonttools/fonttools):

```bash
pip install fonttools brotli
```

```python
import copy
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables

font = TTFont("my-font.woff2")
for name in ("GSUB", "GPOS"):
    if name not in font:
        continue
    scripts = font[name].table.ScriptList
    if any(r.ScriptTag == "arab" for r in scripts.ScriptRecord):
        continue
    default = next(r for r in scripts.ScriptRecord if r.ScriptTag == "DFLT")
    record = otTables.ScriptRecord()
    record.ScriptTag = "arab"
    record.Script = copy.deepcopy(default.Script)
    scripts.ScriptRecord = sorted([*scripts.ScriptRecord, record], key=lambda r: r.ScriptTag)
    scripts.ScriptCount = len(scripts.ScriptRecord)
font.save("my-font-fixed.woff2")
```

Check the font's licence first. The SIL Open Font License allows changes, but may ask you to use another name. Tell the font's authors as well, so the next person does not need this page.

This repository keeps one such font, before and after, in [`test/pages`](../test/pages). A [separate workflow](../.github/workflows/safari.yml) draws both in real Safari.
