import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDDL, createSQL, generate } from '../public/js/labs/sql-sample-data.js';

test('schema edits round trip through DDL with decimal commas, keys and nullability', () => {
  const schema = parseDDL('CREATE TABLE [sales] ("order" INT PRIMARY KEY, amount DECIMAL(8, 2) NOT NULL, label VARCHAR(20))');
  assert.deepEqual(parseDDL(createSQL(schema)), schema);
  schema.columns[1].rule = '-12.50 to -12.50';
  schema.columns[2].rule = '"A,B"';
  const { rows, csv } = generate(schema, 10000);
  assert.deepEqual(rows.at(-1), [10000, -12.5, 'A,B']);
  assert.match(csv, /10000,-12.5,"A,B"$/);
});

test('invalid schema and impossible sample rules surface before export', () => {
  for (const ddl of ['CREATE TABLE t (a INTEGER); DROP TABLE orders;', 'CREATE TABLE t (a INT, A TEXT)',
    'CREATE TABLE t (a INT REFERENCES x)', 'CREATE TABLE t (a REAL PRIMARY KEY)']) {
    assert.throws(() => parseDDL(ddl));
  }
  const schema = parseDDL('CREATE TABLE t (d DATE)');
  schema.columns[0].rule = '2025-02-30 to 2025-04-01';
  assert.throws(() => generate(schema, 10), /ISO date/);
  assert.throws(() => generate(schema, 10001), /rows/);
});
