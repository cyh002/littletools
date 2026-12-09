// Unit tests for Convert's pure helpers, the vendored SheetJS calls it makes, and the HEIC worker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import * as XLSX from 'xlsx';
import { sniff, isHeic, parseDataUrl, renameExt, uniqueNames, humanBytes, fitWidth, crc32, zip, pageLayout, pdf, rowsFromJson, pastedKind, sheetFileName } from '../public/js/labs/convert-core.js';

const bytes = (...a) => new Uint8Array(a.flat().map((v) => (typeof v === 'string' ? [...v].map((c) => c.charCodeAt(0)) : v)).flat());

test('sniff recognizes common file types from their first bytes', () => {
  assert.equal(sniff(bytes([0x89], 'PNG\r\n')).ext, 'png');
  assert.equal(sniff(bytes([0xff, 0xd8, 0xff, 0xe0])).mime, 'image/jpeg');
  assert.equal(sniff(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')).ext, 'webp');
  assert.equal(sniff(bytes('GIF89a')).ext, 'gif');
  assert.equal(sniff(bytes('%PDF-1.7')).ext, 'pdf');
  assert.equal(sniff(bytes('PK', [3, 4])).ext, 'zip');
  assert.equal(sniff(bytes([0, 0, 0, 0x18], 'ftypheic')).ext, 'heic');
  assert.equal(sniff(bytes([0, 0, 0, 0x18], 'ftypavif')).ext, 'avif');
  assert.equal(sniff(bytes('  <?xml version="1.0"?><svg xmlns="x">')).ext, 'svg');
  assert.equal(sniff(bytes('hello world')), null);
  assert.equal(sniff(new Uint8Array(2)), null);
  assert.ok(isHeic(new Uint8Array(0), 'IMG_0001.HEIC'));
  assert.ok(!isHeic(bytes([0xff, 0xd8, 0xff, 0xe0]), 'photo.jpg'));
  assert.ok(isHeic(readFileSync(new URL('./fixtures/sample.heic', import.meta.url))));
});

test('data URLs split into type and Base64', () => {
  assert.deepEqual(parseDataUrl('data:image/png;base64,iVBORw0KGgo='), { mime: 'image/png', b64: 'iVBORw0KGgo=' });
  assert.deepEqual(parseDataUrl(' data:text/plain;charset=utf-8;base64,aGk= '), { mime: 'text/plain', b64: 'aGk=' });
  assert.equal(parseDataUrl('data:,hello'), null); // not Base64
  assert.equal(parseDataUrl('aGVsbG8='), null);
});

test('names: new extension, unique within a batch', () => {
  assert.equal(renameExt('IMG_0001.HEIC', 'jpg'), 'IMG_0001.jpg');
  assert.equal(renameExt('archive.tar.gz', 'png'), 'archive.tar.png');
  assert.equal(renameExt('noext', 'png'), 'noext.png');
  assert.equal(renameExt('.png', 'jpg'), 'file.jpg');
  assert.deepEqual(uniqueNames(['a.jpg', 'A.jpg', 'a.jpg', 'b.jpg']), ['a.jpg', 'A (2).jpg', 'a (3).jpg', 'b.jpg']);
  const tricky = uniqueNames(['a (2).jpg', 'a.jpg', 'a.jpg']);
  assert.equal(new Set(tricky.map((n) => n.toLowerCase())).size, 3);
});

test('sizes and resizing', () => {
  assert.equal(humanBytes(999), '999 B');
  assert.equal(humanBytes(1536), '1.5 KB');
  assert.equal(humanBytes(5 * 1024 * 1024), '5 MB');
  assert.equal(humanBytes(250 * 1024 * 1024), '250 MB');
  assert.deepEqual(fitWidth(4000, 3000, 1000), { width: 1000, height: 750 });
  assert.deepEqual(fitWidth(800, 600, 1000), { width: 800, height: 600 }); // never enlarges
  assert.deepEqual(fitWidth(800, 600, 0), { width: 800, height: 600 });
  assert.deepEqual(fitWidth(10000, 1, 100), { width: 100, height: 1 });
});

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

/** A tiny .zip reader: enough to check what zip() wrote. */
function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = buf.length - 22;
  assert.equal(dv.getUint32(end, true), 0x06054b50);
  const count = dv.getUint16(end + 10, true);
  let at = dv.getUint32(end + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(dv.getUint32(at, true), 0x02014b50);
    const nameLen = dv.getUint16(at + 28, true), offset = dv.getUint32(at + 42, true), size = dv.getUint32(at + 24, true), crc = dv.getUint32(at + 16, true);
    const name = new TextDecoder().decode(buf.subarray(at + 46, at + 46 + nameLen));
    assert.equal(dv.getUint32(offset, true), 0x04034b50);
    const start = offset + 30 + dv.getUint16(offset + 26, true);
    const data = buf.subarray(start, start + size);
    assert.equal(crc32(data), crc);
    out.push({ name, text: new TextDecoder().decode(data) });
    at += 46 + nameLen;
  }
  return out;
}

test('zip stores files with UTF-8 names, unique, and valid CRCs', () => {
  const enc = new TextEncoder();
  const z = zip([{ name: 'a.txt', bytes: enc.encode('first') }, { name: 'a.txt', bytes: enc.encode('second') }, { name: 'café/ünï.txt', bytes: enc.encode('') }], new Date(2026, 11, 9, 13, 30, 10));
  assert.deepEqual(unzip(z), [{ name: 'a.txt', text: 'first' }, { name: 'a (2).txt', text: 'second' }, { name: 'café_ünï.txt', text: '' }]);
  assert.equal(new DataView(z.buffer).getUint16(6, true) & 0x0800, 0x0800); // UTF-8 flag
});

test('page layout fits the image and turns A4 to match', () => {
  const fit = pageLayout(800, 600, 'fit');
  assert.deepEqual([fit.pageW, fit.pageH, fit.x, fit.y, fit.w, fit.h], [600, 450, 0, 0, 600, 450]);
  const a4 = pageLayout(800, 600, 'a4', 24);
  assert.ok(a4.pageW > a4.pageH); // landscape for a wide image
  assert.ok(Math.abs(a4.w / a4.h - 800 / 600) < 1e-9);
  assert.ok(a4.x >= 24 - 1e-9 && a4.y >= 24 - 1e-9);
  assert.ok(a4.x + a4.w <= a4.pageW - 24 + 1e-9);
  const tall = pageLayout(600, 800, 'letter');
  assert.deepEqual([tall.pageW, tall.pageH], [612, 792]);
  const huge = pageLayout(40000, 20000, 'fit');
  assert.ok(huge.pageW <= 14400 && huge.pageH <= 14400);
});

test('pdf writes a valid xref table that points at every object', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
  const pages = [1, 2].map(() => ({ jpeg, width: 10, height: 20, layout: pageLayout(10, 20, 'a4') }));
  const buf = pdf(pages, 'My (test) doc');
  const text = Buffer.from(buf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.endsWith('%%EOF\n'));
  assert.match(text, /\/Count 2/);
  assert.match(text, /\/Title \(My \\\(test\\\) doc\)/);
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)[1]);
  assert.ok(text.slice(startxref).startsWith('xref\n0 10\n'));
  const entries = text.slice(startxref).split('\n').slice(3, 12);
  entries.forEach((line, i) => {
    const offset = Number(line.slice(0, 10));
    assert.ok(text.slice(offset).startsWith(`${i + 1} 0 obj`), `object ${i + 1} at ${offset}`);
  });
  // the image bytes are embedded verbatim with the right /Length
  assert.ok(Buffer.from(buf).includes(Buffer.from(jpeg)));
  assert.match(text, /\/Filter \/DCTDecode \/Length 9 /);
});

test('JSON becomes rows: objects, arrays, one object, or a wrapper', () => {
  assert.deepEqual(rowsFromJson([{ a: 1, b: 'x' }, { b: 'y', c: true }]), [['a', 'b', 'c'], [1, 'x', ''], ['', 'y', true]]);
  assert.deepEqual(rowsFromJson([[1, 2], [3]]), [[1, 2], [3]]);
  assert.deepEqual(rowsFromJson({ id: 7, tags: ['a', 'b'], meta: { k: 1 }, none: null }), [['id', 'tags', 'meta', 'none'], [7, '["a","b"]', '{"k":1}', '']]);
  assert.deepEqual(rowsFromJson({ count: 2, data: [{ n: 1 }, { n: 2 }] }), [['n'], [1], [2]]);
  assert.deepEqual(rowsFromJson([]), []);
  assert.throws(() => rowsFromJson('text'), /array/);
  assert.throws(() => rowsFromJson([{ a: 1 }, [1]]), /Mixed/);
});

test('pasted text kind and download names', () => {
  assert.equal(pastedKind('  [{"a":1}]'), 'json');
  assert.equal(pastedKind('a\tb\n1\t2'), 'tsv');
  assert.equal(pastedKind('a,b\n1,"x\ty"'), 'csv');
  assert.equal(sheetFileName('report', 'Q1 / Sales', true), 'report-Q1_Sales');
  assert.equal(sheetFileName('report', 'Sheet1', false), 'report');
});

test('SheetJS: CSV and TSV in, CSV/JSON/XLSX out, as convert.js calls it', () => {
  const csv = XLSX.read('name,qty,note\nWidget,3,"a, b"\nGadget,10,café', { type: 'string', cellDates: true });
  const ws = csv.Sheets[csv.SheetNames[0]];
  assert.deepEqual(XLSX.utils.sheet_to_json(ws, { defval: null }), [{ name: 'Widget', qty: 3, note: 'a, b' }, { name: 'Gadget', qty: 10, note: 'café' }]);
  const tsv = XLSX.read('a\tb\n1\tx,y', { type: 'string', FS: '\t' });
  assert.deepEqual(XLSX.utils.sheet_to_json(tsv.Sheets.Sheet1, { header: 1 }), [['a', 'b'], [1, 'x,y']]);
  assert.equal(XLSX.utils.sheet_to_csv(ws, { FS: '\t', blankrows: false }), 'name\tqty\tnote\nWidget\t3\ta, b\nGadget\t10\tcafé');
  // round trip through a real .xlsx
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rowsFromJson([{ id: 1, when: '2026-12-09' }, { id: 2 }])), 'Sheet1');
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
  assert.equal(sniff(new Uint8Array(bytes)).ext, 'zip');
  const back = XLSX.read(bytes, { type: 'array', cellDates: true });
  assert.equal(XLSX.utils.sheet_to_csv(back.Sheets.Sheet1), 'id,when\n1,2026-12-09\n2,');
});

test('vendor build copies what the converters load', () => {
  const vendor = (f) => new URL('../public/vendor/' + f, import.meta.url);
  if (!existsSync(vendor('xlsx.mjs'))) return; // npm run build not run; nothing to check
  for (const f of ['xlsx.mjs', 'marked.esm.js', 'libheif.js', 'libheif.wasm']) assert.ok(existsSync(vendor(f)), f);
});

test('HEIC worker decodes an iPhone-style photo to pixels', async (t) => {
  const pub = new URL('../public', import.meta.url).pathname;
  if (!existsSync(pub + '/vendor/libheif.js')) return t.skip('run npm run build first');
  let out;
  const ctx = {
    WebAssembly, URL, console, TextDecoder, Uint8Array, Uint8ClampedArray, setTimeout, clearTimeout,
    location: { href: 'https://tools.test/js/heic-worker.js' },
    fetch: async (u) => new Response(readFileSync(pub + u)),
    postMessage: (v) => { out = v; },
  };
  ctx.self = ctx;
  ctx.importScripts = (p) => vm.runInContext(readFileSync(pub + p, 'utf8'), ctx);
  vm.createContext(ctx);
  vm.runInContext(readFileSync(pub + '/js/heic-worker.js', 'utf8'), ctx);
  const file = readFileSync(new URL('./fixtures/sample.heic', import.meta.url));
  await ctx.self.onmessage({ data: { id: 1, buffer: file.buffer.slice(file.byteOffset, file.byteOffset + file.length) } });
  assert.equal(out.error, undefined);
  assert.deepEqual([out.id, out.width, out.height, out.data.length], [1, 40, 30, 40 * 30 * 4]);
  assert.equal(out.data[3], 255); // opaque
  await ctx.self.onmessage({ data: { id: 2, buffer: new Uint8Array([1, 2, 3]).buffer } });
  assert.equal(out.id, 2);
  assert.ok(out.error);
});
