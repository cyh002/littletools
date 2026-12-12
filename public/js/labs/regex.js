// Regex: live matching, capture groups, replace preview, a cheatsheet and share links.
import { $, el, status, table } from '../ui.js?v=4';

import { CREDENTIALS, ALL_SECRETS, SECRET_FLAGS } from '../credential-patterns.js?v=1';

const PRESETS = {
  email: '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}',
  url: 'https?://[^\\s]+',
  date: '\\b\\d{4}-\\d{2}-\\d{2}\\b',
  time: '\\b([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d)?\\b',
  uuid: '\\b[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\\b',
  ipv4: '\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b',
  sgphone: '(?:\\+65[ -]?)?[689]\\d{3}[ -]?\\d{4}\\b',
  postal: '\\b\\d{6}\\b',
  hex: '#(?:[0-9a-fA-F]{3}){1,2}\\b',
  logline: '^(?<time>\\S+) (?<level>INFO|WARN|ERROR) (?<msg>.*)$',
  digits: '\\d+',
  whitespace: '\\s+',
};

// [token, what it means] — clicking a token inserts it at the cursor.
const CHEATSHEET = [
  ['.', 'any character'], ['\\d', 'digit'], ['\\w', 'word char'], ['\\s', 'whitespace'],
  ['\\b', 'word boundary'], ['^', 'line/text start'], ['$', 'line/text end'], ['[abc]', 'one of'],
  ['[^abc]', 'none of'], ['a|b', 'either'], ['(…)', 'capture group'], ['(?<name>…)', 'named group'],
  ['(?:…)', 'group, no capture'], ['*', '0 or more'], ['+', '1 or more'], ['?', 'optional / lazy'],
  ['{2,4}', '2 to 4 times'], ['(?=…)', 'followed by'], ['(?!…)', 'not followed by'], ['(?<=…)', 'preceded by'],
];

const TIMEOUT_MS = 1000;
let worker, timer, debounce;

const flags = () => [...document.querySelectorAll('#regex .flags input:checked')].map((n) => n.value).join('');

function run() {
  clearTimeout(timer);
  worker?.terminate();
  const w = (worker = new Worker('/js/regex-worker.js?v=4', { type: 'module' }));
  const text = $('sample').value;
  const replaceOn = $('regex-replace-on').checked;
  status('regex-status', 'Matching…');

  timer = setTimeout(() => {
    w.terminate();
    status('regex-status', 'Timed out after 1 s. The pattern may backtrack badly (try fewer nested * or +).', true);
  }, TIMEOUT_MS);

  w.onerror = () => {
    clearTimeout(timer);
    w.terminate();
    status('regex-status', 'Regex worker failed to load.', true);
  };

  w.onmessage = ({ data }) => {
    clearTimeout(timer);
    w.terminate();
    $('regex-highlight').replaceChildren();
    $('regex-results').replaceChildren();
    $('regex-replaced').textContent = '';
    if (data.error) return status('regex-status', data.error, true);
    render(text, data);
    $('regex-replaced').textContent = data.replaced ?? '';
    const n = data.matches.length;
    if (!n && data.capped) return status('regex-status', 'The matches exceed the preview limit.');
    status('regex-status', n === 0 ? 'No matches.' : `${n}${data.capped ? '+' : ''} match${n === 1 && !data.capped ? '' : 'es'}`);
  };

  w.postMessage({ pattern: $('pattern').value, flags: flags(), text, replacement: replaceOn ? $('replacement').value : undefined });
}

function render(text, { matches, capped }) {
  // Highlighted text: plain text between <mark>s, alternating two tones so neighbours are distinguishable.
  const preview = $('regex-highlight');
  let pos = 0;
  matches.forEach((m, i) => {
    preview.append(document.createTextNode(text.slice(pos, m.index)));
    const mark = el('mark', m.text || '∅', i % 2 ? 'alt' : '');
    mark.title = m.kind ? (CREDENTIALS.find(r => r.id === m.kind)?.label || m.kind) : `#${i + 1} at ${m.index}`;
    if (m.kind) {
      const groups = [...new Set(CREDENTIALS.map(r => r.group))];
      const kind = CREDENTIALS.find(r => r.id === m.kind);
      if (kind) mark.dataset.secretGroup = String(groups.indexOf(kind.group));
    }
    preview.append(mark);
    pos = m.index + m.text.length;
  });
  preview.append(document.createTextNode(text.slice(pos)));

  // Groups as a table: one row per match, one column per group.
  const results = $('regex-results');
  if (!matches.length) {
    if (!capped) results.append(el('p', 'Nothing matched yet.', 'muted'));
    return;
  }
  if (matches.some(m => m.kind)) {
    const wrap = el('div', undefined, 'table-wrap');
    wrap.append(table(['#', 'at', 'Credential type', 'match'], matches.slice(0, 200).map((m,i) => [i+1,m.index,CREDENTIALS.find(r => r.id === m.kind)?.label || m.kind,m.text])));
    results.append(wrap);
    if (matches.length > 200) results.append(el('p', 'Showing the first 200 rows.', 'muted'));
    return;
  }
  const named = matches[0].named ? Object.keys(matches[0].named) : [];
  // Named groups are also numbered; when every group has a name, show just the names.
  const numbered = named.length && named.length === matches[0].groups.length ? 0 : matches[0].groups.length;
  const columns = ['#', 'at', 'match', ...Array.from({ length: numbered }, (_, i) => `$${i + 1}`), ...named.map((n) => `<${n}>`)];
  const rows = matches.slice(0, 200).map((m, i) => [i + 1, m.index, m.text, ...m.groups.slice(0, numbered).map((g) => g ?? null), ...named.map((n) => m.named?.[n] ?? null)]);
  const wrap = el('div', undefined, 'table-wrap');
  wrap.append(table(columns, rows));
  results.append(wrap);
  if (matches.length > 200) results.append(el('p', 'Showing the first 200 rows.', 'muted'));
}

const schedule = () => {
  clearTimeout(debounce);
  debounce = setTimeout(run, 180);
};

function shareUrl() {
  const p = new URLSearchParams({ p: $('pattern').value, f: flags() });
  // Never include sample or replacement text in newly generated links.
  const url = new URL(location.href);
  url.hash = 'regex?' + p.toString();
  return url.href;
}

function readHash() {
  const [id, query] = location.hash.slice(1).split('?');
  if (id !== 'regex' || !query) return;
  const p = new URLSearchParams(query);
  if (p.has('p')) $('pattern').value = p.get('p');
  if (p.has('t')) $('sample').value = p.get('t');
  if (p.has('f')) document.querySelectorAll('#regex .flags input').forEach((n) => { n.checked = p.get('f').includes(n.value); });
  if (p.has('r')) {
    $('regex-replace-on').checked = true;
    $('replacement').value = p.get('r');
  }
}

function insertAtCursor(input, token) {
  const text = token.replace('…', '');
  const { selectionStart: s = input.value.length, selectionEnd: e = s } = input;
  input.setRangeText(text, s, e, 'end');
  // Put the caret inside empty brackets/groups so typing continues naturally.
  if (token.includes('…')) input.selectionStart = input.selectionEnd = s + token.indexOf('…');
  input.focus();
  schedule();
}

function toggleReplace() {
  const on = $('regex-replace-on').checked;
  $('regex-replace-box').hidden = $('regex-replaced-box').hidden = !on;
  schedule();
}

// Regex copying intentionally bypasses Scratchpad history.
async function privateCopy(btn, text) {
  if (!btn.dataset.copyLabel) btn.dataset.copyLabel = btn.textContent;
  clearTimeout(btn._copyTimer);
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied ✓'; }
  catch { btn.textContent = 'Copy failed'; }
  btn._copyTimer = setTimeout(() => { btn.textContent = btn.dataset.copyLabel; }, 1200);
}
const literal = (pattern, f) => new RegExp(pattern, f).toString();
function loadCredential(pattern) {
  $('preset').value = '';
  $('pattern').value = pattern;
  document.querySelectorAll('#regex .flags input').forEach(n => { n.checked = SECRET_FLAGS.includes(n.value); });
  schedule();
}
function initCredentials() {
  const list = $('regex-credentials');
  const search = $('regex-credential-search');
  $('regex-all-secrets').onclick = () => loadCredential(ALL_SECRETS);
  $('regex-all-copy').onclick = e => privateCopy(e.currentTarget, literal(ALL_SECRETS, SECRET_FLAGS));
  function renderRows() {
    const q = search.value.toLowerCase().trim();
    list.replaceChildren();
    const filtered = CREDENTIALS.filter(r => (r.label + ' ' + r.group + ' ' + r.id).toLowerCase().includes(q));
    for (const group of new Set(filtered.map(r => r.group))) {
      const section = el('details', undefined, 'credential-section');
      section.open = !!q;
      const entries = filtered.filter(r => r.group === group);
      section.append(el('summary', group + ' (' + entries.length + ')'));
      for (const r of entries) {
        const line = el('div', undefined, 'credential-row');
        const load = el('button', r.label, 'secondary small credential-load');
        load.type = 'button'; load.onclick = () => loadCredential(r.pattern);
        const copy = el('button', 'Copy', 'secondary small');
        copy.type = 'button'; copy.setAttribute('aria-label', 'Copy ' + r.label + ' regex');
        copy.onclick = () => privateCopy(copy, literal(r.pattern, SECRET_FLAGS));
        line.append(load, copy); section.append(line);
      }
      list.append(section);
    }
    if (!filtered.length) list.append(el('p', 'No matching patterns.', 'muted'));
  }
  search.addEventListener('input', renderRows);
  renderRows();
}
export function init() {
  readHash();
  initCredentials();
  const sheet = $('regex-cheatsheet');
  for (const [token, meaning] of CHEATSHEET) {
    const b = el('button', undefined, 'token');
    b.type = 'button';
    b.append(el('code', token), el('span', meaning));
    b.addEventListener('click', () => insertAtCursor($('pattern'), token));
    sheet.append(b);
  }
  $('preset').onchange = () => {
    const v = PRESETS[$('preset').value];
    if (v) {
      $('pattern').value = v;
      // Line-based presets need the m flag to anchor each line.
      if (v.startsWith('^')) document.querySelector('#regex .flags input[value=m]').checked = true;
    }
    schedule();
  };
  for (const id of ['pattern', 'sample', 'replacement']) $(id).addEventListener('input', schedule);
  document.querySelectorAll('#regex .flags input').forEach((n) => n.addEventListener('change', schedule));
  $('regex-replace-on').addEventListener('change', toggleReplace);
  $('regex-copy').onclick = (e) => privateCopy(e.currentTarget, `/${$('pattern').value}/${flags()}`);
  $('regex-share').onclick = (e) => privateCopy(e.currentTarget, shareUrl());
  $('regex-clear').onclick = () => { $('sample').value = ''; $('sample').focus(); schedule(); };
  $('regex-copy-out').onclick = (e) => privateCopy(e.currentTarget, $('regex-replaced').textContent);
  $('regex-replace-box').hidden = $('regex-replaced-box').hidden = !$('regex-replace-on').checked;
  run();
}
