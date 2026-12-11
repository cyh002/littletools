// The same schema drives the visual editor, SQLite table and exported headers.
import { parseCSV, toCSV } from '../csv.js?v=3';

const namePattern = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;
export const quoteName = name => '"' + name.replaceAll('"', '""') + '"';
const types = /^(INTEGER|INT|TEXT|REAL|DATE|BOOLEAN|(?:N?VARCHAR)(?:\(\d+\))?|(?:DECIMAL|NUMERIC)(?:\(\d+,\d+\))?)$/;
export const typeOptions = ['INTEGER', 'VARCHAR(20)', 'TEXT', 'DECIMAL(10,2)', 'REAL', 'DATE', 'BOOLEAN'];

function kind(type) {
  if (/^(INT|INTEGER)$/.test(type)) return 'integer';
  if (/^(DATE|BOOLEAN|REAL)$/.test(type)) return type.toLowerCase();
  return /^(NUMERIC|DECIMAL)/.test(type) ? 'decimal' : 'text';
}

export function defaultRule(type) {
  switch (kind(type)) {
    case 'integer': return 'Sequence from 1';
    case 'date': return '2025-01-01 to 2025-12-31';
    case 'boolean': return '0, 1';
    case 'decimal': {
      const params = type.match(/\d+/g)?.map(Number);
      if (params && params[0] - params[1] < 3) {
        const maximum = ((10 ** params[0] - 1) / 10 ** params[1]).toFixed(params[1]);
        return '0 to ' + maximum;
      }
      return '10 to 100';
    }
    case 'real': return '10 to 100';
    default: return 'A, B';
  }
}

export function validateSchema({ name, columns }) {
  if (!namePattern.test(name) || /^sqlite_/i.test(name)) throw Error('Use a table name of up to 48 letters, digits or underscores, starting with a letter or underscore. The sqlite_ prefix is reserved.');
  if (!columns.length || columns.length > 32) throw Error('Choose between 1 and 32 columns.');
  const names = new Set();
  for (const col of columns) {
    if (!namePattern.test(col.name)) throw Error('Each column needs a name of up to 48 letters, digits or underscores, starting with a letter or underscore.');
    if (names.has(col.name.toLowerCase())) throw Error('Duplicate column name: ' + col.name);
    names.add(col.name.toLowerCase());
    if (!types.test(col.type)) throw Error('Unsupported SQL type: ' + col.type);
    if (col.primary && kind(col.type) !== 'integer') throw Error('Use an integer column for the primary key.');
    const params = col.type.match(/\d+/g)?.map(Number);
    if (params && (!params[0] || (kind(col.type) === 'decimal' && (params[0] > 15 || params[1] > params[0])))) {
      throw Error('Check the length or precision for ' + col.name + '. Decimal precision can be 1–15 and scale cannot exceed precision.');
    }
  }
  if (columns.filter(c => c.primary).length > 1) throw Error('Use a single integer primary key.');
}

export function createSQL(schema) {
  validateSchema(schema);
  return 'CREATE TABLE ' + quoteName(schema.name) + ' (\n' + schema.columns.map(c =>
    '  ' + quoteName(c.name) + ' ' + c.type + (c.primary ? ' PRIMARY KEY' : '') + (c.required ? ' NOT NULL' : '')
  ).join(',\n') + '\n);';
}

// Accept a single table definition. Rebuild it from parsed fields before execution.
export function parseDDL(sql) {
  const id = '(?:"(\\w+)"|\\[(\\w+)\\]|(\\w+))';
  const head = sql.trim().match(new RegExp('^CREATE\\s+TABLE\\s+' + id + '\\s*\\(([\\s\\S]+)\\)\\s*;?$', 'i'));
  if (!head) throw Error('Paste one CREATE TABLE statement with a table name and column definitions.');
  const definition = new RegExp('^' + id + '\\s+([a-z]+(?:\\s*\\(\\s*\\d+(?:\\s*,\\s*\\d+)?\\s*\\))?)((?:\\s+(?:PRIMARY\\s+KEY|NOT\\s+NULL))*)$', 'i');
  const columns = head[4].split(/,(?![^()]*\))/).map(part => {
    const m = part.trim().match(definition);
    if (!m) throw Error('Unsupported column definition: ' + part.trim().slice(0, 90));
    if ((m[5].match(/PRIMARY/gi) || []).length > 1 || (m[5].match(/NOT/gi) || []).length > 1) throw Error('A column constraint is repeated.');
    const type = m[4].replace(/\s/g, '').toUpperCase();
    return { name: m[1] || m[2] || m[3], type, rule: defaultRule(type), primary: /PRIMARY/i.test(m[5]), required: /NOT/i.test(m[5]) };
  });
  const schema = { name: head[1] || head[2] || head[3], columns };
  validateSchema(schema);
  return schema;
}

const between = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
function generator(col, count) {
  const type = kind(col.type);
  const rule = col.rule.trim();
  const fail = hint => { throw Error(col.name + ': ' + hint); };
  if (type === 'integer') {
    const sequence = /^sequence from (-?\d+)$/i.exec(rule);
    if (sequence) {
      const start = Number(sequence[1]);
      if (![start, start + count - 1].every(Number.isSafeInteger)) fail('Choose a smaller sequence.');
      return i => start + i;
    }
    if (col.primary) fail('Use “Sequence from 1” or another starting number for the primary key.');
  }
  if (['integer', 'decimal', 'real'].includes(type)) {
    const range = rule.match(/^(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)$/i);
    if (!range) fail('Enter a range, such as 10 to 100.');
    const params = col.type.match(/\d+/g)?.map(Number);
    const scale = type === 'integer' ? 0 : params?.[1] ?? 2;
    const factor = 10 ** scale;
    const [low, high] = range.slice(1).map(n => Math.round(Number(n) * factor));
    if (![low, high, high - low + 1].every(Number.isSafeInteger) || low > high ||
      range.slice(1).some(n => (n.split('.')[1]?.replace(/0+$/, '').length || 0) > scale) ||
      (params && Math.max(Math.abs(low), Math.abs(high)) >= 10 ** params[0])) fail('Check the range and precision for ' + col.type + '.');
    return () => between(low, high) / factor;
  }
  if (type === 'date') {
    const dates = rule.split(/\s+to\s+/i);
    const days = dates.map(s => Date.parse(s + 'T00:00:00Z') / 86400000);
    if (dates.length !== 2 || days.some((n, i) => !Number.isFinite(n) || new Date(n * 86400000).toISOString().slice(0, 10) !== dates[i]) || days[0] > days[1]) {
      fail('Use an ISO date range, such as 2025-01-01 to 2025-12-31.');
    }
    return () => new Date(between(...days) * 86400000).toISOString().slice(0, 10);
  }
  const parsed = parseCSV(rule);
  const choices = parsed[0]?.map(s => s.trim());
  if (parsed.length !== 1 || !choices?.every(Boolean)) fail('Enter comma-separated sample values.');
  if (type === 'boolean' && choices.some(v => !['0', '1'].includes(v))) fail('Choose 0, 1, or both.');
  const length = col.type.match(/\d+/)?.[0];
  if (length && choices.some(s => [...s].length > Number(length))) fail('A sample value exceeds the declared length.');
  return () => {
    const value = choices[between(0, choices.length - 1)];
    return type === 'boolean' ? Number(value) : value;
  };
}

// Preserve signed numeric values and retain the shared spreadsheet formula protection for text.
const csvRow = row => row.map(v => typeof v === 'number' ? String(v) : toCSV([[v]])).join(',');
export function generate(schema, count) {
  validateSchema(schema);
  if (!Number.isInteger(count) || count < 1 || count > 10000) throw Error('Choose 1 to 10,000 rows.');
  const generators = schema.columns.map(c => generator(c, count));
  const headers = schema.columns.map(c => c.name);
  const lines = [csvRow(headers)], rows = [];
  const encoder = new TextEncoder();
  let bytes = encoder.encode(lines[0]).length;
  for (let i = 0; i < count; i++) {
    const row = generators.map(make => make(i));
    const line = csvRow(row);
    bytes += 2 + encoder.encode(line).length;
    if (bytes > 1000000) throw Error('Generated CSV exceeds 1 MB. Reduce the row count or sample length.');
    lines.push(line);
    rows.push(row);
  }
  return { schema, headers, rows, csv: lines.join('\r\n') };
}
