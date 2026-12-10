// SQL: SQLite in a browser worker. Ctrl+Enter runs (just the selection, if any).
import { $, el, status, table, download, saveBlob, copyWithFeedback, onSubmitKey } from '../ui.js?v=4';
import { toCSV } from '../csv.js?v=3';
import { pick, draw, svgString, pngBlob } from './sql-chart.js?v=3';
import { initSamples } from './sql-sample.js?v=3';
import { ident, insertAt, profileSQL } from './sql-schema.js?v=2';

const TIMEOUT_MS = 10000;
const MAX_IMPORT_BYTES = 1000000;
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

let onSuccess;

function job(data, statusId = 'sql-status', afterSuccess) {
  if (busy) return status(statusId, 'The SQL engine is busy. Try again when the current operation finishes.');
  onSuccess = afterSuccess;
  jobStatus = statusId;
  busy = true;
  started = performance.now();
  status(jobStatus, 'Running…');
  if (!worker) {
    worker = new Worker('/js/sql-engine.js?v=6');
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
  onSuccess?.();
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
  renderChart();
  status(jobStatus, `Done in ${ms} ms.`);
}

// ---------- chart of the last result ----------

const OFF_KEY = 'sql-chart-off';
let chartCols = null;

function fillSelect(id, options, keep) {
  const sel = $(id);
  sel.replaceChildren(...options.map(([value, text]) => { const o = el('option', text); o.value = value; return o; }));
  sel.value = options.some(([v]) => v === keep) ? keep : options[0][0];
}

/** Draws (or explains why it can't draw) the last result. Choices stay while the columns stay the same. */
function renderChart() {
  const box = $('sql-chart');
  box.hidden = !last;
  if (!last) return;
  const cols = last.columns;
  if (chartCols !== cols.join('\u0000')) {
    chartCols = cols.join('\u0000');
    const all = cols.map((c) => [c, c]);
    fillSelect('sc-x', [['', 'auto'], ...all], '');
    fillSelect('sc-y', [['', 'auto'], ...all], '');
    fillSelect('sc-series', [['auto', 'auto'], ['', 'none'], ...all], 'auto');
  }
  const type = $('sc-type').value;
  const off = type === 'off';
  for (const id of ['sc-x', 'sc-y', 'sc-series']) $(id).disabled = off;
  const plot = $('sc-plot');
  const spec = off ? null : pick(cols, last.values, { type, x: $('sc-x').value, y: $('sc-y').value, series: $('sc-series').value });
  // Show what "auto" resolved to, so the choice is visible before anyone changes it.
  $('sc-x').options[0].text = spec?.x ? `auto · ${spec.x}` : 'auto';
  $('sc-y').options[0].text = spec?.ys?.length ? `auto · ${spec.ys.length > 1 ? spec.ys.length + ' columns' : spec.ys[0]}` : 'auto';
  $('sc-series').options[0].text = spec?.series ? `auto · ${spec.series}` : 'auto';
  $('sc-type').options[0].text = spec && spec.type !== 'none' ? `auto · ${spec.type}` : 'auto';
  const svg = spec && spec.type !== 'none' ? draw(spec, plot.clientWidth || 560) : null;
  plot.replaceChildren(svg || el('p', off ? 'Chart off.' : spec.reason, 'muted'));
  $('sc-note').textContent = svg ? spec.note : '';
  $('sc-svg').disabled = $('sc-png').disabled = !svg;
}

async function saveChart(png) {
  const svg = $('sc-plot').querySelector('svg');
  if (!svg) return;
  try {
    if (png) saveBlob('chart.png', await pngBlob(svg));
    else download('chart.svg', svgString(svg), 'image/svg+xml');
  } catch (e) {
    $('sc-note').textContent = e.message;
  }
}

/** Puts a table or column name into the query at the cursor, like typing it. */
function insertName(token) {
  const q = $('query');
  const { text, cursor } = insertAt(q.value, q.selectionStart, q.selectionEnd, token);
  q.value = text;
  q.focus();
  q.setSelectionRange(cursor, cursor);
}

function smallButton(label, title, fn) {
  const b = el('button', label, 'secondary small');
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', fn);
  return b;
}

/** One card per table, LeetCode-style: columns, types and keys. Click a name to add it to the query. */
function renderSchema(schema) {
  const root = $('sql-schema');
  root.replaceChildren();
  $('sql-schema-count').textContent = schema.length ? `${schema.length} table${schema.length === 1 ? '' : 's'}` : '';
  if (!schema.length) return root.append(el('p', 'No tables. Import a CSV or press Reset sample DB.', 'muted'));
  for (const [name, sql, count, columns = [], fks = []] of schema) {
    const card = el('div', undefined, 'sq-table');
    const head = el('div', undefined, 'sq-head');
    const title = el('button', name, 'sq-name');
    title.type = 'button';
    title.title = `Add ${name} to the query`;
    title.addEventListener('click', () => insertName(ident(name)));
    head.append(title, el('span', `${count} row${count === 1 ? '' : 's'}`, 'muted'),
      smallButton('SELECT *', `Show the first 100 rows of ${name}`, () => { $('query').value = `SELECT * FROM ${ident(name)} LIMIT 100;`; runQuery(); }),
      smallButton('Profile', `NULLs, distinct values, min, max and average for each column of ${name}`, () => { $('query').value = profileSQL(name, columns); runQuery(); }));
    const t = el('table', undefined, 'sq-cols');
    const hr = el('tr');
    for (const h of ['column', 'type', 'key']) hr.append(el('th', h));
    const thead = el('thead');
    thead.append(hr);
    const body = el('tbody');
    for (const [col, type, notNull, pk] of columns) {
      const tr = el('tr');
      const nameCell = el('td');
      const b = el('button', col, 'sq-col');
      b.type = 'button';
      b.title = `Add ${col} to the query`;
      b.addEventListener('click', () => insertName(ident(col)));
      nameCell.append(b);
      const keys = el('td');
      if (pk) keys.append(el('span', 'PK', 'sq-key pk'));
      for (const [from, table, to] of fks) {
        if (from !== col) continue;
        const fk = el('span', `→ ${table}${to ? '.' + to : ''}`, 'sq-key fk');
        fk.title = `Foreign key: ${name}.${col} references ${table}${to ? '.' + to : ''}`;
        keys.append(fk);
      }
      if (notNull && !pk) keys.append(el('span', 'NOT NULL', 'sq-key'));
      tr.append(nameCell, el('td', type || 'ANY', 'sq-type'), keys);
      body.append(tr);
    }
    t.append(thead, body);
    const create = el('details', undefined, 'sq-create');
    create.append(el('summary', 'CREATE statement'), el('pre', sql, 'preview'));
    card.append(head, t, create);
    root.append(card);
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

function importTable(text, format) {
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    return status('sql-import-status', 'Table data can be up to 1 MB.', true);
  }
  if (!text.trim()) return status('sql-import-status', 'Add table data with column names in the first row.', true);
  job({ type: 'import', table: $('table-name').value, text, format, typed: $('csv-typed').checked }, 'sql-import-status');
}

async function importFile(file) {
  try {
    if (!file) throw Error('Choose a CSV file first.');
    if (file.size > MAX_IMPORT_BYTES) throw Error('CSV files can be up to 1 MB.');
    // Suggest a table name from the file name: "Q3 sales.csv" -> q3_sales
    if (!$('table-name').dataset.touched) {
      const guess = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z_]+/, '').slice(0, 48);
      if (guess) $('table-name').value = guess;
    }
    importTable(await file.text(), 'csv');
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
  initSamples(job);
  $('sql-run').onclick = runQuery;
  onSubmitKey($('query'), runQuery);
  $('sql-reset').onclick = () => job({ type: 'reset' });
  $('sql-example').onchange = () => {
    const v = EXAMPLES[$('sql-example').value];
    if (v) { $('query').value = v; runQuery(); }
    $('sql-example').value = '';
  };
  $('table-name').addEventListener('input', () => { $('table-name').dataset.touched = '1'; });
  const importPasted = () => importTable($('csv-text').value, $('csv-format').value);
  $('sql-import-text').onclick = importPasted;
  onSubmitKey($('csv-text'), importPasted);
  $('sql-import').onclick = () => importFile($('csv-file').files[0]);
  $('csv-file').onchange = () => importFile($('csv-file').files[0]);
  $('sql-export').onclick = () => last && download('results.csv', toCSV([last.columns, ...last.values]), 'text/csv');
  $('sql-markdown').onclick = (e) => last && copyWithFeedback(e.currentTarget, markdown(last));

  if (localStorage.getItem(OFF_KEY) === '1') $('sc-type').value = 'off';
  $('sc-type').onchange = () => {
    localStorage.setItem(OFF_KEY, $('sc-type').value === 'off' ? '1' : '0');
    renderChart();
  };
  for (const id of ['sc-x', 'sc-y', 'sc-series']) $(id).onchange = renderChart;
  $('sc-svg').onclick = () => saveChart(false);
  $('sc-png').onclick = () => saveChart(true);
  let resizing;
  addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => !$('sql-chart').hidden && renderChart(), 150); });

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
