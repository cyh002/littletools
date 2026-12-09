// Unit tests for the SQL tab's chart picker: the result shape goes in, a chart choice comes out.
// The built-in examples run for real against the sample shop through sql.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pick, profileColumn, toNumber, toTime, niceTicks, groupByScale, histogram, fmt, MAX_CATEGORIES, MAX_SERIES } from '../public/js/labs/sql-chart.js';

const require = createRequire(import.meta.url);
const initSqlJs = require('sql.js');
const engine = readFileSync(new URL('../public/js/sql-engine.js', import.meta.url), 'utf8');
const SAMPLE = engine.match(/const SAMPLE = `([\s\S]*?)`;/)[1];
const lab = readFileSync(new URL('../public/js/labs/sql.js', import.meta.url), 'utf8');
const EXAMPLES = Object.fromEntries([...lab.matchAll(/^\s+(\w+): '((?:[^'\\]|\\.)*)',$/gm)].map(([, k, v]) => [k, v.replaceAll('\\n', '\n')]));

let db;
async function run(sql) {
  if (!db) { const SQL = await initSqlJs(); db = new SQL.Database(); db.run(SAMPLE); }
  const [r] = db.exec(sql);
  return [r.columns, r.values];
}
const chart = (columns, values, opts) => pick(columns, values, opts);
const kinds = (columns, values) => Object.fromEntries(columns.map((c, i) => [c, profileColumn(c, values.map((r) => r[i])).kind]));

test('the five built-in examples get the expected chart', async () => {
  assert.deepEqual(Object.keys(EXAMPLES), ['group', 'join', 'left', 'window', 'cte']);

  // country, customers, total_spend: bars, each measure on its own axis (counts vs dollars)
  const g = chart(...await run(EXAMPLES.group));
  assert.equal(g.type, 'bar');
  assert.equal(g.x, 'country');
  assert.deepEqual(g.panels, [['customers'], ['total_spend']]);
  assert.deepEqual(g.categories, ['SG', 'VN', 'MY', 'PH', 'ID']); // the query's ORDER BY is kept

  // name, item, amount, ordered_at: amounts over time
  const j = chart(...await run(EXAMPLES.join));
  assert.equal(j.type, 'line');
  assert.equal(j.x, 'ordered_at');
  assert.deepEqual(j.ys, ['amount']);
  assert.equal(j.series, null, 'six customers over eleven rows is too thin to split into lines');

  // name, country: nothing numeric
  const l = chart(...await run(EXAMPLES.left));
  assert.equal(l.type, 'none');
  assert.match(l.reason, /No number columns/);

  // name, country, spend, rank_in_country: bars of spend and rank by name
  const w = chart(...await run(EXAMPLES.window));
  assert.equal(w.type, 'bar');
  assert.equal(w.x, 'name');
  assert.deepEqual(w.ys, ['spend', 'rank_in_country']);
  assert.equal(w.panels.length, 2);

  // month, revenue, running_total: two lines, close enough in scale to share an axis
  const c = chart(...await run(EXAMPLES.cte));
  assert.equal(c.type, 'line');
  assert.equal(c.x, 'month');
  assert.equal(c.xKind, 'time');
  assert.deepEqual(c.panels, [['revenue', 'running_total']]);
});

test('numbers stored as text still count as numbers; codes with leading zeros do not', () => {
  assert.equal(toNumber('1,234'), 1234);
  assert.equal(toNumber('$5.50'), 5.5);
  assert.equal(toNumber('-$5'), -5);
  assert.equal(toNumber('12%'), 12);
  assert.equal(toNumber('  42 '), 42);
  assert.equal(toNumber('0123'), null);
  assert.equal(toNumber('0.5'), 0.5);
  assert.equal(toNumber('12a'), null);
  assert.equal(toNumber(''), null);
  assert.equal(toNumber(NaN), null);
  const r = chart(['region', 'sales'], [['N', '1,200'], ['S', '$900'], ['E', '700'], ['W', 'n/a']]);
  assert.equal(r.type, 'none', '3 of 4 parse: under 90%, so sales is text');
  const r2 = chart(['region', 'sales'], [['N', '1,200'], ['S', '$900'], ['E', '700'], ['W', '650'], ['C', '10'], ['X', '3'], ['Y', '4'], ['Z', '5'], ['Q', '6'], ['R', null]]);
  assert.equal(r2.type, 'bar');
  assert.deepEqual(r2.ys, ['sales']);
});

test('ID columns and row numbers are never measures', () => {
  const k = kinds(['id', 'customer_id', 'userId', 'n', 'spend'], [[1, 7, 3, 1, 10], [2, 7, 4, 2, 20], [3, 9, 5, 3, 5]]);
  assert.deepEqual(k, { id: 'id', customer_id: 'id', userId: 'id', n: 'id', spend: 'number' });
  const r = chart(['id', 'customer_id', 'spend'], [[1, 1, 120], [2, 1, 80], [3, 2, 20]]);
  assert.equal(r.type, 'histogram', 'IDs skipped, one measure left');
  assert.deepEqual(r.ys, ['spend']);
  const ids = chart(['id', 'customer_id'], [[1, 1], [2, 1], [3, 2]]);
  assert.match(ids.reason, /ID columns \(id, customer_id\) are skipped/);
  const forced = chart(['name', 'customer_id'], [['a', 1], ['b', 2]], { y: 'customer_id' });
  assert.equal(forced.type, 'bar', 'picking an ID as Y plots it anyway');
});

test('whole-number years and months order the X axis instead of being measured', () => {
  const r = chart(['year', 'revenue'], [[2023, 100], [2021, 80], [2022, 90]]);
  assert.equal(r.type, 'line');
  assert.equal(r.xKind, 'ordinal');
  assert.deepEqual(r.lines[0].points.map((p) => p.k), [2021, 2022, 2023], 'sorted even without ORDER BY');
  assert.equal(kinds(['month_num'], [[1], [5]]).month_num, 'ordinal');
});

test('dates: ISO text forms, and epoch numbers only when the name says so', () => {
  assert.equal(toTime('2025-03'), Date.UTC(2025, 2, 1));
  assert.equal(toTime('2025-03-14'), Date.UTC(2025, 2, 14));
  assert.equal(toTime('2025-03-14 09:30'), Date.UTC(2025, 2, 14, 9, 30));
  assert.equal(toTime('2025-03-14T09:30:05.123Z'), Date.UTC(2025, 2, 14, 9, 30, 5));
  assert.equal(toTime('2025-13-01'), null);
  assert.equal(toTime('14/03/2025'), null);
  const e = chart(['created_at', 'hits'], [[1735689600, 5], [1735776000, 7]]);
  assert.equal(e.xKind, 'time');
  assert.equal(e.lines[0].points[0].k, 1735689600 * 1000);
  const big = chart(['population', 'area'], [[1735689600, 5], [1735776000, 7]]);
  assert.equal(big.type, 'scatter', 'large numbers without a time name stay numbers');
});

test('long format: one line per series value', () => {
  const rows = [];
  for (const m of ['2025-01', '2025-02', '2025-03']) for (const c of ['SG', 'MY']) rows.push([c, m, Math.round(Math.random() * 100)]);
  const r = chart(['country', 'month', 'revenue'], rows);
  assert.equal(r.type, 'line');
  assert.equal(r.x, 'month');
  assert.equal(r.series, 'country');
  assert.deepEqual(r.lines.map((l) => l.name), ['SG', 'MY']);
  assert.ok(r.lines.every((l) => l.points.length === 3));
  // Sparse long format: fewer than 2 points per country, but months repeat, so still one line each.
  const sparse = chart(['country', 'month', 'revenue'], [['SG', '2025-03', 80], ['SG', '2025-04', 40], ['MY', '2025-04', 220], ['ID', '2025-05', 80], ['VN', '2025-06', 250], ['MY', '2025-06', 100]]);
  assert.equal(sparse.series, 'country');
  const flat = chart(['country', 'month', 'revenue'], rows, { series: '' });
  assert.equal(flat.series, null);
});

test('too many series keeps the largest 8 and says so', () => {
  const rows = [];
  for (let s = 0; s < 12; s++) for (const m of ['2025-01', '2025-02']) rows.push([`s${s}`, m, s * 10 + 1]);
  const r = chart(['team', 'month', 'score'], rows, { series: 'team' });
  assert.equal(r.lines.length, MAX_SERIES);
  assert.ok(!r.lines.some((l) => l.name === 's0'), 'the smallest are dropped');
  assert.match(r.note, /largest of 12 team series/);
});

test('too many categories keeps the 20 largest, in the query order', () => {
  const rows = Array.from({ length: 50 }, (_, i) => [`c${i}`, i % 2 ? i : -i]);
  const r = chart(['city', 'delta'], rows);
  assert.equal(r.type, 'bar');
  assert.equal(r.categories.length, MAX_CATEGORIES);
  assert.equal(r.categories[0], 'c30', 'largest by size, negatives included, then back in query order');
  assert.match(r.note, /20 largest of 50 city/);
});

test('repeated categories are added up, with a note', () => {
  const r = chart(['name', 'amount'], [['Alex', 80], ['Alex', 40], ['Jo', 220]]);
  assert.deepEqual(r.bars[0].values, [120, 220]);
  assert.match(r.note, /1 row repeats a name; their values are added up/);
});

test('one row becomes big-number cards', async () => {
  const r = chart(...await run('SELECT COUNT(*) AS orders, SUM(amount) AS revenue FROM orders'));
  assert.equal(r.type, 'number');
  assert.deepEqual(r.cards, [{ name: 'orders', value: 11 }, { name: 'revenue', value: 970 }]);
  const labelled = chart(['country', 'total'], [['SG', 385]]);
  assert.equal(labelled.type, 'number');
  assert.equal(labelled.caption, 'SG');
});

test('two number columns and nothing else is a scatter, colored by a small text column', () => {
  const r = chart(['height', 'weight'], [[170, 65], [180, 80], [160, 55]]);
  assert.equal(r.type, 'scatter');
  assert.equal(r.x, 'height');
  assert.deepEqual(r.ys, ['weight']);
  const s = chart(['team', 'height', 'weight'], [['a', 170, 65], ['b', 180, 80], ['a', 160, 55], ['b', 175, 70]], { type: 'scatter' });
  assert.equal(s.series, 'team');
  assert.deepEqual(s.names, ['a', 'b']);
  assert.equal(chart(['a'], [[1], [2]], { type: 'scatter' }).type, 'none');
});

test('NULLs leave gaps instead of zeros; negatives keep their sign', () => {
  const r = chart(['month', 'profit'], [['2025-01', 10], ['2025-02', null], ['2025-03', -4]]);
  assert.deepEqual(r.lines[0].points.map((p) => p.y), [10, null, -4]);
  const b = chart(['dept', 'profit'], [['a', -5], ['b', null], ['c', 3]]);
  assert.deepEqual(b.bars[0].values, [-5, null, 3]);
});

test('nothing to chart: no rows, text only, empty columns', () => {
  assert.match(chart(['a'], []).reason, /No rows/);
  assert.equal(chart(['name', 'note'], [['a', 'x'], ['b', 'y']]).type, 'none');
  assert.equal(kinds(['x'], [[null], ['']]).x, 'empty');
  assert.match(chart(['score', 'other'], [[3, 1], [9, 2], [4, 3]], { type: 'bar' }).reason, /Pick a column for X/);
});

test('overrides: chart type, X and Y', () => {
  const cols = ['country', 'month', 'revenue', 'cost'];
  const rows = [['SG', '2025-01', 10, 4], ['MY', '2025-02', 20, 6], ['SG', '2025-03', 30, 9]];
  const auto = chart(cols, rows);
  assert.equal(auto.type, 'line');
  const bar = chart(cols, rows, { type: 'bar', x: 'country' });
  assert.equal(bar.type, 'bar');
  assert.deepEqual(bar.categories, ['SG', 'MY']);
  const one = chart(cols, rows, { y: 'cost' });
  assert.deepEqual(one.ys, ['cost']);
  const sc = chart(cols, rows, { type: 'scatter', x: 'revenue', y: 'cost' });
  assert.equal(sc.type, 'scatter');
  assert.equal(sc.points.length, 3);
});

test('measures more than 10× apart get their own panels', () => {
  assert.deepEqual(groupByScale([{ name: 'a', max: 5 }, { name: 'b', max: 40 }, { name: 'c', max: 900 }]), [['a', 'b'], ['c']]);
  assert.deepEqual(groupByScale([{ name: 'a', max: 0 }, { name: 'b', max: 1e6 }]), [['a', 'b']], 'an all-zero column fits anywhere');
});

test('axis ticks and number formatting', () => {
  assert.deepEqual(niceTicks(0, 385), [0, 100, 200, 300, 400]);
  assert.deepEqual(niceTicks(-4, 10), [-5, 0, 5, 10]);
  assert.deepEqual(niceTicks(0, 0), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  assert.deepEqual(niceTicks(0.1, 0.3), [0.1, 0.15, 0.2, 0.25, 0.3]);
  assert.equal(fmt(1234.567), '1,234.57');
  assert.equal(fmt(2500000), '2.5M');
  assert.equal(fmt(null), '–');
});

test('one number column is a histogram', async () => {
  const r = chart(...await run('SELECT spend FROM customers'));
  assert.equal(r.type, 'histogram');
  assert.deepEqual(r.ys, ['spend']);
  assert.equal(r.n, 8);
  assert.equal(r.median, 97.5);
  assert.equal(r.bins.reduce((a, b) => a + b.count, 0), 8, 'every value lands in a bin');
  const ids = chart(...await run('SELECT id, amount FROM orders'));
  assert.equal(ids.type, 'histogram', 'the ID column is skipped, leaving one measure');
  assert.deepEqual(ids.ys, ['amount']);
  const forced = chart(...await run('SELECT name, spend FROM customers'), { type: 'histogram' });
  assert.equal(forced.type, 'histogram', 'forced even with a text column for X');
});

test('histogram bins: one per whole number when the range is small', () => {
  const b = histogram([1, 2, 2, 5, 5, 5]);
  assert.deepEqual(b.map((x) => [x.label, x.count]), [['1', 1], ['2', 2], ['3', 0], ['4', 0], ['5', 3]]);
  assert.ok(b[0].whole);
});

test('histogram bins: round edges, every value counted, top edge included', () => {
  const vals = Array.from({ length: 100 }, (_, i) => i * 3.7);
  const b = histogram(vals);
  assert.ok(b.length >= 5 && b.length <= 20, `${b.length} bins`);
  assert.equal(b.reduce((a, x) => a + x.count, 0), 100);
  for (let i = 1; i < b.length; i++) assert.equal(b[i].lo, b[i - 1].hi, 'bins touch');
  assert.ok(b[0].lo <= 0 && b.at(-1).hi >= 99 * 3.7);
  const top = histogram([0, 10, 20, 30, 40, 50.5]);
  assert.equal(top.at(-1).count, 1, 'the maximum lands in the last bin');
  assert.equal(top.reduce((a, x) => a + x.count, 0), 6);
});

test('histogram edge cases: one repeated value, NULLs and text left out with a note', () => {
  assert.deepEqual(histogram([2.5, 2.5, 2.5]), [{ lo: 2.5, hi: 2.5, count: 3, label: '2.5' }]);
  assert.deepEqual(histogram([]), []);
  const r = chart(['score'], [[1.5], [null], [2.5], ['n/a'], [3.5], [4.5], [5.5], [6.5], [7.5], [8.5], [9.5], [10.5]]);
  assert.equal(r.type, 'histogram');
  assert.equal(r.n, 10);
  assert.match(r.note, /1 NULL left out\. 1 value that isn’t a number left out\./);
  const many = chart(['a', 'b'], [[1, 2], [3, 4]], { type: 'histogram', y: 'b' });
  assert.deepEqual(many.ys, ['b']);
});
