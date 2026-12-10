// Data blocks in Scratchpad notes: ```csv customers … ``` fences that tools can save to and load from.
// Pure functions, tested in node. The Scratchpad module owns the notes; this only reads and rewrites text.
import {fencedBlocks} from './scratch-code.js?v=2';

export const DATA_LANGS = ['csv', 'tsv', 'json'];
const NAME = /^[A-Za-z0-9_.-]{1,40}$/;

/** A name usable after the fence language: letters, digits, _ . - (spaces become _). */
export function blockName(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40);
  return s || 'data';
}

/** Every closed ```csv / ```tsv / ```json block in a note, with its name from the fence line (```csv customers). */
export function dataBlocks(source) {
  const out = [];
  for (const b of fencedBlocks(source)) {
    const lang = b.lang.toLowerCase();
    if (!DATA_LANGS.includes(lang)) continue;
    const lineStart = source.lastIndexOf('\n', b.start - 2) + 1;
    const info = source.slice(lineStart, b.start).trim().replace(/^(`{3,}|~{3,})\s*/, '').slice(b.lang.length).trim();
    const name = NAME.test(info) ? info : '';
    const body = b.raw.replace(/\r?\n$/, '');
    const fenceStart = lineStart, fenceEnd = source.indexOf('\n', b.end) === -1 ? source.length : source.indexOf('\n', b.end) + 1;
    out.push({ lang, name, body, start: fenceStart, end: fenceEnd });
  }
  return out;
}

function fenceFor(body) {
  let longest = 0;
  for (const m of body.matchAll(/`{3,}/g)) longest = Math.max(longest, m[0].length);
  return '`'.repeat(Math.max(3, longest + 1));
}

/**
 * The note text with a named data block added at the end, or the block of the same language and name replaced in place.
 * Returns { text, replaced }.
 */
export function withBlock(source, lang, name, body) {
  const fence = fenceFor(body);
  const block = fence + lang + ' ' + name + '\n' + body.replace(/\r?\n$/, '') + '\n' + fence + '\n';
  const same = dataBlocks(source).find((b) => b.lang === lang && b.name === name);
  if (same) return { text: source.slice(0, same.start) + block + source.slice(same.end), replaced: true };
  const sep = !source ? '' : source.endsWith('\n\n') ? '' : source.endsWith('\n') ? '\n' : '\n\n';
  return { text: source + sep + block, replaced: false };
}

// ---------- Copy history: the last copies made with any Copy button, newest first, tab memory only ----------
export const HISTORY_MAX = 20, HISTORY_LIMIT = 20000;

/** csv, tsv, json or text, from the copied text itself. */
export function guessLang(text) {
  const t = String(text).trim();
  if (/^[[{]/.test(t)) { try { JSON.parse(t); return 'json'; } catch { /* not JSON */ } }
  const lines = t.split(/\r?\n/);
  if (lines.length > 1 && lines[0].includes('\t')) return 'tsv';
  if (lines.length > 1 && lines[0].includes(',')) return 'csv';
  return 'text';
}

/** A new history list with this copy on top. Repeating the latest copy only refreshes its time. Oversized copies keep a stub. */
export function addHistory(list, text, source, time = Date.now()) {
  if (!text) return list;
  if (list[0] && list[0].text === text) return [{ ...list[0], source, time }, ...list.slice(1)];
  const entry = text.length > HISTORY_LIMIT ? { source, time, size: text.length, tooLarge: true } : { source, time, size: text.length, text, lang: guessLang(text) };
  return [entry, ...list].slice(0, HISTORY_MAX);
}

/** "14:02" in the viewer's clock. */
export const clock = (time) => new Date(time).toTimeString().slice(0, 5);
