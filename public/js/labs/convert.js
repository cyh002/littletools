// Convert: images (PNG/JPG/WebP, reads HEIC and SVG too), images → PDF, spreadsheets (XLSX/CSV/JSON)
// and Markdown → HTML. Everything runs in this tab; libraries load the first time a converter needs them.
import { $, el, status, table, copyWithFeedback, saveBlob } from '../ui.js?v=4';
import { sniff, isHeic, renameExt, uniqueNames, humanBytes, fitWidth, zip, pdf, pageLayout, rowsFromJson, pastedKind, sheetFileName } from './convert-core.js?v=2';

const MAX_FILES = 50;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_SHEET_BYTES = 25 * 1024 * 1024;
const PREVIEW_ROWS = 100;
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

// ---------- decoding any image into something a canvas can draw ----------

let heicWorker, heicSeq = 0;
const heicJobs = new Map();
function heicDecode(buffer) {
  if (!heicWorker) {
    heicWorker = new Worker('/js/heic-worker.js?v=2');
    heicWorker.onmessage = ({ data }) => {
      const job = heicJobs.get(data.id);
      heicJobs.delete(data.id);
      if (data.error) job?.reject(Error(data.error));
      else job?.resolve(new ImageData(data.data, data.width, data.height));
    };
    heicWorker.onerror = () => {
      for (const j of heicJobs.values()) j.reject(Error('HEIC decoder failed to load'));
      heicJobs.clear();
      heicWorker = null;
    };
  }
  const id = ++heicSeq;
  return new Promise((resolve, reject) => {
    heicJobs.set(id, { resolve, reject });
    heicWorker.postMessage({ id, buffer }, [buffer]);
  });
}

/** File → { image, width, height, vector } where image can be drawn on a canvas. */
async function decodeImage(file) {
  if (file.size > MAX_IMAGE_BYTES) throw Error(`over ${humanBytes(MAX_IMAGE_BYTES)}`);
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  const kind = sniff(head)?.ext;
  if (kind === 'svg' || (!kind && /\.svg$/i.test(file.name))) {
    // data: URLs are allowed by the page's CSP; an SVG drawn through <img> can't run scripts.
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(await file.text());
    await img.decode();
    const w = img.naturalWidth || 1024, h = img.naturalHeight || Math.round(w * 0.75);
    return { image: img, width: w, height: h, vector: true };
  }
  if (isHeic(head, file.name)) {
    try { return fromBitmap(await createImageBitmap(file)); } catch { /* only Safari decodes HEIC itself */ }
    return fromBitmap(await createImageBitmap(await heicDecode(await file.arrayBuffer())));
  }
  try {
    return fromBitmap(await createImageBitmap(file));
  } catch {
    throw Error(kind === 'avif' ? "this browser can't read AVIF" : 'not an image this browser can read');
  }
}
const fromBitmap = (b) => ({ image: b, width: b.width, height: b.height, vector: false });

function draw(src, width, height, fill) {
  const c = el('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, width, height); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src.image, 0, 0, width, height);
  return c;
}

function encode(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => {
    if (!b) reject(Error('too large for this browser; set a max width'));
    else if (b.type !== type) reject(Error(`this browser can't save ${EXT[type].toUpperCase()}`));
    else resolve(b);
  }, type, quality));
}

function thumb(src, max = 72) {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const c = draw(src, Math.max(1, Math.round(src.width * s)), Math.max(1, Math.round(src.height * s)));
  c.className = 'cv-thumb';
  return c;
}

/** Read files one at a time (big photos are heavy), reporting progress. */
async function readAll(files, statusId, onEach) {
  const list = [...files].slice(0, MAX_FILES);
  let failed = 0;
  for (const [i, file] of list.entries()) {
    status(statusId, `Reading ${i + 1} of ${list.length}…`);
    try { await onEach(file, await decodeImage(file)); } catch (e) { failed++; onEach(file, null, e); }
  }
  return { count: list.length, failed, skipped: files.length - list.length };
}

// ---------- images ----------

let images = []; // { file, src, name, blob?, error? }
let imgRun = 0;

function imgOptions() {
  const type = $('cv-img-format').value;
  return { type, quality: Number($('cv-img-quality').value) / 100, maxWidth: Number($('cv-img-width').value) || 0, fill: type === 'image/jpeg' ? $('cv-img-bg').value : null };
}

async function convertImages() {
  const run = ++imgRun;
  const o = imgOptions();
  document.querySelector('[data-cv-lossy]').hidden = o.type === 'image/png';
  document.querySelector('[data-cv-jpg]').hidden = o.type !== 'image/jpeg';
  const names = uniqueNames(images.map((it) => renameExt(it.file.name, EXT[o.type])));
  for (const [i, it] of images.entries()) {
    it.name = names[i];
    if (!it.src) continue;
    try {
      const { width, height } = it.src.vector && o.maxWidth ? { width: o.maxWidth, height: Math.max(1, Math.round((it.src.height * o.maxWidth) / it.src.width)) } : fitWidth(it.src.width, it.src.height, o.maxWidth);
      it.size = [width, height];
      it.blob = await encode(draw(it.src, width, height, o.fill), o.type, o.quality);
      it.error = null;
    } catch (e) { it.blob = null; it.error = e.message; }
    if (run !== imgRun) return; // options changed mid-way; the newer run takes over
  }
  renderImages();
}

function renderImages() {
  const out = $('cv-img-out');
  out.replaceChildren(...images.map((it) => {
    const row = el('div', undefined, 'cv-item');
    row.append(it.thumb || el('div', '?', 'cv-thumb cv-none'));
    const info = el('div', undefined, 'cv-info');
    info.append(el('strong', it.blob ? it.name : it.file.name));
    if (it.error) info.append(el('span', it.error, 'cv-err'));
    else if (it.blob) {
      const delta = it.blob.size - it.file.size;
      info.append(el('span', `${it.size.join(' × ')} · ${humanBytes(it.file.size)} → ${humanBytes(it.blob.size)}`, 'muted'),
        el('span', (delta <= 0 ? '−' : '+') + Math.round(Math.abs(delta) / it.file.size * 100) + '%', delta <= 0 ? 'pill ok' : 'pill'));
    }
    row.append(info);
    if (it.blob) {
      const b = el('button', 'Save', 'secondary small');
      b.type = 'button';
      b.onclick = () => saveBlob(it.name, it.blob);
      row.append(b);
    }
    return row;
  }));
  const ok = images.filter((it) => it.blob);
  $('cv-img-zip').disabled = !ok.length;
  if (!images.length) return status('cv-img-status', '');
  const total = ok.reduce((s, it) => s + it.blob.size, 0);
  const bad = images.length - ok.length;
  status('cv-img-status', `${ok.length} converted · ${humanBytes(total)}` + (bad ? ` · ${bad} failed` : ''), bad > 0 && !ok.length);
}

async function addImages(files) {
  if (!files?.length) return;
  const room = MAX_FILES - images.length;
  if (room <= 0) return status('cv-img-status', `Up to ${MAX_FILES} images at a time. Clear first.`, true);
  const { skipped } = await readAll([...files].slice(0, room), 'cv-img-status', (file, src, err) => {
    images.push({ file, src, thumb: src ? thumb(src) : null, error: err?.message });
  });
  await convertImages();
  if (skipped || files.length > room) status('cv-img-status', `Only the first ${MAX_FILES} images were added.`, true);
}

async function zipImages() {
  const ok = images.filter((it) => it.blob);
  const files = await Promise.all(ok.map(async (it) => ({ name: it.name, bytes: new Uint8Array(await it.blob.arrayBuffer()) })));
  saveBlob('images.zip', new Blob([zip(files)], { type: 'application/zip' }));
}

// ---------- images → PDF ----------

let pages = []; // { file, src, thumb, error }

function renderPages() {
  const out = $('cv-pdf-out');
  out.replaceChildren(...pages.map((p, i) => {
    const row = el('div', undefined, 'cv-item');
    row.append(el('span', String(i + 1), 'cv-num'), p.thumb || el('div', '?', 'cv-thumb cv-none'));
    const info = el('div', undefined, 'cv-info');
    info.append(el('strong', p.file.name), p.error ? el('span', p.error, 'cv-err') : el('span', `${p.src.width} × ${p.src.height}`, 'muted'));
    const ctl = el('div', undefined, 'actions tight');
    const btn = (label, title, fn, disabled) => { const b = el('button', label, 'secondary small'); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.disabled = disabled; b.onclick = fn; return b; };
    const move = (d) => { [pages[i], pages[i + d]] = [pages[i + d], pages[i]]; renderPages(); };
    ctl.append(btn('↑', 'Move up', () => move(-1), i === 0), btn('↓', 'Move down', () => move(1), i === pages.length - 1), btn('✕', 'Remove', () => { pages.splice(i, 1); renderPages(); }));
    row.append(info, ctl);
    return row;
  }));
  const ok = pages.filter((p) => p.src).length;
  $('cv-pdf-make').disabled = !ok;
  status('cv-pdf-status', pages.length ? `${ok} page${ok === 1 ? '' : 's'}` + (pages.length > ok ? ` · ${pages.length - ok} unreadable (skipped)` : '') : '');
}

async function addPages(files) {
  if (!files?.length) return;
  const room = MAX_FILES - pages.length;
  if (room <= 0) return status('cv-pdf-status', `Up to ${MAX_FILES} pages. Remove some first.`, true);
  await readAll([...files].slice(0, room), 'cv-pdf-status', (file, src, err) => {
    pages.push({ file, src, thumb: src ? thumb(src) : null, error: err?.message });
  });
  renderPages();
}

async function makePdf() {
  const ok = pages.filter((p) => p.src);
  const size = $('cv-pdf-size').value;
  const margin = $('cv-pdf-margin').checked ? 24 : 0;
  const quality = Number($('cv-pdf-quality').value) / 100;
  $('cv-pdf-make').disabled = true;
  try {
    const out = [];
    for (const [i, p] of ok.entries()) {
      status('cv-pdf-status', `Page ${i + 1} of ${ok.length}…`);
      const { width, height } = p.src;
      const jpeg = new Uint8Array(await (await encode(draw(p.src, width, height, '#ffffff'), 'image/jpeg', quality)).arrayBuffer());
      out.push({ jpeg, width, height, layout: pageLayout(width, height, size, margin) });
    }
    const base = ok.length === 1 ? ok[0].file.name : 'images.pdf';
    const bytes = pdf(out, base);
    saveBlob(renameExt(base, 'pdf'), new Blob([bytes], { type: 'application/pdf' }));
    status('cv-pdf-status', `${ok.length} page${ok.length === 1 ? '' : 's'} · ${humanBytes(bytes.length)}`);
  } catch (e) {
    status('cv-pdf-status', e.message, true);
  } finally {
    $('cv-pdf-make').disabled = false;
  }
}

// ---------- spreadsheets ----------

let XLSX, book = null, bookName = 'data';
const loadXlsx = async () => (XLSX ??= await import('/vendor/xlsx.mjs'));

function bookFromRows(rows) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  return wb;
}

async function readText(text, kind) {
  await loadXlsx();
  if (kind === 'json') {
    let value;
    try { value = JSON.parse(text); } catch (e) { throw Error('JSON: ' + e.message); }
    return bookFromRows(rowsFromJson(value));
  }
  return XLSX.read(text, { type: 'string', cellDates: true, FS: kind === 'tsv' ? '\t' : undefined });
}

async function openSheetFile(file) {
  if (!file) return;
  if (file.size > MAX_SHEET_BYTES) return status('cv-sheet-status', `Over ${humanBytes(MAX_SHEET_BYTES)}.`, true);
  status('cv-sheet-status', 'Reading…');
  try {
    await loadXlsx();
    const ext = (file.name.match(/\.(\w+)$/)?.[1] || '').toLowerCase();
    let wb;
    if (ext === 'json') wb = await readText(await file.text(), 'json');
    else if (['csv', 'tsv', 'txt'].includes(ext)) { const t = await file.text(); wb = await readText(t, ext === 'tsv' ? 'tsv' : pastedKind(t)); }
    else wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    $('cv-sheet-text').value = '';
    showBook(wb, file.name.replace(/\.[^.]+$/, ''));
  } catch (e) {
    showBook(null);
    status('cv-sheet-status', "Couldn't read that file: " + e.message, true);
  }
}

let pasteTimer;
function onPaste() {
  clearTimeout(pasteTimer);
  pasteTimer = setTimeout(async () => {
    const text = $('cv-sheet-text').value;
    if (!text.trim()) { showBook(null); return status('cv-sheet-status', ''); }
    try { showBook(await readText(text, pastedKind(text)), 'data'); } catch (e) { showBook(null); status('cv-sheet-status', e.message, true); }
  }, 250);
}

function showBook(wb, name = 'data') {
  book = wb;
  bookName = name;
  const pick = $('cv-sheet-pick');
  pick.replaceChildren(...(wb?.SheetNames || []).map((n) => el('option', n)));
  pick.hidden = !wb || wb.SheetNames.length < 2;
  document.querySelectorAll('[data-cv-save],[data-cv-copy]').forEach((b) => { b.disabled = !wb; });
  renderSheet();
}

const currentSheet = () => book.Sheets[$('cv-sheet-pick').value || book.SheetNames[0]];

function renderSheet() {
  const out = $('cv-sheet-out');
  if (!book) return out.replaceChildren();
  const rows = XLSX.utils.sheet_to_json(currentSheet(), { header: 1, defval: '', raw: false, blankrows: false });
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const pad = (r) => [...r, ...Array(width - r.length).fill('')];
  const wrap = el('div', undefined, 'table-wrap');
  if (rows.length) wrap.append(table(pad(rows[0]).map(String), rows.slice(1, PREVIEW_ROWS + 1).map(pad)));
  const sheets = book.SheetNames.length;
  status('cv-sheet-status', `${Math.max(0, rows.length - 1)} rows × ${width} columns` + (sheets > 1 ? ` · ${sheets} sheets` : '') + (rows.length > PREVIEW_ROWS + 1 ? ` · showing ${PREVIEW_ROWS}` : ''));
  out.replaceChildren(rows.length ? wrap : el('p', 'This sheet is empty.', 'muted'));
}

function sheetOutput(kind) {
  const ws = currentSheet();
  if (kind === 'csv') return XLSX.utils.sheet_to_csv(ws, { blankrows: false });
  if (kind === 'tsv') return XLSX.utils.sheet_to_csv(ws, { FS: '\t', blankrows: false });
  return JSON.stringify(XLSX.utils.sheet_to_json(ws, { defval: null }), null, 2);
}

function saveSheet(kind) {
  if (!book) return;
  const many = book.SheetNames.length > 1;
  const sheet = $('cv-sheet-pick').value || book.SheetNames[0];
  if (kind === 'xlsx') {
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true });
    return saveBlob(bookName + '.xlsx', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  }
  const mime = { csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json' }[kind];
  // A byte-order mark so Excel opens UTF-8 CSV with accents intact.
  const text = (kind === 'json' ? '' : '﻿') + sheetOutput(kind);
  saveBlob(sheetFileName(bookName, sheet, many) + '.' + kind, new Blob([text], { type: mime + ';charset=utf-8' }));
}

// ---------- Markdown ----------

const MD_SAMPLE = `# Release notes

Some **bold**, some *italic*, and \`inline code\`.

- [x] Tables
- [x] Task lists
- [ ] Coffee

| Plan | Seats | Price |
|------|------:|------:|
| Team | 5 | $40 |
| Pro  | 20 | $150 |

\`\`\`js
console.log('hello');
\`\`\`

> Quotes work too. [Links](https://example.com) as well.
`;

let marked;
const loadMarked = async () => (marked ??= (await import('/vendor/marked.esm.js')).marked);

const DROP = 'script,style,iframe,frame,frameset,object,embed,link,meta,base,form,input:not([type=checkbox]),button,textarea,select,template,noscript';
/** Markdown can carry raw HTML; keep the markup, drop anything that runs or loads. */
function sanitize(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.body.querySelectorAll(DROP).forEach((n) => n.remove());
  for (const node of doc.body.querySelectorAll('*')) {
    for (const { name, value } of [...node.attributes]) {
      const url = /^(href|src|xlink:href|action|formaction|srcset|poster)$/i.test(name);
      if (/^on/i.test(name) || name === 'style' || (url && /^\s*(javascript|vbscript|data):/i.test(value) && !/^\s*data:image\/(png|jpe?g|gif|webp);/i.test(value))) node.removeAttribute(name);
    }
  }
  return doc.body;
}

let mdTimer, mdHtml = '';
function renderMarkdown() {
  clearTimeout(mdTimer);
  mdTimer = setTimeout(async () => {
    try {
      const body = sanitize((await loadMarked()).parse($('cv-md-in').value, { gfm: true, async: false }));
      mdHtml = body.innerHTML;
      $('cv-md-out').replaceChildren(...body.childNodes);
    } catch (e) {
      $('cv-md-out').replaceChildren(el('p', 'Markdown failed to load: ' + e.message, 'cv-err'));
    }
  }, 120);
}

function htmlPage(body) {
  const title = ($('cv-md-in').value.match(/^#\s+(.+)$/m)?.[1] || 'Document').replace(/[<&>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>${title}</title>\n<style>body{max-width:46rem;margin:2rem auto;padding:0 1rem;font:16px/1.6 system-ui,sans-serif;color:#222}pre{background:#f4f4f4;padding:.8rem;overflow:auto}code{font-family:ui-monospace,monospace}table{border-collapse:collapse}th,td{border:1px solid #ccc;padding:.3rem .6rem}blockquote{margin:0;padding-left:1rem;border-left:3px solid #ccc;color:#555}img{max-width:100%}</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

// ---------- wiring ----------

function dropZone(panel, onFiles) {
  panel.addEventListener('dragover', (e) => { e.preventDefault(); panel.classList.add('dropping'); });
  panel.addEventListener('dragleave', (e) => { if (!panel.contains(e.relatedTarget)) panel.classList.remove('dropping'); });
  panel.addEventListener('drop', (e) => { e.preventDefault(); panel.classList.remove('dropping'); onFiles(e.dataTransfer.files); });
}

function fileInput(id, onFiles) {
  $(id).addEventListener('change', (e) => { onFiles(e.target.files); e.target.value = ''; });
}

function setMode(mode) {
  document.querySelectorAll('[data-cv]').forEach((n) => { n.hidden = n.dataset.cv !== mode; });
  if (mode === 'sheet') loadXlsx().catch(() => status('cv-sheet-status', 'Spreadsheet engine failed to load. Run npm run build before deploying.', true));
  if (mode === 'md') renderMarkdown();
}

export function init() {
  const q = (sel) => document.querySelector('#convert ' + sel);
  document.querySelectorAll('input[name="cv-mode"]').forEach((r) => r.addEventListener('change', () => setMode(r.value)));

  // Images
  fileInput('cv-img-files', addImages);
  dropZone(q('[data-cv="image"]'), addImages);
  for (const id of ['cv-img-format', 'cv-img-bg']) $(id).addEventListener('change', convertImages);
  $('cv-img-width').addEventListener('change', convertImages);
  $('cv-img-quality').addEventListener('input', () => { $('cv-img-quality-out').textContent = $('cv-img-quality').value; });
  $('cv-img-quality').addEventListener('change', convertImages);
  $('cv-img-zip').onclick = zipImages;
  $('cv-img-clear').onclick = () => { images = []; imgRun++; renderImages(); };

  // PDF
  fileInput('cv-pdf-files', addPages);
  dropZone(q('[data-cv="pdf"]'), addPages);
  $('cv-pdf-quality').addEventListener('input', () => { $('cv-pdf-quality-out').textContent = $('cv-pdf-quality').value; });
  $('cv-pdf-make').onclick = makePdf;
  $('cv-pdf-clear').onclick = () => { pages = []; renderPages(); };

  // Spreadsheet
  fileInput('cv-sheet-file', (f) => openSheetFile(f[0]));
  dropZone(q('[data-cv="sheet"]'), (f) => openSheetFile(f[0]));
  $('cv-sheet-text').addEventListener('input', onPaste);
  $('cv-sheet-pick').addEventListener('change', renderSheet);
  document.querySelectorAll('[data-cv-save]').forEach((b) => b.addEventListener('click', () => saveSheet(b.dataset.cvSave)));
  document.querySelectorAll('[data-cv-copy]').forEach((b) => b.addEventListener('click', () => book && copyWithFeedback(b, sheetOutput(b.dataset.cvCopy))));

  // Markdown
  $('cv-md-in').value = MD_SAMPLE;
  $('cv-md-in').addEventListener('input', renderMarkdown);
  fileInput('cv-md-file', async (f) => { if (f[0]) { $('cv-md-in').value = await f[0].text(); renderMarkdown(); } });
  dropZone(q('[data-cv="md"]'), async (f) => { if (f[0]) { $('cv-md-in').value = await f[0].text(); renderMarkdown(); } });
  $('cv-md-copy').onclick = (e) => copyWithFeedback(e.currentTarget, mdHtml);
  $('cv-md-save').onclick = () => saveBlob('document.html', new Blob([htmlPage(mdHtml)], { type: 'text/html;charset=utf-8' }));
}
