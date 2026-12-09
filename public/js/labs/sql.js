// SQL: SQLite in a browser worker. Ctrl+Enter runs (just the selection, if any).
import { $, el, status, table, download, copyWithFeedback, onSubmitKey } from '../ui.js?v=2';
import { toCSV } from '../csv.js';

const TIMEOUT_MS = 10000;
const MAX_CSV_BYTES = 1000000;
const EXAMPLES = {
  group: 'SELECT country, COUNT(*) AS customers, SUM(spend) AS total_spend\nFROM customers\nGROUP BY country\nORDER BY total_spend DESC;',
  join: 'SELECT c.name, o.item, o.amount, o.ordered_at\nFROM orders o\nJOIN customers c ON c.id = o.customer_id\nORDER BY o.ordered_at;',
  left: '-- customers who never ordered\nSELECT c.name, c.country\nFROM customers c\nLEFT JOIN orders o ON o.customer_id = c.id\nWHERE o.id IS NULL;',
  window: 'SELECT name, country, spend,\n  RANK() OVER (PARTITION BY country ORDER BY spend DESC) AS rank_in_country\nFROM customers;',
  cte: 'WITH monthly AS (\n  SELECT substr(ordered_at, 1, 7) AS month, SUM(amount) AS revenue\n  FROM orders GROUP BY month\n)\nSELECT month, revenue,\n  SUM(revenue) OVER (ORDER BY month) AS running_total\nFROM monthly;',
};

let worker, timer, busy = false, started = 0, last = null, jobStatus = 'sql-status';

function stop(message) {
  clearTimeout(timer);
  worker?.terminate();
  worker = null;
  busy = false;
  status(jobStatus, message, true);
}

function job(data, statusId = 'sql-status') {
  if (busy) return status(statusId, 'The SQL engine is busy. Try again when the current operation finishes.');
  jobStatus = statusId;
  busy = true;
  started = performance.now();
  status(jobStatus, 'Running…');
  if (!worker) {
    worker = new Worker('/js/sql-engine.js');
    worker.onerror = () => stop('SQL engine failed to load. Run npm install and npm run build before deploying.');
    worker.onmessage = ({ data }) => done(data);
  }
  timer = setTimeout(() => stop('Timed out after 10 s. The in-memory database was reset; re-import your data.'), TIMEOUT_MS);
  worker.postMessage(data);
}

function done(r) {
  clearTimeout(timer);
  busy = false;
  const ms = Math.round(performance.now() - started);
  if (r.error) return status(jobStatus, r.error, true);
  renderSchema(r.schema);
  const root = $('sql-results');
  root.replaceChildren();
  last = r.results.at(-1) || null;
  r.results.forEach((result, i) => {
    const label = `${result.values.length}${result.capped ? '+' : ''} row${result.values.length === 1 ? '' : 's'}` + (r.results.length > 1 ? ` · result ${i + 1}` : '');
    const wrap = el('div', undefined, 'table-wrap');
    wrap.append(table(result.columns, result.values));
    root.append(el('p', label, 'muted'), wrap);
  });
  if (!r.results.length) root.append(el('p', 'Statement ran. Nothing to show.', 'muted'));
  $('sql-export').disabled = $('sql-markdown').disabled = !last;
  status(jobStatus, `Done in ${ms} ms.`);
}

function renderSchema(schema) {
  const root = $('sql-schema');
  root.replaceChildren();
  if (!schema.length) return root.append(el('p', '(empty database)', 'muted'));
  for (const [name, sql, count] of schema) {
    const d = el('details');
    const s = el('summary');
    s.append(el('code', name), el('span', ` ${count} row${count === 1 ? '' : 's'}`, 'muted'));
    const peek = el('button', 'SELECT *', 'secondary small');
    peek.type = 'button';
    peek.addEventListener('click', (e) => {
      e.preventDefault();
      $('query').value = `SELECT * FROM "${name.replaceAll('"', '""')}" LIMIT 100;`;
      runQuery();
    });
    s.append(peek);
    d.append(s, el('pre', sql, 'preview'));
    root.append(d);
  }
}

function runQuery() {
  const q = $('query');
  const selected = q.value.slice(q.selectionStart, q.selectionEnd);
  job({ type: 'run', sql: selected.trim() ? selected : q.value });
}

const markdown = ({ columns, values }) => {
  const cell = (v) => String(v ?? 'NULL').replaceAll('|', '\\|').replaceAll('\n', ' ');
  return [`| ${columns.map(cell).join(' | ')} |`, `| ${columns.map(() => '---').join(' | ')} |`, ...values.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
};

function importCSV(csv) {
  if (csv.length > MAX_CSV_BYTES || new TextEncoder().encode(csv).length > MAX_CSV_BYTES) {
    return status('sql-import-status', 'CSV data can be up to 1 MB.', true);
  }
  if (!csv.trim()) return status('sql-import-status', 'Add CSV data with column names in the first row.', true);
  job({ type: 'import', table: $('table-name').value, csv, typed: $('csv-typed').checked }, 'sql-import-status');
}

async function importFile(file) {
  try {
    if (!file) throw Error('Choose a CSV file first.');
    if (file.size > MAX_CSV_BYTES) throw Error('CSV files can be up to 1 MB.');
    // Suggest a table name from the file name: "Q3 sales.csv" -> q3_sales
    if (!$('table-name').dataset.touched) {
      const guess = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z_]+/, '').slice(0, 48);
      if (guess) $('table-name').value = guess;
    }
    importCSV(await file.text());
  } catch (e) {
    status('sql-import-status', e.message, true);
  }
}

let loaded = false;
/** Called when the SQL tab is first opened, so the WASM only loads if someone wants it. */
export function load() {
  if (loaded) return;
  loaded = true;
  job({ type: 'run', sql: $('query').value }); // the worker builds the sample DB on first use

}

export function init() {
  $('sql-run').onclick = runQuery;
  onSubmitKey($('query'), runQuery);
  $('sql-reset').onclick = () => job({ type: 'reset' });
  $('sql-example').onchange = () => {
    const v = EXAMPLES[$('sql-example').value];
    if (v) { $('query').value = v; runQuery(); }
    $('sql-example').value = '';
  };
  $('table-name').addEventListener('input', () => { $('table-name').dataset.touched = '1'; });
  const importPasted = () => importCSV($('csv-text').value);
  $('sql-import-text').onclick = importPasted;
  onSubmitKey($('csv-text'), importPasted);
  $('sql-import').onclick = () => importFile($('csv-file').files[0]);
  $('csv-file').onchange = () => importFile($('csv-file').files[0]);
  $('sql-export').onclick = () => last && download('results.csv', toCSV([last.columns, ...last.values]), 'text/csv');
  $('sql-markdown').onclick = (e) => last && copyWithFeedback(e.currentTarget, markdown(last));

  // Drop a CSV anywhere on the SQL lab.
  const zone = $('sql');
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dropping'); });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('dropping'); });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('dropping');
    importFile(e.dataTransfer.files[0]);
  });
}
