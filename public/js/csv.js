function parseDelimited(text, delimiter) {
  const rows = [];
  const format = delimiter === '\t' ? 'TSV' : 'CSV';
  let row = [], cell = '', quoted = false, closed = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
    closed = false;
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endCell();
      rows.push(row);
      row = [];
    } else if (char === '"' && cell === '' && !closed) {
      quoted = true;
    } else {
      if (closed || (char === '"' && delimiter === ',')) throw Error(`Malformed ${format} quoting`);
      cell += char;
    }
  }
  if (quoted) throw Error(`Unclosed ${format} quote`);
  if (cell !== '' || row.length || closed) {
    endCell();
    rows.push(row);
  }
  return rows;
}

export const parseCSV = text => parseDelimited(text, ',');

function importRows(text, delimiter) {
  const rows = parseDelimited(text, delimiter);
  // A final TSV row of tab-separated empty cells is part of the copied range.
  while (rows.length) {
    const last = rows.at(-1);
    if (delimiter === '\t' ? last.length !== 1 || last[0] !== '' : !last.every(cell => cell === '')) break;
    rows.pop();
  }
  return rows;
}

function tryImportRows(text, delimiter) {
  try { return { rows: importRows(text, delimiter) }; }
  catch (error) { return { error }; }
}

function rectangular(rows) {
  const width = rows?.[0]?.length;
  return width > 1 && rows.every(row => row.length === width);
}

export function parseTable(text, format = 'auto') {
  const source = text.replace(/^\uFEFF/, '');
  if (format === 'csv') return importRows(source, ',');
  if (format === 'tsv') return importRows(source, '\t');
  if (!source.includes('\t')) return importRows(source, ',');

  const tabs = tryImportRows(source, '\t');
  if (rectangular(tabs.rows)) return tabs.rows;
  const commas = tryImportRows(source, ',');
  if (tabs.rows?.[0]?.length > 1 && !rectangular(commas.rows)) return tabs.rows;
  if (commas.error) throw commas.error;
  return commas.rows;
}

export function toCSV(rows){return rows.map(r=>r.map(v=>{let s=v==null?'':String(v);if(/^[\t\r\n ]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}).join(',')).join('\r\n');}
