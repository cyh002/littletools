import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profileTable,tokenCounts,plainCSV,guessKind,MISSING_TOKENS} from '../public/js/labs/profile-core.js';
import {dataBlocks,withBlock,blockName,addHistory,guessLang,HISTORY_MAX} from '../public/js/scratch-blocks.js';
import {validateScratch} from '../public/js/scratchpad.js';
import {dataRows} from '../public/js/labs/quick-core.js';

const sample = dataRows(`id,name,country,plan,signup,spend
1,Alice,SG,pro,2026-01-04,120.5
2,Bob,MY,free,2026-02-11,0
3,Charlie,sg,pro,2026-02-20,88
4,Dana,ID,team,2026-03-02,NA
5,Eve,SG ,free,,15
6,Finn,SG,free,2026-04-01,"1,200"
7,Gus,SG,free,2026-04-02,9000`);
const col = (p, name) => p.columns.find((c) => c.name === name);

test('profile counts blanks and placeholder values as missing, and flags them', () => {
  const p = profileTable(sample.columns, sample.rows);
  assert.equal(p.summary.missingCells, 2);
  assert.equal(p.summary.completeRows, 5);
  assert.equal(col(p, 'spend').missing, 1);
  assert.match(col(p, 'spend').flags.join(' '), /"NA" ×1/);
  assert.equal(col(p, 'signup').missing, 1);
  assert.equal(tokenCounts(sample.rows).na, 1);
  assert.equal(tokenCounts(sample.rows)[''], 1);
  assert.ok(MISSING_TOKENS.includes('#n/a'));
});

test('unticking a token keeps it as a real value', () => {
  const p = profileTable(sample.columns, sample.rows, {tokens: MISSING_TOKENS.filter((t) => t !== 'na')});
  assert.equal(col(p, 'spend').missing, 0);
  assert.match(col(p, 'spend').flags.join(' '), /not a number: "NA"/i);
});

test('drop and fill change what is left; the result rows are exportable', () => {
  const drop = profileTable(sample.columns, sample.rows, {mode: 'drop'});
  assert.equal(drop.summary.rows, 5);
  assert.equal(drop.summary.sourceRows, 7);
  assert.equal(drop.summary.missingCells, 0);
  assert.deepEqual(drop.rows.map((r) => r[1]), ['Alice', 'Bob', 'Charlie', 'Finn', 'Gus']);
  const fill = profileTable(sample.columns, sample.rows, {mode: 'fill'});
  assert.equal(fill.summary.rows, 7);
  assert.equal(fill.summary.filled, 2);
  assert.equal(fill.rows[3][5], 104.25); // median of 120.5, 0, 88, 15, 1200, 9000
  assert.equal(fill.heatmap.rows[3][5], 2);
  const asis = profileTable(sample.columns, sample.rows);
  assert.equal(asis.rows[3][5], ''); // placeholders become blank in the result
});

test('types, quick stats and flags', () => {
  const p = profileTable(sample.columns, sample.rows);
  assert.equal(col(p, 'id').kind, 'id');
  assert.equal(col(p, 'name').kind, 'category');
  assert.equal(col(p, 'signup').kind, 'date');
  assert.deepEqual(col(p, 'signup').range, ['2026-01-04', '2026-04-02']);
  const spend = col(p, 'spend');
  assert.equal(spend.kind, 'number');
  assert.equal(spend.stats.n, 6);
  assert.equal(spend.stats.min, 0);
  assert.equal(spend.stats.max, 9000);
  assert.equal(spend.stats.outliers, 1);
  assert.match(spend.flags.join(' '), /written with symbols/);
  assert.match(spend.flags.join(' '), /Right-skewed/);
  assert.match(col(p, 'country').flags.join(' '), /"SG" \/ "sg" \/ "SG "/);
  assert.equal(profileTable(sample.columns, sample.rows, {iqr: 3}).columns[5].stats.outliers, 1);
});

test('type override and duplicates', () => {
  const p = profileTable(['code', 'n'], [['a1', '1'], ['a1', '1'], ['b2', '2']], {kinds: {1: 'category'}});
  assert.equal(p.summary.duplicates, 1);
  assert.equal(p.columns[1].kind, 'category');
  assert.equal(p.columns[1].auto, false);
  assert.equal(p.columns[1].guessed, 'number');
  assert.equal(guessKind('order_id', ['A-1', 'A-2', 'A-3', 'A-4', 'A-5']), 'id');
  assert.equal(guessKind('note', ['x'.repeat(60)]), 'text');
});

test('heat map samples large tables to at most 300 rows', () => {
  const rows = Array.from({length: 1000}, (_, i) => [i % 10 ? String(i) : 'NA']);
  const p = profileTable(['x'], rows);
  assert.equal(p.heatmap.rows.length, 300);
  assert.equal(p.heatmap.sampled, true);
  assert.equal(p.summary.missingCells, 100);
});

test('plain CSV quotes only when needed so values round-trip', () => {
  assert.equal(plainCSV(['a', 'b'], [['-3', 'x, y'], [null, ' s'], ['say "hi"', {k: 1}]]), 'a,b\n-3,"x, y"\n," s"\n"say ""hi""","{""k"":1}"');
  assert.deepEqual(dataRows(plainCSV(sample.columns, sample.rows)).rows, sample.rows);
});

test('Scratchpad data blocks: named fences are listed, added and replaced in place', () => {
  const note = 'Notes\n\n```sql\nselect 1\n```\n';
  const a = withBlock(note, 'csv', 'customers', 'id\n1');
  assert.equal(a.replaced, false);
  assert.equal(a.text, note + '\n```csv customers\nid\n1\n```\n');
  const b = withBlock(a.text, 'csv', 'customers', 'id\n2\n');
  assert.equal(b.replaced, true);
  assert.equal(b.text, note + '\n```csv customers\nid\n2\n```\n');
  const c = withBlock(b.text, 'json', 'sample', '[{"a":"```"}]');
  assert.match(c.text, /````json sample\n\[\{"a":"```"\}\]\n````\n$/);
  assert.deepEqual(dataBlocks(c.text).map((x) => [x.lang, x.name, x.body]), [['csv', 'customers', 'id\n2'], ['json', 'sample', '[{"a":"```"}]']]);
  assert.deepEqual(dataBlocks('```csv\na\n1\n```').map((x) => [x.name, x.body]), [['', 'a\n1']]);
  assert.deepEqual(dataBlocks('```python\nx=1\n```\n'), []);
  assert.equal(blockName(' my data! '), 'my_data');
  assert.equal(blockName(''), 'data');
});

test('Scratchpad size is validated and optional', () => {
  assert.equal(validateScratch({}).size, null);
  assert.deepEqual(validateScratch({size: {w: 100, h: 9000}}).size, {w: 320, h: 4000});
  assert.equal(validateScratch({size: {w: 'x', h: 3}}).size, null);
});

test('copy history keeps the newest 20, de-duplicates repeats and stubs oversized copies', () => {
  let h = [];
  h = addHistory(h, 'a,b\n1,2', 'Data explorer · Copy result CSV', 1);
  h = addHistory(h, 'a,b\n1,2', 'Data explorer · Copy result CSV', 2);
  assert.equal(h.length, 1);
  assert.equal(h[0].time, 2);
  h = addHistory(h, '', 'empty');
  assert.equal(h.length, 1);
  h = addHistory(h, 'x'.repeat(20001), 'SQL · Copy');
  assert.deepEqual([h[0].tooLarge, h[0].text, h[0].size], [true, undefined, 20001]);
  for (let i = 0; i < 30; i++) h = addHistory(h, 'v' + i, 'JSON · Copy', i);
  assert.equal(h.length, HISTORY_MAX);
  assert.equal(h[0].text, 'v29');
  assert.equal(guessLang('[{"a":1}]'), 'json');
  assert.equal(guessLang('a,b\n1,2'), 'csv');
  assert.equal(guessLang('a\tb\n1\t2'), 'tsv');
  assert.equal(guessLang('{not json'), 'text');
  assert.equal(guessLang('hello'), 'text');
});
