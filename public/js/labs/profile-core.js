// Data profile: missing values, column types, quick stats and "something's off" flags for a loaded table.
// Pure functions, tested in node. Rendering lives in quick.js.
import {toNumber, toTime, histogram} from './sql-chart.js?v=2';

/** Placeholders that usually mean "no value". Matched trimmed and case-insensitive. Blank is always one. */
export const MISSING_TOKENS = ['', 'null', 'none', 'nan', 'n/a', 'na', '#n/a', '-', '--', '?', 'undefined', 'nil', 'missing', 'unknown'];
/** Tokens on by default. "na" and "none" are on too: untick them when they are real values (Namibia, a "None" category). */
export const DEFAULT_TOKENS = MISSING_TOKENS;
export const KINDS = ['number', 'category', 'date', 'text', 'id'];
export const HEATMAP_ROWS = 300;

const tokenOf = (v) => (v === null || v === undefined ? '' : typeof v === 'string' ? v.trim().toLowerCase() : null);
const ID_NAME = /^id$|_id$|^id_|^[a-z]+Id$|^uuid$|^guid$/i;

/** How often each token appears anywhere in the table (blank includes null and whitespace-only). */
export function tokenCounts(rows) {
  const counts = Object.fromEntries(MISSING_TOKENS.map((t) => [t, 0]));
  for (const r of rows) for (const v of r) { const t = tokenOf(v); if (t !== null && t in counts) counts[t]++; }
  return counts;
}

function quantile(sorted, p) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

function numberStats(nums, iqr) {
  const s = [...nums].sort((a, b) => a - b), n = s.length;
  const mean = s.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const skew = n > 2 && sd > 0 ? s.reduce((a, b) => a + ((b - mean) / sd) ** 3, 0) * n / ((n - 1) * (n - 2)) : 0;
  const q1 = quantile(s, 0.25), q3 = quantile(s, 0.75), spread = q3 - q1;
  const low = q1 - iqr * spread, high = q3 + iqr * spread;
  const outliers = spread > 0 ? s.filter((x) => x < low || x > high).length : 0;
  return { n, min: s[0], q1, median: quantile(s, 0.5), q3, max: s[n - 1], mean, sd, skew, outliers, low, high,
    zeros: s.filter((x) => x === 0).length, negatives: s.filter((x) => x < 0).length, bins: histogram(s) };
}

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const pct = (a, b) => (b ? a / b * 100 : 0);
const round1 = (x) => Math.round(x * 10) / 10;

/** Guess what a column holds from its non-missing values. */
export function guessKind(name, present) {
  if (!present.length) return 'category';
  if (present.every((v) => typeof v === 'string' && toTime(v) !== null)) return 'date';
  const numeric = present.filter((v) => toNumber(v) !== null).length;
  const distinct = new Set(present.map(String)).size;
  const junk = new Set(present.filter((v) => toNumber(v) === null).map(String)).size;
  if (numeric / present.length >= 0.8 || (numeric >= 5 && junk <= 2 && numeric / present.length >= 0.5)) {
    if (ID_NAME.test(name) && distinct === present.length) return 'id';
    return 'number';
  }
  if (distinct === present.length && present.length >= 5 && (ID_NAME.test(name) || present.every((v) => /^[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*$/.test(String(v)) && /[A-Za-z_-]/.test(String(v))))) return 'id';
  const avgLen = present.reduce((a, v) => a + String(v).length, 0) / present.length;
  if (avgLen > 40 || (distinct > 50 && distinct / present.length > 0.5)) return 'text';
  return 'category';
}

/** Group labels that differ only by case or spacing: "SG", "sg", " SG ". */
function variants(values) {
  const groups = new Map();
  for (const v of values) {
    const k = v.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!groups.has(k)) groups.set(k, new Set());
    groups.get(k).add(v);
  }
  return [...groups.values()].filter((g) => g.size > 1).map((g) => [...g]);
}

function fillValue(kind, present) {
  if (!present.length) return '';
  if (kind === 'number') {
    const nums = present.map(toNumber).filter((n) => n !== null).sort((a, b) => a - b);
    if (nums.length) return quantile(nums, 0.5);
  }
  const counts = new Map();
  for (const v of present) counts.set(String(v), (counts.get(String(v)) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * Profile a table.
 * opts.tokens: missing tokens to apply (Set or array). opts.mode: 'asis' | 'drop' | 'fill'.
 * opts.iqr: outlier fence multiplier. opts.kinds: { columnIndex: kind } overrides.
 * Returns { summary, columns, heatmap, rows } where rows is the result table for export.
 */
export function profileTable(columns, sourceRows, opts = {}) {
  const tokens = new Set(opts.tokens ?? DEFAULT_TOKENS);
  tokens.add('');
  const mode = opts.mode ?? 'asis', iqr = opts.iqr ?? 1.5, overrides = opts.kinds ?? {};
  const isMissing = (v) => { const t = tokenOf(v); return t !== null && tokens.has(t); };
  const mask = sourceRows.map((r) => r.map(isMissing));
  const originalMissing = mask.reduce((a, m) => a + m.filter(Boolean).length, 0);
  const presentOf = (i, rows, m) => rows.flatMap((r, k) => (m[k][i] ? [] : [r[i]]));

  const guesses = columns.map((name, i) => guessKind(name, presentOf(i, sourceRows, mask)));
  const baseKinds = columns.map((_, i) => overrides[i] ?? guesses[i]);
  let rows = sourceRows, cellState = mask.map((m) => m.map((x) => (x ? 1 : 0))); // 0 present, 1 missing, 2 filled
  if (mode === 'drop') {
    const keep = mask.map((m) => !m.some(Boolean));
    rows = sourceRows.filter((_, k) => keep[k]);
    cellState = rows.map((r) => r.map(() => 0));
  } else if (mode === 'fill') {
    const fills = columns.map((_, i) => fillValue(baseKinds[i], presentOf(i, sourceRows, mask)));
    rows = sourceRows.map((r, k) => r.map((v, i) => (mask[k][i] ? fills[i] : v)));
    cellState = mask.map((m) => m.map((x) => (x ? 2 : 0)));
  } else {
    rows = sourceRows.map((r, k) => r.map((v, i) => (mask[k][i] ? '' : v)));
  }

  const resultMask = cellState.map((m) => m.map((s) => s === 1));
  const cols = columns.map((name, i) => {
    const values = rows.map((r) => r[i]);
    const missing = resultMask.reduce((a, m) => a + (m[i] ? 1 : 0), 0);
    const filled = cellState.reduce((a, m) => a + (m[i] === 2 ? 1 : 0), 0);
    const originalCount = mask.reduce((a, m) => a + (m[i] ? 1 : 0), 0);
    const present = values.filter((_, k) => !resultMask[k][i]);
    const kind = overrides[i] ?? baseKinds[i];
    const flags = [];
    const col = { name, kind, guessed: guesses[i], auto: overrides[i] === undefined, missing, missingPct: round1(pct(missing, rows.length)),
      originalMissing: originalCount, filled, count: rows.length, distinct: new Set(present.map(String)).size, flags };
    const disguised = new Map();
    for (const v of sourceRows.map((r) => r[i])) { const t = tokenOf(v); if (t && tokens.has(t)) disguised.set(String(v).trim(), (disguised.get(String(v).trim()) || 0) + 1); }
    if (disguised.size) flags.push('Placeholders counted as missing: ' + [...disguised].slice(0, 4).map(([t, n]) => '"' + t + '" ×' + n).join(', '));
    if (!present.length) { flags.push('No values left'); return col; }
    if (col.distinct === 1 && present.length > 1) flags.push('Only one value: ' + String(present[0]).slice(0, 30));

    if (kind === 'number') {
      const nums = [], bad = new Map();
      for (const v of present) { const n = toNumber(v); if (n === null) bad.set(String(v), (bad.get(String(v)) || 0) + 1); else nums.push(n); }
      if (bad.size) flags.push(bad.size === 1 && present.length - nums.length === 1 ? 'Not a number: "' + [...bad.keys()][0].slice(0, 20) + '"' : (present.length - nums.length) + ' values are not numbers: ' + [...bad.keys()].slice(0, 3).map((x) => '"' + x.slice(0, 16) + '"').join(', '));
      const textNums = present.filter((v) => typeof v === 'string' && /[,$€£¥%]/.test(v) && toNumber(v) !== null).length;
      if (textNums) flags.push(plural(textNums, 'number', 'numbers') + ' written with symbols (1,200 · $5 · 12%)');
      if (nums.length) {
        col.stats = numberStats(nums, iqr);
        if (col.stats.outliers) flags.push(plural(col.stats.outliers, 'outlier', 'outliers') + ' beyond ' + iqr + '× IQR');
        if (Math.abs(col.stats.skew) >= 1) flags.push((col.stats.skew > 0 ? 'Right' : 'Left') + '-skewed (skew ' + col.stats.skew.toFixed(1) + ')');
      }
    } else if (kind === 'date') {
      const times = present.map((v) => toTime(String(v))).filter((t) => t !== null).sort((a, b) => a - b);
      if (times.length < present.length) flags.push(plural(present.length - times.length, 'value is', 'values are') + ' not ISO dates');
      if (times.length) {
        col.range = [new Date(times[0]).toISOString().slice(0, 10), new Date(times.at(-1)).toISOString().slice(0, 10)];
        if (times.some((t) => t > Date.now() + 864e5)) flags.push('Dates in the future');
        if (times.some((t) => t === 0 || t === Date.UTC(1900, 0, 1))) flags.push('Placeholder dates (1970-01-01 or 1900-01-01)');
      }
    } else {
      const strings = present.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v)));
      const counts = new Map();
      for (const s of strings) counts.set(s, (counts.get(s) || 0) + 1);
      const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
      col.top = sorted.slice(0, 5).map(([value, n]) => ({ value, n }));
      col.other = strings.length - col.top.reduce((a, t) => a + t.n, 0);
      col.topShare = round1(pct(sorted[0][1], strings.length));
      const lens = strings.map((s) => s.length);
      col.length = { min: Math.min(...lens), mean: round1(lens.reduce((a, b) => a + b, 0) / lens.length), max: Math.max(...lens) };
      const spaced = strings.filter((s) => s !== s.trim()).length;
      if (spaced) flags.push(plural(spaced, 'value has', 'values have') + ' leading or trailing spaces');
      if (kind === 'category') {
        const v = variants([...counts.keys()]);
        if (v.length) flags.push('Same label, different spelling: ' + v.slice(0, 2).map((g) => g.map((x) => '"' + x + '"').join(' / ')).join('; '));
        if (col.topShare > 95 && col.distinct > 1) flags.push('One value covers ' + col.topShare + '% of rows');
        if (col.distinct > 50) flags.push(col.distinct + ' categories: maybe text or an ID');
      }
      if (kind === 'id' && col.distinct < present.length) flags.push(plural(present.length - col.distinct, 'repeated ID', 'repeated IDs'));
      if (strings.some((s) => /Ã.|â€|�/.test(s))) flags.push('Garbled characters (encoding problem)');
    }
    return col;
  });

  const seen = new Set();
  let duplicates = 0;
  for (const r of rows) { const k = JSON.stringify(r); if (seen.has(k)) duplicates++; else seen.add(k); }
  const missingCells = resultMask.reduce((a, m) => a + m.filter(Boolean).length, 0);
  const shown = Math.min(rows.length, HEATMAP_ROWS);
  const heatRows = Array.from({ length: shown }, (_, j) => cellState[Math.floor(j * rows.length / shown)]);
  return {
    summary: {
      rows: rows.length, sourceRows: sourceRows.length, columns: columns.length,
      missingCells, missingPct: round1(pct(missingCells, rows.length * columns.length)), originalMissing,
      completeRows: resultMask.filter((m) => !m.some(Boolean)).length, duplicates,
      flagged: cols.filter((c) => c.flags.length).length, filled: cellState.reduce((a, m) => a + m.filter((s) => s === 2).length, 0)
    },
    columns: cols,
    heatmap: { rows: heatRows, sampled: rows.length > shown },
    rows
  };
}

/** CSV that only quotes when needed, so numbers like -3 round-trip into other tools unchanged. */
export function plainCSV(columns, rows) {
  const q = (v) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  };
  return [columns, ...rows].map((r) => r.map(q).join(',')).join('\n');
}
