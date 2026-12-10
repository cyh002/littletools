/* SQL worker: SQLite (sql.js WASM) in memory. A classic worker, because importScripts is the
   simplest way to load sql.js; its files are served locally from /vendor, never via a CDN.
   Messages in:  { type: 'reset' } | { type: 'run', sql } | { type: 'import', table, text, format, typed }
   Messages out: { results: [{ columns, values, capped }], schema: [[name, sql, rowCount, columns, foreignKeys]] } | { error } */
importScripts('/vendor/sql-wasm.js');

const MAX_STATEMENTS = 20;
const MAX_ROWS = 1000;
let db, engine;
const init = () => (engine ??= initSqlJs({ locateFile: (f) => '/vendor/' + f }));

// A small shop to practise joins and GROUP BY on. All names are made up.
const SAMPLE = `
CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, country TEXT, spend REAL, joined TEXT);
INSERT INTO customers VALUES
 (1,'Alex','SG',120,'2025-01-14'),(2,'Sam','ID',80,'2025-02-02'),(3,'Jo','SG',220,'2025-02-20'),
 (4,'Kim','MY',100,'2025-03-08'),(5,'Ravi','SG',45,'2025-04-11'),(6,'Linh','VN',310,'2025-05-27'),
 (7,'Ana','PH',95,'2025-06-03'),(8,'Mei','MY',0,'2025-07-19');
CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), item TEXT, amount REAL, ordered_at TEXT);
INSERT INTO orders VALUES
 (1,1,'keyboard',80,'2025-03-01'),(2,1,'keycaps',40,'2025-04-02'),(3,3,'monitor',220,'2025-04-15'),
 (4,2,'mouse',35,'2025-05-05'),(5,2,'mousepad',45,'2025-05-06'),(6,4,'headphones',100,'2025-06-10'),
 (7,6,'desk',250,'2025-06-30'),(8,6,'lamp',60,'2025-07-01'),(9,5,'cable',15,'2025-07-04'),
 (10,7,'webcam',95,'2025-08-12'),(11,5,'stand',30,'2025-08-20');`;

async function reset() {
  const SQL = await init();
  db?.close();
  db = new SQL.Database();
  db.run(SAMPLE);
}

const quote = (name) => '"' + name.replaceAll('"', '""') + '"';

/** Each table: [name, CREATE sql, row count, columns [[name, type, notNull, pkOrder]], foreign keys [[column, table, column]]]. */
function schema() {
  const tables = db.exec("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")[0]?.values || [];
  return tables.map(([name, sql]) => {
    const columns = (db.exec(`PRAGMA table_info(${quote(name)})`)[0]?.values || []).map(([, col, type, notNull, , pk]) => [col, type, !!notNull, pk]);
    const fks = (db.exec(`PRAGMA foreign_key_list(${quote(name)})`)[0]?.values || []).map(([, , table, from, to]) => [from, table, to]);
    return [name, sql, db.exec('SELECT COUNT(*) FROM ' + quote(name))[0].values[0][0], columns, fks];
  });
}

function runStatements(sql) {
  const results = [];
  let count = 0;
  for (const stmt of db.iterateStatements(sql)) {
    try {
      if (++count > MAX_STATEMENTS) throw Error(`Maximum ${MAX_STATEMENTS} statements`);
      let columns = stmt.getColumnNames();
      const rows = [];
      let capped = false;
      while (stmt.step()) {
        if (!columns.length) columns = stmt.getColumnNames();
        if (rows.length === MAX_ROWS) { capped = true; break; }
        rows.push(stmt.get().map((v) => (v instanceof Uint8Array ? `[BLOB ${v.length} bytes]` : v)));
      }
      if (columns.length) results.push({ columns, values: rows, capped });
    } finally {
      stmt.free();
    }
  }
  return results;
}

// Pick INTEGER or REAL for a column only when every non-empty value fits; otherwise TEXT.
function columnType(values) {
  const filled = values.filter((v) => v.trim() !== '');
  if (!filled.length) return 'TEXT';
  if (filled.every((v) => /^-?(0|[1-9]\d{0,14})$/.test(v.trim()))) return 'INTEGER';
  if (filled.every((v) => /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v.trim()))) return 'REAL';
  return 'TEXT';
}

async function importTable({ table, text, csv, format = 'csv', typed }) {
  const { parseTable } = await import('./csv.js?v=2');
  // A tab opened before this build can still send the previous CSV-only message.
  const rows = parseTable(text ?? csv, format);
  const header = rows.shift();
  if (!header?.length || header.length > 100 || rows.length > 10000) throw Error('Maximum 100 columns and 10,000 rows');
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,47}$/.test(table) || /^sqlite_/i.test(table)) throw Error('Table name: letters, digits and _ only, starting with a letter');
  const names = header.map((v, i) => v.trim() || 'column_' + (i + 1));
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw Error('Duplicate column names in the header');
  const bad = rows.findIndex((r) => r.length !== names.length);
  if (bad >= 0) throw Error(`Row ${bad + 2} has ${rows[bad].length} cells, the header has ${names.length}`);

  const types = names.map((_, i) => (typed ? columnType(rows.map((r) => r[i])) : 'TEXT'));
  const convert = (v, type) => (type === 'TEXT' ? v : v.trim() === '' ? null : Number(v));

  const ddl = `CREATE TABLE ${quote(table)} (${names.map((n, i) => quote(n) + ' ' + types[i]).join(', ')})`;
  return insertRows(table, ddl, names.length, rows.map(r => r.map((v, i) => convert(v, types[i]))));
}

function insertRows(table, ddl, width, rows) {
  db.run('SAVEPOINT add_table');
  try {
    db.run(ddl);
    const stmt = db.prepare(`INSERT INTO ${quote(table)} VALUES (${Array(width).fill('?').join(',')})`);
    try {
      for (const row of rows) stmt.run(row);
    } finally {
      stmt.free();
    }
    db.run('RELEASE add_table');
  } catch (e) {
    db.run('ROLLBACK TO add_table; RELEASE add_table');
    throw e;
  }
  return runStatements(`SELECT * FROM ${quote(table)} LIMIT 100`);
}

self.onmessage = async ({ data }) => {
  try {
    if (!db || data.type === 'reset') await reset();
    let results = [];
    if (data.type === 'run') {
      if (data.sql.length > 30000) throw Error('SQL too long (30,000 characters max)');
      results = runStatements(data.sql);
    }
    if (data.type === 'sample') {
      const { createSQL } = await import('./labs/sql-sample-data.js?v=1');
      results = insertRows(data.schema.name, createSQL(data.schema), data.schema.columns.length, data.rows);
    }
    if (data.type === 'import') results = await importTable(data);
    self.postMessage({ results, schema: schema() });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
