// Unit tests for the SQL tab's schema helpers. The Profile query runs for real against the sample shop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { ident, insertAt, profileSQL } from '../public/js/labs/sql-schema.js';

const require = createRequire(import.meta.url);
const initSqlJs = require('sql.js');
const SAMPLE = readFileSync(new URL('../public/js/sql-engine.js', import.meta.url), 'utf8').match(/const SAMPLE = `([\s\S]*?)`;/)[1];
const shop = async () => { const db = new (await initSqlJs()).Database(); db.run(SAMPLE); return db; };

test('names are quoted only when they need it', () => {
  assert.equal(ident('customers'), 'customers');
  assert.equal(ident('customer_id'), 'customer_id');
  assert.equal(ident('order'), '"order"', 'keyword');
  assert.equal(ident('Order'), '"Order"');
  assert.equal(ident('unit price'), '"unit price"');
  assert.equal(ident('2024'), '"2024"');
  assert.equal(ident('say "hi"'), '"say ""hi"""');
});

test('inserting a name adds spaces only where words would run together', () => {
  assert.deepEqual(insertAt('SELECT ', 7, 7, 'name'), { text: 'SELECT name', cursor: 11 });
  assert.deepEqual(insertAt('SELECT', 6, 6, 'name'), { text: 'SELECT name', cursor: 11 });
  assert.deepEqual(insertAt('SELECT a,', 9, 9, 'b'), { text: 'SELECT a,b', cursor: 10 });
  assert.deepEqual(insertAt('SELECT FROM t', 7, 7, 'x'), { text: 'SELECT x FROM t', cursor: 8 });
  assert.deepEqual(insertAt('COUNT()', 6, 6, 'id'), { text: 'COUNT(id)', cursor: 8 });
  assert.deepEqual(insertAt('SELECT old FROM t', 7, 10, 'new'), { text: 'SELECT new FROM t', cursor: 10 }, 'replaces a selection');
  assert.deepEqual(insertAt('', 0, 0, 'orders'), { text: 'orders', cursor: 6 });
});

test('the Profile query runs and describes every column', async () => {
  const db = await shop();
  const cols = db.exec('PRAGMA table_info(customers)')[0].values.map(([, n, t]) => [n, t]);
  const [r] = db.exec(profileSQL('customers', cols));
  assert.deepEqual(r.columns, ['column_name', 'type', 'nulls', 'distinct_values', 'min_value', 'max_value', 'avg_value']);
  const row = (n) => Object.fromEntries(r.columns.map((c, i) => [c, r.values.find((v) => v[0] === n)[i]]));
  assert.equal(r.values.length, 5);
  assert.deepEqual(row('country'), { column_name: 'country', type: 'TEXT', nulls: 0, distinct_values: 5, min_value: 'ID', max_value: 'VN', avg_value: null });
  assert.deepEqual(row('spend'), { column_name: 'spend', type: 'REAL', nulls: 0, distinct_values: 8, min_value: 0, max_value: 310, avg_value: 121.25 });
});

test('Profile handles awkward names and untyped CSV columns', async () => {
  const db = await shop();
  db.run(`CREATE TABLE "my data" ("order" TEXT, "unit price" TEXT, "it's" INTEGER); INSERT INTO "my data" VALUES ('a', '1.5', NULL), ('b', NULL, 2);`);
  const [r] = db.exec(profileSQL('my data', [['order', 'TEXT'], ['unit price', 'TEXT'], ["it's", 'INTEGER']]));
  assert.deepEqual(r.values.map((v) => [v[0], v[2], v[3], v[6]]), [['order', 0, 2, null], ['unit price', 1, 1, null], ["it's", 1, 1, 2]]);
  assert.match(profileSQL('t', [['x', '']]), /'ANY' AS type/);
});

test('the engine reports columns, primary keys and foreign keys', async () => {
  // Same PRAGMA calls as schema() in sql-engine.js.
  const db = await shop();
  const info = db.exec('PRAGMA table_info("orders")')[0].values.map(([, col, type, notNull, , pk]) => [col, type, !!notNull, pk]);
  assert.deepEqual(info[0], ['id', 'INTEGER', false, 1]);
  assert.deepEqual(info[1], ['customer_id', 'INTEGER', false, 0]);
  const fks = db.exec('PRAGMA foreign_key_list("orders")')[0].values.map(([, , table, from, to]) => [from, table, to]);
  assert.deepEqual(fks, [['customer_id', 'customers', 'id']]);
  const engine = readFileSync(new URL('../public/js/sql-engine.js', import.meta.url), 'utf8');
  assert.match(engine, /PRAGMA table_info\(\$\{quote\(name\)\}\)[\s\S]*\[col, type, !!notNull, pk\]/);
  assert.match(engine, /PRAGMA foreign_key_list\(\$\{quote\(name\)\}\)[\s\S]*\[from, table, to\]/);
});
