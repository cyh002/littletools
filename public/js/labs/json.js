// 03 JSON: format, minify, sort keys, find where it's broken, and pull values out by path.
import { $, el, status, copyWithFeedback, onSubmitKey, download } from '../ui.js';

const SAMPLE = '{"order":{"id":"ord_1042","status":"paid","total":182.5,"currency":"SGD","items":[{"sku":"KB-75","qty":1,"price":149},{"sku":"CAP-PBT","qty":1,"price":33.5}],"customer":{"name":"Sample Buyer","country":"SG"},"tags":["gift","express"],"shipped_at":null}}';

/** Line and column of a JSON.parse error, from the "position N" in its message. */
function where(text, message) {
  const m = /position (\d+)/.exec(message) || /column (\d+)/.exec(message);
  if (!m) return null;
  const pos = Math.min(Number(m[1]), text.length);
  const before = text.slice(0, pos);
  const line = before.split('\n').length;
  const col = pos - before.lastIndexOf('\n');
  return { pos, line, col };
}

/** Common copy-paste mistakes we can explain in plain words. */
function hint(text) {
  if (/,\s*[}\]]/.test(text)) return 'There is a trailing comma before a } or ]. JSON does not allow those.';
  if (/'[^']*'\s*:/.test(text)) return 'Keys use single quotes. JSON needs "double quotes".';
  if (/[{,]\s*[A-Za-z_]\w*\s*:/.test(text)) return 'A key is missing its quotes, e.g. {name: 1} should be {"name": 1}.';
  if (/\/\/|\/\*/.test(text)) return 'JSON has no comments. Remove // or /* */ lines.';
  if (/\bNaN\b|\bundefined\b|\bInfinity\b/.test(text)) return 'NaN, undefined and Infinity are JavaScript, not JSON. Use null.';
  return '';
}

function parse() {
  const text = $('json-in').value;
  if (!text.trim()) throw Error('Paste some JSON first.');
  try {
    return JSON.parse(text);
  } catch (e) {
    const at = where(text, e.message);
    const extra = hint(text);
    const err = Error((at ? `Line ${at.line}, column ${at.col}: ` : '') + e.message.replace(/ in JSON at position \d+.*$/s, '').replace(/, .*is not valid JSON$/s, '') + (extra ? ` · ${extra}` : ''));
    err.at = at;
    throw err;
  }
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

function stats(v) {
  let keys = 0, depth = 0, values = 0;
  const walk = (x, d) => {
    depth = Math.max(depth, d);
    if (Array.isArray(x)) x.forEach((y) => walk(y, d + 1));
    else if (x && typeof x === 'object') for (const [, y] of Object.entries(x)) { keys++; walk(y, d + 1); }
    else values++;
  };
  walk(v, 0);
  return `${keys} keys · ${values} values · depth ${depth}`;
}

/**
 * Read a value by a simple path: order.items[0].sku, items[*].sku, or ["odd key"].
 * [*] maps over every element of an array.
 */
export function getPath(value, path) {
  const tokens = [];
  const re = /\.?([A-Za-z_$][\w$-]*)|\[(\d+|\*)\]|\["((?:[^"\\]|\\.)*)"\]/gy;
  let m;
  const p = path.trim().replace(/^\$\.?/, '');
  while (re.lastIndex < p.length) {
    m = re.exec(p);
    if (!m) throw Error(`Can't read the path near "${p.slice(re.lastIndex)}"`);
    tokens.push(m[1] ?? (m[2] === '*' ? '*' : m[2] !== undefined ? Number(m[2]) : JSON.parse(`"${m[3]}"`)));
  }
  const step = (vals, t) => vals.flatMap((v) => {
    if (t === '*') return Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : [];
    return v != null && Object.hasOwn(Object(v), t) ? [v[t]] : [];
  });
  const out = tokens.reduce(step, [value]);
  return tokens.includes('*') ? out : out[0];
}

function renderTree(value, key, comma = '', depth = 0) {
  const row = el('div');
  if (key !== undefined) row.append(el('span', JSON.stringify(key), 'json-key'), ': ');

  if (value === null || typeof value !== 'object') {
    const type = value === null ? 'null' : typeof value;
    row.append(el('span', JSON.stringify(value), 'json-' + type), comma);
    return row;
  }

  const array = Array.isArray(value);
  const entries = Object.entries(value);
  const [start, end] = array ? ['[', ']'] : ['{', '}'];
  if (!entries.length) {
    row.append(start + end + comma);
    return row;
  }

  const details = el('details');
  details.open = depth < 2;
  const summary = el('summary');
  summary.append(...row.childNodes, start);
  const count = entries.length;
  const noun = array ? 'item' : 'key';
  summary.append(el('span', ` ${count} ${noun}${count === 1 ? '' : 's'} `, 'json-count'),
    el('span', end + comma, 'json-count'));

  const children = el('div', undefined, 'json-children');
  entries.forEach(([name, child], index) => {
    children.append(renderTree(child, array ? undefined : name, index < count - 1 ? ',' : '', depth + 1));
  });
  details.append(summary, children, el('div', end + comma));
  return details;
}

function setView(raw) {
  $('json-out').hidden = !raw;
  $('json-tree').hidden = raw;
  $('json-view').textContent = raw ? 'Show tree' : 'Show raw';
  $('json-expand').hidden = raw;
  $('json-collapse').hidden = raw;
}

function show(output, value, raw = false) {
  const tree = $('json-tree');
  tree.replaceChildren(renderTree(JSON.parse(output)));
  const foldable = Boolean(tree.querySelector('details'));
  $('json-expand').disabled = !foldable;
  $('json-collapse').disabled = !foldable;
  $('json-out').value = output;
  setView(raw);
  $('json-stats').textContent = `${stats(value)} · ${new TextEncoder().encode(output).length.toLocaleString()} bytes`;
  $('json-in').removeAttribute('aria-invalid');
}

function apply(kind) {
  try {
    const v = parse();
    const indent = $('json-indent').value === 'tab' ? '\t' : Number($('json-indent').value);
    if (kind === 'format') show(JSON.stringify(v, null, indent), v);
    if (kind === 'minify') show(JSON.stringify(v), v, true);
    if (kind === 'sort') show(JSON.stringify(sortKeys(v), null, indent), v);
    if (kind === 'escape') show(JSON.stringify(JSON.stringify(v)), v); // as a string literal, for embedding
    status('json-status', 'Valid JSON.');
    query();
  } catch (e) {
    $('json-in').setAttribute('aria-invalid', 'true');
    status('json-status', e.message, true);
    if (e.at) { // jump the caret to the problem
      $('json-in').focus();
      $('json-in').setSelectionRange(e.at.pos, Math.min(e.at.pos + 1, $('json-in').value.length));
    }
  }
}

function query() {
  const path = $('json-path').value;
  if (!path.trim()) return $('json-path-out').replaceChildren();
  try {
    const v = getPath(parse(), path);
    $('json-path-out').textContent = v === undefined ? '(nothing at that path)' : JSON.stringify(v, null, 2);
    status('json-path-status', '');
  } catch (e) {
    status('json-path-status', e.message, true);
  }
}

export function init() {
  $('json-in').value = SAMPLE;
  for (const k of ['format', 'minify', 'sort', 'escape']) $('json-' + k).onclick = () => apply(k);
  onSubmitKey($('json-in'), () => apply('format'));
  $('json-indent').onchange = () => apply('format');
  $('json-path').addEventListener('input', query);
  $('json-view').onclick = () => setView($('json-out').hidden);
  for (const [action, open] of [['expand', true], ['collapse', false]]) {
    $('json-' + action).onclick = () => {
      for (const branch of $('json-tree').querySelectorAll('details')) branch.open = open;
    };
  }
  $('json-copy').onclick = (e) => copyWithFeedback(e.currentTarget, $('json-out').value);
  $('json-download').onclick = () => download('data.json', $('json-out').value, 'application/json');
  $('json-swap').onclick = () => { if ($('json-out').value) { $('json-in').value = $('json-out').value; apply('format'); } };
  // Formatting on paste saves a click most of the time.
  $('json-in').addEventListener('paste', () => setTimeout(() => apply('format'), 0));
  apply('format');
}
