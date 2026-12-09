// Pure helpers behind Convert (and Decode's file tools): file-type sniffing, a stored .zip writer,
// a JPEG-only PDF writer and spreadsheet shaping. No DOM, so they run under node --test.

const enc = new TextEncoder();

// ---------- what is this file? ----------

const startsWith = (b, sig, at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));
const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

/** Guess a file type from its first bytes. Returns { ext, mime } or null. */
export function sniff(bytes) {
  const b = bytes;
  if (!b || b.length < 4) return null;
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return { ext: 'png', mime: 'image/png' };
  if (startsWith(b, [0xff, 0xd8, 0xff])) return { ext: 'jpg', mime: 'image/jpeg' };
  if (ascii(b, 0, 4) === 'GIF8') return { ext: 'gif', mime: 'image/gif' };
  if (ascii(b, 0, 4) === 'RIFF' && b.length >= 12 && ascii(b, 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  if (ascii(b, 0, 2) === 'BM') return { ext: 'bmp', mime: 'image/bmp' };
  if (ascii(b, 0, 5) === '%PDF-') return { ext: 'pdf', mime: 'application/pdf' };
  if (startsWith(b, [0x1f, 0x8b])) return { ext: 'gz', mime: 'application/gzip' };
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return { ext: 'zip', mime: 'application/zip' };
  if (b.length >= 12 && ascii(b, 4, 8) === 'ftyp') {
    const brand = ascii(b, 8, 12);
    if (HEIC_BRANDS.includes(brand)) return { ext: 'heic', mime: 'image/heic' };
    if (brand === 'avif' || brand === 'avis') return { ext: 'avif', mime: 'image/avif' };
    return { ext: 'mp4', mime: 'video/mp4' };
  }
  const head = ascii(b, 0, Math.min(b.length, 256)).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return { ext: 'svg', mime: 'image/svg+xml' };
  return null;
}

/** HEIC/HEIF photos, by content or (if the bytes aren't to hand) by name. */
export const isHeic = (bytes, name = '') => sniff(bytes)?.ext === 'heic' || /\.(heic|heif)$/i.test(name);

/** "data:image/png;base64,AAAA" → { mime, b64 }, or null. */
export function parseDataUrl(s) {
  const m = /^data:([\w.+-]+\/[\w.+-]+)?((?:;[\w-]+=[^;,]*)*);base64,(.*)$/is.exec(s.trim());
  return m ? { mime: m[1] || 'application/octet-stream', b64: m[3] } : null;
}

// ---------- names and sizes ----------

/** "photo.HEIC" → "photo.jpg" */
export const renameExt = (name, ext) => (name.replace(/\.[^./\\]+$/, '') || 'file') + '.' + ext;

/** Make every name unique by adding " (2)", " (3)"… before the extension. */
export function uniqueNames(names) {
  const used = new Set(); // lower case: zip readers and most disks ignore case
  return names.map((n) => {
    const dot = n.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, ''];
    let out = n;
    for (let i = 2; used.has(out.toLowerCase()); i++) out = `${stem} (${i})${ext}`;
    used.add(out.toLowerCase());
    return out;
  });
}

export function humanBytes(n) {
  if (n < 1024) return n + ' B';
  const units = ['KB', 'MB', 'GB'];
  let v = n, i = -1;
  do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
  return (v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')) + ' ' + units[i];
}

/** Shrink (never enlarge) to at most maxWidth wide, keeping the aspect ratio. */
export function fitWidth(w, h, maxWidth) {
  if (!maxWidth || w <= maxWidth) return { width: w, height: h };
  return { width: Math.round(maxWidth), height: Math.max(1, Math.round((h * maxWidth) / w)) };
}

// ---------- .zip (stored: images are already compressed) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** files: [{ name, bytes: Uint8Array }] → a .zip as one Uint8Array. Names are made unique. */
export function zip(files, when = new Date()) {
  const { time, date } = dosTime(when);
  const names = uniqueNames(files.map((f) => f.name.replace(/[\\/]/g, '_')));
  const local = [], central = [];
  let offset = 0;
  files.forEach((f, i) => {
    const name = enc.encode(names[i]);
    const crc = crc32(f.bytes);
    const size = f.bytes.length;
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true); // names are UTF-8
    head.setUint16(10, time, true);
    head.setUint16(12, date, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, size, true);
    head.setUint32(22, size, true);
    head.setUint16(26, name.length, true);
    local.push(new Uint8Array(head.buffer), name, f.bytes);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(12, time, true);
    dir.setUint16(14, date, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, size, true);
    dir.setUint32(24, size, true);
    dir.setUint16(28, name.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), name);
    offset += 30 + name.length + size;
  });
  const dirSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, offset, true);
  return concat([...local, ...central, new Uint8Array(end.buffer)]);
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// ---------- PDF from JPEGs ----------

export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
const PX_TO_PT = 0.75; // 96 px per inch, 72 pt per inch
const MAX_PT = 14400; // the largest page PDF allows (200 inches)

/**
 * Where an image of imgW × imgH pixels goes on a page.
 * size: 'fit' (page is the image at 96 dpi), 'a4' or 'letter' (turned to match the image).
 */
export function pageLayout(imgW, imgH, size = 'fit', margin = 0) {
  let pageW, pageH;
  if (size === 'fit') {
    const scale = Math.min(PX_TO_PT, (MAX_PT - 2 * margin) / imgW, (MAX_PT - 2 * margin) / imgH);
    pageW = imgW * scale + 2 * margin;
    pageH = imgH * scale + 2 * margin;
  } else {
    [pageW, pageH] = PAGE_SIZES[size];
    if (imgW > imgH) [pageW, pageH] = [pageH, pageW];
  }
  const boxW = pageW - 2 * margin, boxH = pageH - 2 * margin;
  const s = Math.min(boxW / imgW, boxH / imgH);
  const w = imgW * s, h = imgH * s;
  return { pageW, pageH, x: (pageW - w) / 2, y: (pageH - h) / 2, w, h };
}

const n2 = (v) => (Math.round(v * 100) / 100).toString();

/** pages: [{ jpeg: Uint8Array, width, height, layout }] → a PDF as one Uint8Array. */
export function pdf(pages, title = '') {
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (p) => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); length += b.length; };
  const obj = (id, body, stream) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${body}\n`);
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  const pageIds = pages.map((_, i) => 4 + i * 3);
  const count = 3 + pages.length * 3;

  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // binary marker comment
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pageIds.map((id) => id + ' 0 R').join(' ')}] /Count ${pages.length} >>`);
  obj(3, `<< /Producer (littletools) /Title (${title.replace(/[()\\]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?')}) >>`);
  pages.forEach((p, i) => {
    const id = pageIds[i];
    const { pageW, pageH, x, y, w, h } = p.layout;
    const content = enc.encode(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(y)} cm /Im0 Do Q`);
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(pageW)} ${n2(pageH)}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    obj(id + 1, `<< /Length ${content.length} >>`, content);
    obj(id + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
  });
  const xref = length;
  let table = `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= count; id++) table += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
  push(table + `trailer\n<< /Size ${count + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return concat(parts);
}

// ---------- spreadsheets ----------

const cell = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v);

/**
 * Pasted or uploaded JSON → rows (array of arrays) for a sheet.
 * Accepts an array of objects, an array of arrays, one object, or an object holding one such array.
 */
export function rowsFromJson(value) {
  if (value && !Array.isArray(value) && typeof value === 'object') {
    const inner = Object.values(value).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object');
    value = inner || [value];
  }
  if (!Array.isArray(value)) throw Error('JSON must be an array of rows or objects');
  if (!value.length) return [];
  if (value.every(Array.isArray)) return value.map((r) => r.map(cell));
  const keys = [];
  const seen = new Set();
  for (const row of value) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('Mixed rows: use all objects or all arrays');
    for (const k of Object.keys(row)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
  }
  return [keys, ...value.map((row) => keys.map((k) => cell(row[k])))];
}

/** Text a person pasted: JSON, tab-separated (copied from a spreadsheet) or CSV. */
export function pastedKind(text) {
  const t = text.trim();
  if (/^[[{]/.test(t)) return 'json';
  const first = t.split(/\r?\n/, 1)[0];
  return first.includes('\t') ? 'tsv' : 'csv';
}

/** A safe-ish base name for downloads made from a sheet. */
export const sheetFileName = (base, sheet, many) => (base || 'data') + (many ? '-' + sheet.replace(/[^\w.-]+/g, '_') : '');
