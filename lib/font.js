// Reads just enough of a font file to answer one question: will Apple devices join its Arabic letters?
// A font lists the scripts it supports in its GSUB table. If Arabic letters are in the font but "arab" is not in that
// list, Windows and Android join the letters anyway. iPhone, iPad and Mac show them one by one.
const zlib = require('zlib');

const TAGS = ('cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE '
  + 'GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx '
  + 'opbd prop trak Zapf Silf Glat Gloc Feat Sill').match(/.{4}(?: |$)/g).map((t) => t.slice(0, 4));

function woff2(file) {
  let at = 48;
  const number = () => { let v = 0; for (let i = 0; i < 5; i++) { const b = file[at++]; v = v * 128 + (b & 127); if (!(b & 128)) break; } return v; };
  const list = [];
  for (let i = file.readUInt16BE(12); i > 0; i--) {
    const flags = file[at++];
    let tag = TAGS[flags & 63];
    if ((flags & 63) === 63) { tag = file.toString('latin1', at, at + 4); at += 4; }
    let size = number();
    const version = flags >> 6;
    if (tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0) size = number(); // stored in another shape, with its own length
    list.push([tag, size]);
  }
  const data = zlib.brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)));
  const out = {};
  let from = 0;
  for (const [tag, size] of list) { out[tag] = data.subarray(from, from + size); from += size; }
  return out;
}

function tables(file) {
  const kind = file.toString('latin1', 0, 4);
  if (kind === 'wOF2') return woff2(file);
  const packed = kind === 'wOFF';
  const out = {};
  for (let i = 0, n = file.readUInt16BE(packed ? 12 : 4); i < n; i++) {
    const at = packed ? 44 + i * 20 : 12 + i * 16;
    const tag = file.toString('latin1', at, at + 4);
    const from = file.readUInt32BE(at + (packed ? 4 : 8));
    const size = file.readUInt32BE(at + (packed ? 8 : 12));
    const part = file.subarray(from, from + size);
    out[tag] = packed && size < file.readUInt32BE(at + 12) ? zlib.inflateSync(part) : part;
  }
  return out;
}

// Does the font have a drawing for this character?
function draws(cmap, code) {
  for (let i = 0, n = cmap.readUInt16BE(2); i < n; i++) {
    const at = cmap.readUInt32BE(8 + i * 8);
    const format = cmap.readUInt16BE(at);
    if (format === 12) {
      for (let g = 0, c = cmap.readUInt32BE(at + 12); g < c; g++) {
        const p = at + 16 + g * 12;
        if (code >= cmap.readUInt32BE(p) && code <= cmap.readUInt32BE(p + 4)) return true;
      }
    } else if (format === 4) {
      const half = cmap.readUInt16BE(at + 6);
      for (let s = 0; s < half; s += 2) {
        if (code > cmap.readUInt16BE(at + 14 + s)) continue;
        const start = at + 16 + half + s;
        if (code < cmap.readUInt16BE(start)) break;
        const delta = cmap.readUInt16BE(start + half);
        const offsetAt = start + half * 2;
        const offset = cmap.readUInt16BE(offsetAt);
        const glyph = offset ? cmap.readUInt16BE(offsetAt + offset + (code - cmap.readUInt16BE(start)) * 2) : (code + delta) & 0xffff;
        if (glyph) return true;
        break;
      }
    }
  }
  return false;
}

function familyName(name) {
  const text = name.readUInt16BE(4);
  for (let i = 0, n = name.readUInt16BE(2); i < n; i++) {
    const at = 6 + i * 12;
    const [platform, , , id, size, from] = [0, 2, 4, 6, 8, 10].map((o) => name.readUInt16BE(at + o));
    if (id !== 1) continue;
    const raw = Buffer.from(name.subarray(text + from, text + from + size));
    return platform === 1 ? raw.toString('latin1') : raw.swap16().toString('utf16le');
  }
  return '';
}

/** @returns {{family: string, arabic: boolean, joins: boolean}} */
function read(file) {
  const t = tables(file);
  const arabic = draws(t.cmap, 0x628); // ب, a letter that changes its shape
  let scripts = [];
  if (t.GSUB) {
    const at = t.GSUB.readUInt16BE(4);
    scripts = Array.from({ length: t.GSUB.readUInt16BE(at) }, (_, i) => t.GSUB.toString('latin1', at + 2 + i * 6, at + 6 + i * 6));
  }
  return { family: t.name ? familyName(t.name) : '', arabic, joins: scripts.includes('arab') || !!t.morx || !!t.mort };
}

module.exports = { read };
