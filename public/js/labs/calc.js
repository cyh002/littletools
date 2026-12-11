// Calc: a notepad calculator. Each line is a sum, the answer shows beside it, and lines can name
// values for later lines. Also totals a pasted column of numbers. Everything stays in this tab.
import { $, el, status, copyWithFeedback, table, recordCopy } from '../ui.js?v=4';

const SAMPLE = `# Seat pricing
seats = 250
price = $45
monthly = seats * price
annual = monthly * 12
discounted = 15% off annual
per seat per month = discounted / seats / 12

# Token cost
tokens = 40k * 22 * 250
cost = tokens / 1M * $3
cost + 20%

# Sums stop at a blank line
$1,200
$350.50
$89.99
sum`;

// ---------- engine (pure, exported for tests) ----------

const CURRENCIES = '$€£¥₹';
const SUFFIX = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, mn: 1e6, b: 1e9, B: 1e9, bn: 1e9, T: 1e12 };
const SCALE_WORDS = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
const FUNCTIONS = {
  round: (x, d = 0) => { const f = 10 ** d; return Math.round(x * f) / f; },
  floor: Math.floor, ceil: Math.ceil, abs: Math.abs, sqrt: Math.sqrt,
  min: Math.min, max: Math.max, log: Math.log10, ln: Math.log,
};
const BLOCK_WORDS = { sum: 'sum', total: 'sum', avg: 'avg', average: 'avg', mean: 'avg' };
const PREV_WORDS = new Set(['prev', 'ans', 'last']);
const RESERVED = new Set(['of', 'off', 'on', 'pi', ...Object.keys(FUNCTIONS), ...Object.keys(BLOCK_WORDS), ...PREV_WORDS]);

const NUMBER = /^(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i;

export function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const ws = rest.match(/^\s+/);
    if (ws) { i += ws[0].length; continue; }
    const num = rest.match(NUMBER);
    if (num) {
      let value = Number(num[0].replace(/,/g, ''));
      i += num[0].length;
      const tail = src.slice(i);
      const suf = tail.match(/^(mn|bn|[kKmMbBT])(?![\p{L}\p{N}_])/u);
      const word = tail.match(/^\s*(thousand|million|billion|trillion)(?![\p{L}\p{N}_])/iu);
      if (suf) { value *= SUFFIX[suf[1]]; i += suf[0].length; }
      else if (word) { value *= SCALE_WORDS[word[1].toLowerCase()]; i += word[0].length; }
      out.push({ t: 'num', v: value });
      continue;
    }
    const id = rest.match(/^[\p{L}_][\p{L}\p{N}_]*/u);
    if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
    const ch = rest[0];
    if (CURRENCIES.includes(ch)) { out.push({ t: 'cur', v: ch }); i += 1; continue; }
    const op = { '×': '*', '÷': '/', '*': '*', '/': '/', '+': '+', '-': '-', '−': '-', '^': '^', '(': '(', ')': ')', ',': ',', '%': '%' }[ch];
    if (op) { out.push({ t: 'op', v: op }); i += 1; continue; }
    throw Error(`Unexpected "${ch}"`);
  }
  return out;
}

const plain = (v) => ({ v, cur: null, pct: false });

function combineCur(a, b, op) {
  if (a.cur && b.cur && a.cur !== b.cur) throw Error(`Can't mix ${a.cur} and ${b.cur}`);
  if (op === '/' && a.cur && b.cur) return null; // $ / $ is a plain ratio
  if (op === '/' && !a.cur) return null; // 100 / $5 is a count, not money
  return a.cur || b.cur;
}

/** Parse and evaluate one expression. ctx: { lookup(nameWords) -> {value, length} | null, block(kind), prev }. */
export function evaluate(src, ctx) {
  const tokens = tokenize(src);
  let pos = 0;
  const flags = { aggregate: false };
  const peek = (t, v) => tokens[pos] && tokens[pos].t === t && (v === undefined || tokens[pos].v === v);
  const take = (t, v) => (peek(t, v) ? tokens[pos++] : null);
  const isWord = (w) => peek('id') && tokens[pos].v.toLowerCase() === w;

  function additive() {
    let left = ofExpr();
    while (peek('op', '+') || peek('op', '-')) {
      const op = tokens[pos++].v;
      const right = ofExpr();
      if (right.pct && !left.pct) {
        // 100 + 20% means 120; $50 - 10% means $45
        left = { v: left.v * (op === '+' ? 1 + right.v : 1 - right.v), cur: left.cur, pct: false };
      } else {
        if (left.pct !== right.pct) throw Error('Add a percentage to an amount, not the other way round');
        left = { v: op === '+' ? left.v + right.v : left.v - right.v, cur: combineCur(left, right, op), pct: left.pct };
      }
    }
    return left;
  }

  function ofExpr() {
    let left = multiplicative();
    while (isWord('of') || isWord('off') || isWord('on')) {
      const word = tokens[pos++].v.toLowerCase();
      if (!left.pct) throw Error(`Use a percentage before "${word}", like 15% ${word} …`);
      const right = multiplicative();
      const factor = { of: left.v, off: 1 - left.v, on: 1 + left.v }[word];
      left = { v: right.v * factor, cur: right.cur, pct: right.pct };
    }
    return left;
  }

  function multiplicative() {
    let left = unary();
    while (peek('op', '*') || peek('op', '/')) {
      const op = tokens[pos++].v;
      const right = unary();
      if (op === '/' && right.v === 0) throw Error('Division by zero');
      left = { v: op === '*' ? left.v * right.v : left.v / right.v, cur: combineCur(left, right, op), pct: left.pct && right.pct };
    }
    return left;
  }

  function unary() {
    if (take('op', '-')) { const x = unary(); return { ...x, v: -x.v }; }
    if (take('op', '+')) return unary();
    return power();
  }

  function power() {
    const base = postfix();
    if (take('op', '^')) {
      const exp = unary();
      return { v: base.v ** exp.v, cur: base.cur, pct: false };
    }
    return base;
  }

  function postfix() {
    const x = primary();
    if (take('op', '%')) {
      if (x.pct) throw Error('Already a percentage');
      return { v: x.v / 100, cur: x.cur, pct: !x.cur };
    }
    return x;
  }

  function primary() {
    const cur = take('cur');
    if (cur) {
      const x = postfix();
      if (x.cur && x.cur !== cur.v) throw Error(`Can't mix ${cur.v} and ${x.cur}`);
      return { v: x.v, cur: cur.v, pct: false };
    }
    const num = take('num');
    if (num) return plain(num.v);
    if (take('op', '(')) {
      const x = additive();
      if (!take('op', ')')) throw Error('Missing )');
      return x;
    }
    if (peek('id')) {
      const word = tokens[pos].v;
      const lower = word.toLowerCase();
      // Named values first, longest multi-word name wins: "per seat price" before "per".
      const words = [];
      for (let j = pos; j < tokens.length && tokens[j].t === 'id'; j++) words.push(tokens[j].v.toLowerCase());
      const found = ctx.lookup(words);
      if (found) { pos += found.length; return found.value; }
      pos++;
      if (FUNCTIONS[lower] && peek('op', '(')) {
        pos++;
        const args = [];
        if (!peek('op', ')')) {
          do args.push(additive()); while (take('op', ','));
        }
        if (!take('op', ')')) throw Error('Missing ) after ' + lower + '(');
        const curs = [...new Set(args.map((a) => a.cur).filter(Boolean))];
        if (curs.length > 1) throw Error(`Can't mix ${curs.join(' and ')}`);
        const keepCur = lower === 'round' || lower === 'floor' || lower === 'ceil' || lower === 'abs' || lower === 'min' || lower === 'max';
        return { v: FUNCTIONS[lower](...args.map((a) => a.v)), cur: keepCur ? args[0]?.cur ?? null : null, pct: false };
      }
      if (lower === 'pi') return plain(Math.PI);
      if (BLOCK_WORDS[lower]) { flags.aggregate = true; return ctx.block(BLOCK_WORDS[lower]); }
      if (PREV_WORDS.has(lower)) {
        if (!ctx.prev) throw Error(`No line above for "${lower}"`);
        return ctx.prev;
      }
      throw Error(`Unknown name "${word}"`);
    }
    if (pos >= tokens.length) throw Error('Expression ends early');
    throw Error(`Unexpected "${tokens[pos].v}"`);
  }

  if (!tokens.length) throw Error('Nothing to calculate');
  const value = additive();
  if (pos < tokens.length) throw Error(`Unexpected "${tokens[pos].v}"`);
  if (!Number.isFinite(value.v)) throw Error('Result is not a finite number');
  return { value, aggregate: flags.aggregate, tokens };
}

const normName = (s) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Evaluate every line of a sheet. Returns one entry per input line. */
export function evaluateSheet(text) {
  const vars = new Map();
  let block = [];
  let prev = null;
  const lookup = (words) => {
    for (let n = words.length; n >= 1; n--) {
      const name = words.slice(0, n).join(' ');
      if (vars.has(name)) return { value: vars.get(name), length: n };
    }
    return null;
  };
  const blockValue = (kind) => {
    if (!block.length) throw Error(`Nothing above to ${kind === 'sum' ? 'add up' : 'average'}`);
    const curs = [...new Set(block.map((b) => b.cur).filter(Boolean))];
    if (curs.length > 1) throw Error(`Can't mix ${curs.join(' and ')}`);
    const total = block.reduce((s, b) => s + b.v, 0);
    return { v: kind === 'sum' ? total : total / block.length, cur: curs[0] ?? null, pct: block.every((b) => b.pct) };
  };

  return text.split('\n').map((raw) => {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (!line) { block = []; return { kind: 'blank' }; }
    if (line.startsWith('#')) { block = []; return { kind: 'heading' }; }

    let expr = line;
    let name = null;
    let asPercent = false;
    const assign = line.match(/^([\p{L}_][\p{L}\p{N}_ ]*?)\s*=(?!=)\s*(.*)$/u);
    if (assign) {
      name = normName(assign[1]);
      expr = assign[2];
      if (RESERVED.has(name)) return { kind: 'error', error: `"${name}" is a built-in word; pick another name` };
    } else {
      const label = line.match(/^([^:=]*\p{L}[^:=]*):\s*(.+)$/u);
      if (label) expr = label[2];
    }
    const pctTail = expr.match(/^(.*?)\s+(?:as|in)\s+(?:%|percent)$/i);
    if (pctTail) { expr = pctTail[1]; asPercent = true; }

    try {
      const { value, aggregate } = evaluate(expr, { lookup, block: blockValue, prev });
      if (name) vars.set(name, value);
      if (!aggregate) block.push(value);
      prev = value;
      return { kind: 'value', value, name, display: format(value, asPercent) };
    } catch (err) {
      // Plain prose ("Notes for Thursday") is a note, not a mistake.
      let looksLikeMath = /(^|[^\p{L}_])\d/u.test(expr) || CURRENCIES.split('').some((c) => expr.includes(c));
      try {
        looksLikeMath ||= tokenize(expr).some((t) => t.t === 'id'
          && (lookup([t.v.toLowerCase()]) || BLOCK_WORDS[t.v.toLowerCase()] || PREV_WORDS.has(t.v.toLowerCase())));
      } catch { /* ignore */ }
      if (!looksLikeMath && !name) return { kind: 'text' };
      return { kind: 'error', error: err.message };
    }
  });
}

export function format(value, asPercent = false) {
  const { v, cur, pct } = value;
  if (asPercent || pct) {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(v * 100) + '%';
  }
  const abs = Math.abs(v);
  if (abs !== 0 && (abs >= 1e15 || abs < 1e-6)) return (cur ?? '') + v.toExponential(4);
  if (cur) {
    const small = abs > 0 && abs < 0.995;
    const n = new Intl.NumberFormat('en-US', small
      ? { minimumFractionDigits: 2, maximumSignificantDigits: 4 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs);
    return (v < 0 ? '-' : '') + cur + n;
  }
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: abs >= 1000 ? 2 : 6 }).format(v);
}

/** Pull every number out of a pasted column or row: "$1,234.50", "(80)", "12%", tabs, new lines. */
export function parseNumbers(text) {
  const nums = [];
  let skipped = 0;
  let money = 0;
  let percent = 0;
  for (const raw of text.split(/[\t\r\n;|]+|\s{2,}|(?<=\d)\s+(?=[-+(]?[$€£¥₹]?\d)/)) {
    let cell = raw.trim();
    if (!cell) continue;
    const cellCur = [...CURRENCIES].find((c) => cell.includes(c)) || (/\b(USD|EUR|GBP|SGD|AUD|CAD)\b/i.test(cell) ? '$' : null);
    let negative = false;
    if (/^\(.*\)$/.test(cell)) { negative = true; cell = cell.slice(1, -1); }
    cell = cell.replace(/[$€£¥₹]|\b(USD|EUR|GBP|SGD|AUD|CAD)\b/gi, '').replace(/\s+/g, '');
    const isPct = cell.endsWith('%');
    if (isPct) cell = cell.slice(0, -1);
    if (cell.startsWith('-')) { negative = !negative; cell = cell.slice(1); }
    else if (cell.startsWith('+')) cell = cell.slice(1);
    const parts = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cell) ? [cell.replace(/,/g, '')] : cell.split(',');
    for (const p of parts) {
      if (!/^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(p)) { skipped++; continue; }
      nums.push((negative ? -1 : 1) * Number(p));
      if (cellCur) money++;
      if (isPct) percent++;
    }
  }
  // One $ cell is enough to read the column as money; headers and totals rarely repeat the symbol.
  const kind = money && !percent ? 'money' : percent && !money ? 'percent' : 'plain';
  return { nums, skipped, kind };
}

export function stats(nums) {
  if (!nums.length) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const sum = nums.reduce((s, n) => s + n, 0);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { count: nums.length, sum, mean: sum / nums.length, median, min: sorted[0], max: sorted[sorted.length - 1] };
}

// ---------- page ----------

let lastResults = [];

function renderSheet() {
  const input = $('calc-in');
  const out = $('calc-results');
  lastResults = evaluateSheet(input.value);
  const rows = lastResults.map((r) => {
    if (r.kind === 'value') {
      const d = el('div', r.display, 'res');
      d.title = 'Click to copy';
      d.dataset.copy = r.display;
      return d;
    }
    if (r.kind === 'error') {
      const d = el('div', '⚠', 'err');
      d.title = r.error;
      return d;
    }
    return el('div', ' ');
  });
  out.replaceChildren(...rows, el('div', '\u00a0')); // spare line so the bottom stays in step when the textarea shows a scrollbar
  out.scrollTop = input.scrollTop;
  const values = lastResults.filter((r) => r.kind === 'value').length;
  const firstError = lastResults.findIndex((r) => r.kind === 'error');
  if (firstError >= 0) status('calc-status', `Line ${firstError + 1}: ${lastResults[firstError].error}`, true);
  else status('calc-status', values ? `${values} line${values === 1 ? '' : 's'} calculated. Click an answer to copy it.` : 'Type a sum on each line.');
}

function sheetAsText() {
  const lines = $('calc-in').value.split('\n');
  const width = Math.min(48, Math.max(...lines.map((l) => l.trimEnd().length)));
  return lines.map((l, i) => {
    const r = lastResults[i];
    const left = l.trimEnd();
    return r?.kind === 'value' ? left.padEnd(width) + '  = ' + r.display : left;
  }).join('\n');
}

function shareUrl() {
  const text = $('calc-in').value;
  if (text.length > 4000) return null;
  const url = new URL(location.href);
  url.hash = 'calc?' + new URLSearchParams({ s: text }).toString();
  return url.href;
}

function readHash() {
  const [id, query] = location.hash.slice(1).split('?');
  if (id !== 'calc' || !query) return false;
  const s = new URLSearchParams(query).get('s');
  if (s === null) return false;
  $('calc-in').value = s;
  return true;
}

let lastStats = null;

function renderStats() {
  const root = $('calc-col-out');
  root.replaceChildren();
  const text = $('calc-col').value;
  $('calc-add').disabled = true;
  lastStats = null;
  if (!text.trim()) return status('calc-col-status', 'Paste a column or row of numbers.');
  const { nums, skipped, kind } = parseNumbers(text);
  const s = stats(nums);
  if (!s) return status('calc-col-status', 'No numbers found in that text.', true);
  const asValue = (v) => (kind === 'money' ? { v, cur: '$', pct: false } : kind === 'percent' ? { v: v / 100, cur: null, pct: true } : plain(v));
  const show = (v) => format(asValue(v));
  const rows = [['Sum', show(s.sum)], ['Average', show(s.mean)], ['Median', show(s.median)], ['Min', show(s.min)], ['Max', show(s.max)], ['Count', String(s.count)]];
  const wrap = el('div', undefined, 'table-wrap');
  wrap.append(table(['', ''], rows));
  wrap.querySelector('thead').remove();
  root.append(wrap);
  lastStats = { sum: asValue(s.sum) };
  $('calc-add').disabled = false;
  status('calc-col-status', `${s.count} number${s.count === 1 ? '' : 's'}` + (skipped ? `, ${skipped} non-number cell${skipped === 1 ? '' : 's'} skipped.` : '.'));
}

function addToSheet() {
  if (!lastStats) return;
  const input = $('calc-in');
  const v = lastStats.sum;
  const literal = v.pct ? String(+(v.v * 100).toPrecision(12)) + '%' : (v.cur ?? '') + String(+v.v.toPrecision(12));
  input.value = input.value.replace(/\s*$/, '') + '\n\npasted = ' + literal + '\n';
  renderSheet();
  input.scrollTop = input.scrollHeight;
  status('calc-col-status', 'Added as "pasted" at the end of the calculator.');
}

export function init() {
  const input = $('calc-in');
  input.value = readHash() ? input.value : SAMPLE;
  input.addEventListener('input', renderSheet);
  input.addEventListener('scroll', () => { $('calc-results').scrollTop = input.scrollTop; });
  $('calc-results').addEventListener('click', (e) => {
    const target = e.target.closest('[data-copy]');
    if (!target) return;
    recordCopy(target.dataset.copy, target);
    navigator.clipboard.writeText(target.dataset.copy).then(() => status('calc-status', `Copied ${target.dataset.copy}`), () => status('calc-status', 'Copy failed', true));
  });
  $('calc-copy').onclick = (e) => copyWithFeedback(e.currentTarget, sheetAsText());
  $('calc-share').onclick = (e) => {
    const url = shareUrl();
    if (!url) return status('calc-status', 'Too long to share as a link (4,000 characters max).', true);
    copyWithFeedback(e.currentTarget, url);
  };
  $('calc-clear').onclick = () => { input.value = ''; renderSheet(); input.focus(); };
  $('calc-col').addEventListener('input', renderStats);
  $('calc-add').onclick = addToSheet;
  renderSheet();
  renderStats();
}
