// SQL chart: picks a chart for a query result from its column names and values, and draws it as SVG.
// pick() is pure and tested in node. draw() and the exports need a DOM. No imports, no libraries.

export const MAX_CATEGORIES = 20;
export const MAX_SERIES = 8;
export const PALETTE = ['#d4a600', '#8fb5a0', '#7d8696', '#e8946b', '#b39ddb', '#6fb3c9', '#d9b38c', '#c27ba0'];

// ---------- reading values ----------

/** A number, or a numeric string such as "1,234", "$5.50", "-3", "12%". Codes with a leading zero stay text. */
export function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/^([-+]?)[$€£¥]\s*/, '$1').replace(/%$/, '');
  if (!/^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/.test(s) || !/\d/.test(s)) return null;
  if (/^[-+]?0\d/.test(s)) return null;
  const n = Number(s.replaceAll(',', ''));
  return Number.isFinite(n) ? n : null;
}

const DATE_RE = /^(\d{4})-(\d{2})(?:-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?$/;
/** Milliseconds for ISO-style text dates: 2025-03, 2025-03-14, 2025-03-14 09:30, 2025-03-14T09:30:00Z. */
export function toTime(v) {
  if (typeof v !== 'string') return null;
  const m = DATE_RE.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d = '01', h = '00', mi = '00', s = '00'] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59) return null;
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
}

const ID_NAME = /^id$|_id$|^id_|^[a-z]+Id$/i;
const TIME_NAME = /(^|_)(date|time|timestamp|ts|at|day|week|month|quarter|year|period)$|^(date|day|week|month|quarter|year|period)(_|$)/i;
const EPOCH_NAME = /(_at|_ts|time|timestamp|epoch)$/i;
const blank = (v) => v === null || v === undefined || v === '';

/** What a column holds: number, time, ordinal (whole numbers that order the X axis, like year), id, text or empty. */
export function profileColumn(name, cells) {
  const present = cells.filter((v) => !blank(v));
  const base = { name, distinct: new Set(present.map(String)).size };
  if (!present.length) return { ...base, kind: 'empty' };
  if (present.every((v) => toTime(v) !== null)) return { ...base, kind: 'time' };
  const nums = present.map(toNumber);
  if (nums.filter((n) => n !== null).length / present.length < 0.9) return { ...base, kind: 'text' };
  const ints = nums.every((n) => n === null || Number.isInteger(n));
  if (ID_NAME.test(name)) return { ...base, kind: 'id' };
  if (ints && EPOCH_NAME.test(name) && nums.every((n) => n === null || n > 1e9)) return { ...base, kind: 'time', epoch: true };
  if (ints && TIME_NAME.test(name)) return { ...base, kind: 'ordinal' };
  // 1, 2, 3, … in order is a row number, not a measure.
  if (ints && nums.length >= 3 && (nums[0] === 0 || nums[0] === 1) && nums.every((n, i) => n === nums[0] + i)) return { ...base, kind: 'id' };
  return { ...base, kind: 'number' };
}

/** Sort key for an X value: a timestamp, a number, or null. */
function xKey(col, v) {
  if (blank(v)) return null;
  if (col.kind === 'time') {
    if (!col.epoch) return toTime(v);
    const n = toNumber(v);
    return n === null ? null : n < 1e11 ? n * 1000 : n;
  }
  return toNumber(v);
}

const label = (v) => (blank(v) ? 'NULL' : String(v));

/** Put measures on one shared axis when their largest values are within 10× of each other. */
export function groupByScale(stats) {
  const panels = [];
  for (const s of stats) {
    const fits = (p) => p.every((o) => !s.max || !o.max || Math.max(s.max, o.max) / Math.min(s.max, o.max) <= 10);
    const panel = panels.find(fits);
    if (panel) panel.push(s);
    else panels.push([s]);
  }
  return panels.map((p) => p.map((s) => s.name));
}

// ---------- choosing a chart ----------

/**
 * Picks a chart for one result. opts (all optional): type auto|bar|line|scatter|number,
 * x and y column names ('' = auto), series 'auto' | '' (none) | column name.
 * Returns { type, cols, x, ys, series, ... } or { type: 'none', reason }.
 */
export function pick(columns, values, opts = {}) {
  const cols = columns.map((name, i) => ({ ...profileColumn(name, values.map((r) => r[i])), i }));
  const find = (n) => (n ? cols.find((c) => c.name === n) || null : null);
  const none = (reason) => ({ type: 'none', cols, reason });
  if (!values.length) return none('No rows to chart.');
  const forced = opts.type && opts.type !== 'auto' ? opts.type : null;
  const texts = cols.filter((c) => c.kind === 'text');
  const measures = cols.filter((c) => c.kind === 'number');
  const plottable = (c) => c && c.kind !== 'text' && c.kind !== 'empty';
  const notes = [];

  const seriesFor = (x, rows, nMeasures) => {
    if (opts.series === '' || opts.series === 'none') return null;
    if (opts.series && opts.series !== 'auto') return find(opts.series);
    if (nMeasures !== 1) return null;
    // Split into series when each would have a couple of points, or when X repeats (one line would zigzag).
    const xRepeats = x && x.distinct < rows;
    return texts.find((c) => c !== x && c.distinct >= 2 && c.distinct <= MAX_SERIES && (xRepeats || rows / c.distinct >= 2)) || null;
  };

  // Scatter: two number columns against each other.
  const anyX = cols.some((c) => ['time', 'ordinal', 'text'].includes(c.kind));
  if (forced === 'scatter' || (!forced && !opts.x && !anyX && measures.length >= 2 && values.length > 1)) {
    const x = find(opts.x) || measures[0] || cols.find(plottable);
    const y = find(opts.y) || measures.find((c) => c !== x);
    if (!plottable(x) || !plottable(y) || x === y) return none('A scatter needs two number columns.');
    const series = seriesFor(x, values.length, 1);
    const tag = texts.find((c) => c !== series) || series;
    let points = values.map((r) => ({ x: xKey(x, r[x.i]), y: toNumber(r[y.i]), s: series ? label(r[series.i]) : '', tag: tag ? label(r[tag.i]) : '' }))
      .filter((p) => p.x !== null && p.y !== null);
    const names = series ? topSeries(points.map((p) => [p.s, p.y]), notes, series.name) : [''];
    points = points.filter((p) => names.includes(p.s));
    if (!points.length) return none(`No rows have numbers in both ${x.name} and ${y.name}.`);
    return { type: 'scatter', cols, x: x.name, xKind: x.kind, ys: [y.name], series: series?.name || null, names, points, note: notes.join(' ') };
  }

  const x = find(opts.x) || cols.find((c) => c.kind === 'time') || cols.find((c) => c.kind === 'ordinal') || texts[0] || null;
  const ys = (opts.y ? [find(opts.y)] : measures).filter((c) => plottable(c) && c !== x);
  if (!ys.length) {
    const ids = cols.filter((c) => c.kind === 'id').map((c) => c.name);
    return none(ids.length ? `No number columns to plot. ID columns (${ids.join(', ')}) are skipped; pick one as Y to plot it anyway.` : 'No number columns to plot.');
  }
  const type = forced || (values.length === 1 ? 'number' : !x ? (ys.length === 1 ? 'histogram' : null) : x.kind === 'time' || x.kind === 'ordinal' ? 'line' : 'bar');
  if (!type) return none(`Nothing to plot ${ys.map((c) => c.name).join(', ')} against. Add a text or date column, or pick X.`);

  if (type === 'histogram') {
    const col = ys[0];
    const cells = values.map((r) => r[col.i]);
    const nums = cells.map(toNumber).filter((n) => n !== null);
    const blanks = cells.filter(blank).length, skipped = cells.length - blanks - nums.length;
    if (!nums.length) return none(`${col.name} has no numbers to count.`);
    if (ys.length > 1) notes.push(`Counting ${col.name} only; pick Y for another column.`);
    if (blanks) notes.push(`${blanks} NULL${blanks === 1 ? '' : 's'} left out.`);
    if (skipped) notes.push(`${skipped} value${skipped === 1 ? ' that isn’t a number' : 's that aren’t numbers'} left out.`);
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return { type, cols, x: null, ys: [col.name], bins: histogram(nums), n: nums.length, median, note: notes.join(' ') };
  }

  if (type === 'number') {
    const row = values[0];
    const cards = ys.slice(0, 4).map((c) => ({ name: c.name, value: toNumber(row[c.i]) }));
    if (values.length > 1) notes.push(`Showing the first of ${values.length} rows.`);
    return { type, cols, x: x?.name || null, ys: cards.map((c) => c.name), cards, caption: x ? label(row[x.i]) : '', note: notes.join(' ') };
  }
  if (!x) return none('Pick a column for X.');

  const series = seriesFor(x, values.length, ys.length);
  const yCols = series ? [ys[0]] : ys;
  if (series && ys.length > 1) notes.push(`With series by ${series.name}, only ${ys[0].name} is plotted.`);

  if (type === 'line') {
    const order = new Map(); // text X keeps its order of first appearance
    const keyOf = (v) => {
      if (x.kind === 'text') { const l = label(v); if (!order.has(l)) order.set(l, order.size); return order.get(l); }
      return xKey(x, v);
    };
    const raw = values.map((r) => ({ k: keyOf(r[x.i]), xl: label(r[x.i]), r })).filter((p) => p.k !== null);
    if (!raw.length) return none(`${x.name} has nothing usable for X.`);
    let lines;
    if (series) {
      const byS = new Map();
      for (const p of raw) {
        const s = label(p.r[series.i]);
        if (!byS.has(s)) byS.set(s, []);
        byS.get(s).push({ k: p.k, y: toNumber(p.r[yCols[0].i]), xl: p.xl });
      }
      const keep = topSeries([...byS].flatMap(([s, pts]) => pts.map((p) => [s, p.y])), notes, series.name);
      lines = keep.map((s) => ({ name: s, measure: yCols[0].name, points: byS.get(s) }));
    } else {
      lines = yCols.map((c) => ({ name: c.name, measure: c.name, points: raw.map((p) => ({ k: p.k, y: toNumber(p.r[c.i]), xl: p.xl })) }));
    }
    for (const l of lines) l.points.sort((a, b) => a.k - b.k);
    const panels = groupByScale(yCols.map((c) => ({ name: c.name, max: maxAbs(lines.filter((l) => l.measure === c.name).flatMap((l) => l.points.map((p) => p.y))) })));
    return { type, cols, x: x.name, xKind: x.kind, ys: yCols.map((c) => c.name), series: series?.name || null, lines, panels, note: notes.join(' ') };
  }

  if (type !== 'bar') return none(`Unknown chart type ${type}.`);
  // Bars: one per category (and per series), values added up when categories repeat.
  const cats = new Map();
  let repeats = 0;
  const seen = new Set();
  for (const r of values) {
    const c = label(r[x.i]);
    const s = series ? label(r[series.i]) : '';
    const key = c + '\u0000' + s;
    if (seen.has(key)) repeats++;
    seen.add(key);
    if (!cats.has(c)) cats.set(c, new Map());
    const cell = cats.get(c);
    yCols.forEach((col) => {
      const k = series ? s : col.name;
      const v = toNumber(r[col.i]);
      if (v !== null) cell.set(k, (cell.get(k) ?? 0) + v);
      else if (!cell.has(k)) cell.set(k, null);
    });
  }
  if (repeats) notes.push(`${repeats} row${repeats === 1 ? ' repeats' : 's repeat'} a ${x.name}${series ? ` and ${series.name}` : ''}; their values are added up.`);
  let names = series ? topSeries([...cats.values()].flatMap((m) => [...m].map(([s, v]) => [s, v])), notes, series.name) : yCols.map((c) => c.name);
  let categories = [...cats.keys()];
  if (categories.length > MAX_CATEGORIES) {
    const size = (c) => [...cats.get(c).values()].reduce((a, v) => a + Math.abs(v ?? 0), 0);
    const keep = new Set([...categories].sort((a, b) => size(b) - size(a)).slice(0, MAX_CATEGORIES));
    notes.push(`Showing the ${MAX_CATEGORIES} largest of ${categories.length} ${x.name} values.`);
    categories = categories.filter((c) => keep.has(c));
  }
  const bars = names.map((n) => ({ name: n, measure: series ? yCols[0].name : n, values: categories.map((c) => cats.get(c).get(n) ?? null) }));
  const panels = series ? [names] : groupByScale(bars.map((b) => ({ name: b.name, max: maxAbs(b.values) })));
  return { type, cols, x: x.name, xKind: x.kind, ys: yCols.map((c) => c.name), series: series?.name || null, categories, bars, panels, note: notes.join(' ') };
}

/**
 * Bins for a histogram. Whole numbers spanning 30 or fewer get one bin per value (ratings, counts);
 * anything else gets about log2(n) + 1 bins (Sturges), 5 to 20, with round edges.
 * Each bin is [lo, hi); the last one also takes hi.
 */
export function histogram(nums) {
  const v = nums.filter((n) => n !== null && Number.isFinite(n));
  if (!v.length) return [];
  let lo = Infinity, hi = -Infinity;
  for (const n of v) { if (n < lo) lo = n; if (n > hi) hi = n; }
  if (v.every(Number.isInteger) && hi - lo <= 30) {
    const out = [];
    for (let k = lo; k <= hi; k++) out.push({ lo: k - 0.5, hi: k + 0.5, count: 0, label: String(k), whole: true });
    for (const n of v) out[n - lo].count++;
    return out;
  }
  if (lo === hi) return [{ lo, hi, count: v.length, label: fmt(lo) }];
  const want = Math.min(20, Math.max(5, Math.ceil(Math.log2(v.length)) + 1));
  const edges = niceTicks(lo, hi, want);
  const out = edges.slice(0, -1).map((e, i) => ({ lo: e, hi: edges[i + 1], count: 0, label: `${fmt(e)}–${fmt(edges[i + 1])}` }));
  for (const n of v) {
    let i = out.findIndex((b) => n >= b.lo && n < b.hi);
    if (i < 0) i = out.length - 1; // n === the top edge
    out[i].count++;
  }
  // Trim empty edge bins that niceTicks added past the data.
  while (out.length > 1 && !out[0].count) out.shift();
  while (out.length > 1 && !out.at(-1).count) out.pop();
  return out;
}

function maxAbs(vals) {
  let m = 0;
  for (const v of vals) if (v !== null && Math.abs(v) > m) m = Math.abs(v);
  return m;
}

/** The series names to keep (largest total first, up to MAX_SERIES); notes how many were dropped. */
function topSeries(pairs, notes, colName) {
  const totals = new Map();
  for (const [s, v] of pairs) totals.set(s, (totals.get(s) ?? 0) + Math.abs(v ?? 0));
  const all = [...totals.keys()];
  if (all.length <= MAX_SERIES) return all;
  const keep = new Set([...all].sort((a, b) => totals.get(b) - totals.get(a)).slice(0, MAX_SERIES));
  notes.push(`Showing the ${MAX_SERIES} largest of ${all.length} ${colName} series.`);
  return all.filter((s) => keep.has(s));
}

// ---------- axes and numbers ----------

/** Round tick values covering min..max, about `count` steps. */
export function niceTicks(min, max, count = 4) {
  if (min === max) { min = Math.min(0, min); max = Math.max(0, max) || 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const err = raw / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const ticks = [];
  for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 2; v += step) ticks.push(+v.toPrecision(12));
  return ticks;
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const fmt = (n) => (n === null || n === undefined ? '–' : Math.abs(n) >= 1e6 ? compact.format(n) : plain.format(n));
const tickFmt = (n) => (Math.abs(n) >= 1e4 ? compact.format(n) : plain.format(n));

// ---------- drawing ----------

const NS = 'http://www.w3.org/2000/svg';
const CH = 6.6; // width of one 11px monospace character
function s(tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}
const clip = (t, px) => (t.length * CH <= px ? t : t.slice(0, Math.max(1, Math.floor(px / CH) - 1)) + '…');
const tip = (node, text) => { node.append(s('title', {}, text)); return node; };
const color = (i) => PALETTE[i % PALETTE.length];

/** Legend across the top when more than one thing is drawn. Returns its height. */
function legend(svg, names, W) {
  if (names.length < 2) return 0;
  let x = 0, y = 12;
  names.forEach((n, i) => {
    const w = 16 + Math.min(n.length, 24) * CH + 14;
    if (x + w > W && x > 0) { x = 0; y += 18; }
    svg.append(s('rect', { x, y: y - 9, width: 10, height: 10, rx: 2, fill: color(i) }));
    svg.append(s('text', { x: x + 15, y, class: 'lg' }, clip(n, 24 * CH)));
    x += w;
  });
  return y + 12;
}

/** Draws spec into a new <svg> `W` px wide. */
export function draw(spec, W = 560) {
  W = Math.max(280, Math.round(W));
  const svg = s('svg', { class: 'sc-svg', role: 'img', xmlns: NS });
  let H;
  if (spec.type === 'bar') H = drawBars(svg, spec, W);
  else if (spec.type === 'line' || spec.type === 'scatter') H = drawXY(svg, spec, W);
  else if (spec.type === 'histogram') H = drawHistogram(svg, spec, W);
  else if (spec.type === 'number') H = drawNumbers(svg, spec, W);
  else return null;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('aria-label', `${spec.type} of ${spec.ys.join(', ')}${spec.x ? ' by ' + spec.x : ''}`);
  return svg;
}

function drawBars(svg, spec, W) {
  const { categories, bars, panels } = spec;
  let y = panels.some((p) => p.length > 1) ? legend(svg, bars.map((b) => b.name), W) : 0;
  const labelW = Math.min(W * 0.32, Math.max(40, Math.max(...categories.map((c) => c.length)) * CH + 8));
  const valueW = Math.min(90, Math.max(36, Math.max(...bars.flatMap((b) => b.values.map((v) => fmt(v).length))) * CH + 10));
  const x0 = labelW, plotW = W - labelW - valueW;
  for (const panel of panels) {
    const inPanel = bars.map((b, i) => [b, i]).filter(([b]) => panel.includes(b.name));
    const vals = inPanel.flatMap(([b]) => b.values).filter((v) => v !== null);
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals) || (lo ? 0 : 1);
    const px = (v) => x0 + ((v - lo) / (hi - lo || 1)) * plotW;
    const bh = inPanel.length > 1 ? 11 : 16, gap = 7;
    y += 14;
    svg.append(s('text', { x: 0, y: y - 2, class: 'pt' }, clip(spec.series ? `${spec.ys[0]} by ${spec.series}` : panel.join(', '), W)));
    y += 4;
    const top = y;
    categories.forEach((c, j) => {
      const gh = inPanel.length * (bh + 1) - 1;
      svg.append(tip(s('text', { x: labelW - 6, y: y + gh / 2 + 4, 'text-anchor': 'end', class: 'tk' }, clip(c, labelW - 8)), c));
      inPanel.forEach(([b, i], k) => {
        const v = b.values[j], by = y + k * (bh + 1);
        if (v !== null) {
          const a = px(Math.min(0, v)), w = Math.max(v === 0 ? 0 : 1, px(Math.max(0, v)) - a);
          svg.append(tip(s('rect', { x: a, y: by, width: w, height: bh, rx: 2, fill: color(i) }), `${c} · ${b.name}: ${fmt(v)}`));
        }
        svg.append(s('text', { x: W, y: by + bh / 2 + 4, 'text-anchor': 'end', class: 'vl' }, fmt(v)));
      });
      y += gh + gap;
    });
    if (lo < 0) svg.append(s('line', { x1: px(0), x2: px(0), y1: top - 3, y2: y - gap + 3, class: 'ax' }));
    y += 6;
  }
  return y;
}

function drawXY(svg, spec, W) {
  const scatter = spec.type === 'scatter';
  const names = scatter ? spec.names : spec.lines.map((l) => l.name);
  const panels = scatter ? [spec.ys] : spec.panels;
  let y = legend(svg, scatter ? (spec.series ? names : []) : spec.series || panels.some((p) => p.length > 1) ? names : [], W);
  const ph = 200, T = 22, B = 28, R = 10;
  const allPts = scatter ? spec.points : spec.lines.flatMap((l) => l.points);
  const xs = allPts.map((p) => (scatter ? p.x : p.k));
  let xlo = Math.min(...xs), xhi = Math.max(...xs);
  if (xlo === xhi) { xlo -= 1; xhi += 1; }
  const xTicks = scatter || spec.xKind === 'number' ? niceTicks(xlo, xhi, Math.max(2, Math.floor(W / 90))) : null;
  if (xTicks) { xlo = Math.min(xlo, xTicks[0]); xhi = Math.max(xhi, xTicks.at(-1)); }

  for (const panel of panels) {
    const lines = scatter ? null : spec.lines.map((l, i) => [l, i]).filter(([l]) => panel.includes(l.measure));
    const yv = scatter ? spec.points.map((p) => p.y) : lines.flatMap(([l]) => l.points.map((p) => p.y)).filter((v) => v !== null);
    const yt = niceTicks(Math.min(0, ...yv), Math.max(0, ...yv));
    const L = Math.max(...yt.map((t) => tickFmt(t).length)) * CH + 10;
    const plotW = W - L - R, top = y + T, bottom = y + ph - B;
    const px = (v) => L + ((v - xlo) / (xhi - xlo)) * plotW;
    const py = (v) => bottom - ((v - yt[0]) / (yt.at(-1) - yt[0])) * (bottom - top);
    svg.append(s('text', { x: 0, y: y + 12, class: 'pt' }, clip(scatter ? `${spec.ys[0]} vs ${spec.x}` : spec.series ? `${spec.ys[0]} by ${spec.series}` : panel.join(', '), W)));
    for (const t of yt) {
      svg.append(s('line', { x1: L, x2: W - R, y1: py(t), y2: py(t), class: t === 0 ? 'ax' : 'gr' }));
      svg.append(s('text', { x: L - 6, y: py(t) + 4, 'text-anchor': 'end', class: 'tk' }, tickFmt(t)));
    }
    // X labels: round numbers for numeric axes, otherwise as many of the data's own labels as fit.
    const marks = xTicks ? xTicks.map((t) => [t, tickFmt(t)]) : fitLabels([...new Map(allPts.map((p) => [p.k, p.xl])).entries()].sort((a, b) => a[0] - b[0]), px);
    marks.forEach(([k, text], i) => {
      const anchor = marks.length > 1 && i === 0 ? 'start' : marks.length > 1 && i === marks.length - 1 ? 'end' : 'middle';
      svg.append(s('text', { x: px(k), y: bottom + 17, 'text-anchor': anchor, class: 'tk' }, clip(text, 16 * CH)));
    });
    if (scatter) {
      for (const p of spec.points) {
        const i = names.indexOf(p.s);
        svg.append(tip(s('circle', { cx: px(p.x), cy: py(p.y), r: 4, fill: color(i), class: 'dt' }), `${p.tag ? p.tag + ' · ' : ''}${spec.x} ${fmt(p.x)}, ${spec.ys[0]} ${fmt(p.y)}`));
      }
    } else {
      for (const [l, i] of lines) {
        // A NULL breaks the line rather than dropping it to zero.
        let run = [];
        const flush = () => { if (run.length > 1) svg.append(s('polyline', { points: run.join(' '), stroke: color(i), class: 'ln' })); run = []; };
        for (const p of l.points) { if (p.y === null) flush(); else run.push(`${px(p.k).toFixed(1)},${py(p.y).toFixed(1)}`); }
        flush();
        if (l.points.length <= 60) {
          for (const p of l.points) if (p.y !== null) svg.append(tip(s('circle', { cx: px(p.k), cy: py(p.y), r: 3.5, fill: color(i), class: 'dt' }), `${p.xl} · ${l.name}: ${fmt(p.y)}`));
        }
      }
    }
    y += ph;
  }
  return y;
}

/** Labels left to right, skipping any that would touch the one before; the last one always shows. */
function fitLabels(items, px) {
  const width = (t) => Math.min(16, t.length) * CH;
  const span = (x, w, anchor) => (anchor === 'start' ? [x, x + w] : anchor === 'end' ? [x - w, x] : [x - w / 2, x + w / 2]);
  const out = [];
  let right = -Infinity;
  items.forEach(([k, t], i) => {
    const [a, b] = span(px(k), width(t), i === 0 ? 'start' : 'middle');
    if (a >= right + 10) { out.push([k, t]); right = b; }
  });
  const last = items.at(-1);
  if (items.length > 1 && out.at(-1) !== last) {
    const [a] = span(px(last[0]), width(last[1]), 'end');
    while (out.length > 1) {
      const [pk, pt] = out.at(-1);
      if (span(px(pk), width(pt), out.length === 1 ? 'start' : 'middle')[1] + 10 <= a) break;
      out.pop();
    }
    out.push(last);
  }
  return out;
}

function drawHistogram(svg, spec, W) {
  const { bins } = spec;
  const ph = 200, T = 22, B = 28, R = 10;
  const yt = niceTicks(0, Math.max(...bins.map((b) => b.count))).filter(Number.isInteger);
  const L = Math.max(...yt.map((t) => tickFmt(t).length)) * CH + 10;
  const plotW = W - L - R, top = T, bottom = ph - B;
  const lo = bins[0].lo, hi = bins.at(-1).hi, span = hi - lo || 1;
  const px = (v) => (bins.length === 1 && hi === lo ? L + plotW / 2 : L + ((v - lo) / span) * plotW);
  const py = (v) => bottom - (v / yt.at(-1)) * (bottom - top);
  svg.append(s('text', { x: 0, y: 12, class: 'pt' }, clip(`${spec.ys[0]} · ${fmt(spec.n)} value${spec.n === 1 ? '' : 's'} · median ${fmt(spec.median)}`, W)));
  for (const t of yt) {
    svg.append(s('line', { x1: L, x2: W - R, y1: py(t), y2: py(t), class: t === 0 ? 'ax' : 'gr' }));
    svg.append(s('text', { x: L - 6, y: py(t) + 4, 'text-anchor': 'end', class: 'tk' }, tickFmt(t)));
  }
  const single = bins.length === 1 && hi === lo;
  for (const b of bins) {
    const x1 = single ? L + plotW * 0.3 : px(b.lo) + 1, x2 = single ? L + plotW * 0.7 : px(b.hi) - 1;
    if (b.count) svg.append(tip(s('rect', { x: x1, y: py(b.count), width: Math.max(1, x2 - x1), height: bottom - py(b.count), rx: 2, fill: PALETTE[0] }), `${b.label}: ${b.count} row${b.count === 1 ? '' : 's'}`));
  }
  if (!single) {
    const m = px(spec.median);
    svg.append(s('line', { x1: m, x2: m, y1: top - 6, y2: bottom, class: 'md' }));
  }
  // X labels: each value for whole-number bins, otherwise the bin edges.
  const marks = single ? [[0, bins[0].label]] : bins[0].whole ? bins.map((b) => [(b.lo + b.hi) / 2, b.label]) : [...bins.map((b) => [b.lo, tickFmt(b.lo)]), [hi, tickFmt(hi)]];
  const at = single ? () => L + plotW / 2 : px;
  const shown = single ? marks : fitLabels(marks, at);
  shown.forEach(([k, text], i) => {
    const anchor = single || bins[0].whole ? 'middle' : shown.length > 1 && i === 0 ? 'start' : shown.length > 1 && i === shown.length - 1 ? 'end' : 'middle';
    svg.append(s('text', { x: at(k), y: bottom + 17, 'text-anchor': anchor, class: 'tk' }, clip(text, 16 * CH)));
  });
  return ph;
}

function drawNumbers(svg, spec, W) {
  const n = spec.cards.length, w = W / n;
  spec.cards.forEach((c, i) => {
    const x = i * w + 2;
    svg.append(s('text', { x, y: 36, class: 'big' }, clip(fmt(c.value), w * 1.9)));
    svg.append(s('text', { x, y: 56, class: 'tk' }, clip(c.name, w - 8)));
  });
  if (spec.caption) svg.append(s('text', { x: 2, y: 78, class: 'lg' }, clip(spec.caption, W)));
  return spec.caption ? 86 : 64;
}

// ---------- export ----------

const PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-family', 'font-size', 'font-weight'];
/** A standalone SVG string: CSS-variable colors resolved, dark background included. */
export function svgString(svg) {
  const copy = svg.cloneNode(true);
  const from = svg.querySelectorAll('*'), to = copy.querySelectorAll('*');
  from.forEach((node, i) => {
    if (node.tagName === 'title') return;
    const cs = getComputedStyle(node);
    for (const p of PROPS) { const v = cs.getPropertyValue(p); if (v) to[i].setAttribute(p, v); }
    to[i].removeAttribute('class');
  });
  const bg = getComputedStyle(svg.closest('.panel') || document.body).backgroundColor || '#181818';
  const [, , w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
  const pad = 12;
  copy.setAttribute('viewBox', `${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`);
  copy.setAttribute('width', w + 2 * pad);
  copy.setAttribute('height', h + 2 * pad);
  copy.removeAttribute('class');
  copy.prepend(s('rect', { x: -pad, y: -pad, width: w + 2 * pad, height: h + 2 * pad, fill: bg }));
  return new XMLSerializer().serializeToString(copy);
}

/** A 2× PNG of the chart. Loads the SVG from a data: URL, which the page's img-src allows. */
export async function pngBlob(svg) {
  const text = svgString(svg);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth * 2;
  canvas.height = img.naturalHeight * 2;
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(Error('PNG export failed'))), 'image/png'));
}
