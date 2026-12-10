// Small DOM helpers shared by every lab.

/** Get an element by id. */
export const $ = (id) => document.getElementById(id);

/** Make an element, optionally with text and a class name. */
export function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

/** Write a message into a status line; errors are shown in amber. */
export function status(id, message, isError = false) {
  const node = $(id);
  node.textContent = message;
  node.dataset.error = String(isError);
}

/** A secondary button that runs fn when clicked. */
export function button(label, fn) {
  const b = el('button', label, 'secondary');
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

export const copy = (text) => navigator.clipboard.writeText(text);

let copyListener = null;
/** The Scratchpad's copy history registers here to hear every Copy press (recorded even if the clipboard refuses). */
export function onCopy(fn) { copyListener = fn; }
/** Record a copy made without copyWithFeedback. `source` is the element pressed (its tool section names the entry). */
export function recordCopy(text, source) { try { copyListener?.(String(text ?? ''), source); } catch { /* history is best-effort */ } }

/** Copy text, then flash "Copied" on the button that asked for it. */
export async function copyWithFeedback(btn, text) {
  // Remember the real label once, so a second press during the "Copied ✓" flash neither loses nor keeps it.
  if (!btn.dataset.copyLabel) btn.dataset.copyLabel = btn.textContent;
  recordCopy(text, btn);
  clearTimeout(btn._copyTimer);
  try {
    await copy(text);
    btn.textContent = 'Copied ✓';
  } catch {
    btn.textContent = 'Copy failed';
  }
  btn._copyTimer = setTimeout(() => { btn.textContent = btn.dataset.copyLabel; }, 1200);
}

/** Save a Blob as a file. */
export function saveBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Download text as a file. */
export const download = (filename, text, type = 'text/plain') => saveBlob(filename, new Blob([text], { type }));

/** Run fn when Ctrl+Enter (or Cmd+Enter on a Mac) is pressed inside node. */
export function onSubmitKey(node, fn) {
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      fn();
    }
  });
}

/** Build a table element from column names and rows. */
export function table(columns, rows) {
  const t = el('table');
  const head = el('thead');
  const headRow = el('tr');
  for (const c of columns) headRow.append(el('th', c));
  head.append(headRow);
  const body = el('tbody');
  for (const row of rows) {
    const tr = el('tr');
    for (const v of row) {
      const td = el('td', v === null ? 'NULL' : String(v));
      if (v === null) td.className = 'null';
      tr.append(td);
    }
    body.append(tr);
  }
  t.append(head, body);
  return t;
}

/** "3 min ago" / "in 2 h" for a Date. */
export function relative(date) {
  const s = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(s);
  if (abs < 5) return 'just now';
  const [n, unit] = abs < 60 ? [abs, 's'] : abs < 3600 ? [Math.round(abs / 60), 'min'] : abs < 86400 ? [Math.round(abs / 3600), 'h'] : [Math.round(abs / 86400), 'd'];
  return s < 0 ? `${n} ${unit} ago` : `in ${n} ${unit}`;
}
