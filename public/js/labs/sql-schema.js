// SQL schema helpers: identifier quoting, inserting a name into the query, and the Profile query.
// Pure functions, tested in node.

const KEYWORDS = new Set(('select from where group by order having limit offset join left right inner outer full cross on using as and or not ' +
  'in is null like glob between case when then else end distinct all union except intersect insert update delete create drop table index ' +
  'view values set into default primary key foreign references check unique collate asc desc with recursive exists cast').split(' '));

/** A name as SQL: bare when it's a plain word, double-quoted otherwise (spaces, keywords like "order"). */
export function ident(name) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !KEYWORDS.has(name.toLowerCase()) ? name : '"' + name.replaceAll('"', '""') + '"';
}

/**
 * Puts `token` at the cursor (replacing any selection). Adds a space before it when it would otherwise
 * run into the previous word, and after it when it would run into the next.
 * Returns { text, cursor }.
 */
export function insertAt(text, start, end, token) {
  const before = text.slice(0, start), after = text.slice(end);
  const lead = /[\w")\]]$/.test(before) ? ' ' : '';
  const trail = /^[\w"(]/.test(after) ? ' ' : '';
  const piece = lead + token + trail;
  return { text: before + piece + after, cursor: start + lead.length + token.length };
}

const NUMERIC = /INT|REAL|FLOA|DOUB|NUM|DEC/i;

/** One row per column: NULLs, distinct values, min, max and (for number columns) the average. */
export function profileSQL(table, columns) {
  const t = ident(table);
  const parts = columns.map(([name, type]) => {
    const c = ident(name);
    const lit = "'" + name.replaceAll("'", "''") + "'";
    const avg = NUMERIC.test(type || '') ? `ROUND(AVG(${c}), 2)` : 'NULL';
    return `SELECT ${lit} AS column_name, ${"'" + (type || 'ANY').replaceAll("'", "''") + "'"} AS type,\n  COUNT(*) - COUNT(${c}) AS nulls, COUNT(DISTINCT ${c}) AS distinct_values,\n  MIN(${c}) AS min_value, MAX(${c}) AS max_value, ${avg} AS avg_value\nFROM ${t}`;
  });
  return `-- Profile of ${table}: one row per column\n` + parts.join('\nUNION ALL\n') + ';';
}
