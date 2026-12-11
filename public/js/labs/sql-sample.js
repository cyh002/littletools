import { $, el, button, status, table, download, saveBlob, copyWithFeedback } from '../ui.js?v=4';
import { typeOptions, defaultRule, parseDDL, createSQL, generate, quoteName } from './sql-sample-data.js?v=3';

export function initSamples(openTable) {
  let columns = [
    { name: 'order_id', type: 'INTEGER', rule: 'Sequence from 1' },
    { name: 'status', type: 'VARCHAR(20)', rule: 'Paid, Pending' },
    { name: 'amount', type: 'DECIMAL(10,2)', rule: '10.00 to 100.00' },
  ];
  let sample = null;
  const schema = () => ({ name: $('sq-name').value.trim(), columns });
  const message = (text, error = false) => status('sq-message', text, error);
  function invalidate() {
    sample = null;
    $('sq-output').hidden = true;
    message('');
  }
  function view(add) {
    $('sq-query-pane').hidden = add;
    $('sq-add-pane').hidden = !add;
    for (const [id, active] of [['sq-query-view', !add], ['sq-add-view', add]]) {
      $(id).setAttribute('aria-pressed', String(active));
      $(id).classList.toggle('secondary', !active);
    }
  }
  function pasteMode(active) {
    $('sq-paste').hidden = !active;
    $('sq-fields').hidden = $('sq-generate-controls').hidden = active;
    $('sq-mode').textContent = active ? 'Cancel SQL edit' : 'Paste SQL';
    $('sq-output').hidden = active || !sample;
  }
  function field(title, control) {
    const label = el('label');
    label.append(el('span', title), control);
    control.setAttribute('aria-label', title);
    return label;
  }
  function drawColumns() {
    const root = $('sq-columns');
    root.replaceChildren();
    for (const [index, col] of columns.entries()) {
      const row = el('div', undefined, 'sample-column');
      const name = el('input');
      name.value = col.name;
      name.maxLength = 48;
      name.oninput = () => { col.name = name.value; invalidate(); };
      const rule = el('input');
      rule.maxLength = 512;
      rule.value = col.rule;
      rule.placeholder = defaultRule(col.type);
      rule.oninput = () => { col.rule = rule.value; invalidate(); };
      const type = el('select');
      for (const option of new Set([...typeOptions, col.type])) type.add(new Option(option, option));
      type.value = col.type;
      type.onchange = () => {
        col.type = type.value;
        col.rule = rule.value = rule.placeholder = defaultRule(col.type);
        invalidate();
      };
      const remove = button('Remove', () => {
        columns.splice(index, 1);
        drawColumns();
        invalidate();
        $('sq-column').focus();
      });
      remove.classList.add('small');
      remove.disabled = columns.length === 1;
      row.append(field('Column name', name), field('SQL type', type), field('Sample values', rule), remove);
      root.append(row);
    }
    $('sq-column').disabled = columns.length >= 32;
  }
  $('sq-query-view').onclick = () => view(false);
  $('sq-add-view').onclick = () => view(true);
  $('sq-name').oninput = $('sq-count').oninput = invalidate;
  $('sq-column').onclick = () => {
    columns.push({ name: '', type: 'TEXT', rule: defaultRule('TEXT') });
    drawColumns();
    invalidate();
    $('sq-columns').lastElementChild.querySelector('input').focus();
  };
  $('sq-mode').onclick = () => {
    message('');
    if (!$('sq-paste').hidden) return pasteMode(false);
    try { $('sq-ddl').value = createSQL(schema()); }
    catch { $('sq-ddl').value = ''; }
    pasteMode(true);
    $('sq-ddl').focus();
  };
  $('sq-apply').onclick = () => {
    try {
      const next = parseDDL($('sq-ddl').value);
      for (const col of next.columns) {
        const prior = columns.find(c => c.name === col.name && c.type === col.type);
        if (prior) col.rule = prior.rule;
      }
      $('sq-name').value = next.name;
      columns = next.columns;
      drawColumns();
      invalidate();
      pasteMode(false);
      message('Schema applied. Review the sample values and generate rows.');
    } catch (e) { message(e.message, true); }
  };
  $('sq-generate').onclick = () => {
    invalidate();
    try {
      sample = generate(schema(), $('sq-count').valueAsNumber);
      const preview = sample.rows.slice(0, 5);
      $('sq-preview').replaceChildren(table(sample.headers, preview));
      $('sq-total').textContent = 'Showing ' + preview.length + ' of ' + sample.rows.length.toLocaleString() + ' rows';
      $('sq-output').hidden = false;
      message('Generated ' + sample.rows.length.toLocaleString() + ' rows.');
    } catch (e) { message(e.message, true); }
  };
  $('sq-copy').onclick = e => sample && copyWithFeedback(e.currentTarget, sample.csv);
  $('sq-csv').onclick = () => sample && download(sample.schema.name + '.csv', sample.csv, 'text/csv;charset=utf-8');
  $('sq-excel').onclick = async () => {
    const data = sample;
    if (!data) return;
    try {
      const XLSX = await import('/vendor/xlsx.mjs');
      const book = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([data.headers, ...data.rows]);
      XLSX.utils.book_append_sheet(book, sheet, data.schema.name.slice(0, 31));
      const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true });
      saveBlob(data.schema.name + '.xlsx', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    } catch (e) { message('Excel export failed. ' + e.message, true); }
  };
  $('sq-open').onclick = () => {
    if (!sample) return;
    const select = 'SELECT * FROM ' + quoteName(sample.schema.name) + ' LIMIT 100;';
    openTable({ type: 'sample', schema: sample.schema, rows: sample.rows }, 'sq-message', () => {
      $('query').value = select;
      view(false);
      $('query').focus();
    });
  };
  drawColumns();
}
