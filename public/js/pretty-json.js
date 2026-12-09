// Beautify and color JSON wherever a lab shows it: API responses, SSE streams, decoded payloads.

/** Pretty-print JSON text. A server-sent event stream gets each `data:` payload pretty-printed.
 *  Anything else comes back unchanged, with json false. */
export function beautify(text, indent = 2) {
  const s = String(text ?? '');
  const t = s.trim();
  if (t && '{["'.includes(t[0])) {
    try { return { text: JSON.stringify(JSON.parse(t), null, indent), json: true }; } catch { /* not JSON */ }
  }
  if (/^(data|event|id|retry):/m.test(s)) {
    let any = false;
    const out = s.replace(/^data: ?(.*)$/gm, (line, data) => {
      const d = data.trim();
      if (!d || !'{['.includes(d[0])) return line;
      try {
        const pretty = JSON.stringify(JSON.parse(d), null, indent);
        any = true;
        return 'data: ' + pretty.replace(/\n/g, '\n      ');
      } catch { return line; }
    });
    if (any) return { text: out, json: true };
  }
  return { text: s, json: false };
}

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

/** Fill node with the text, wrapping JSON strings, keys, numbers and literals in colored spans. */
export function highlight(node, text) {
  const parts = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > at) parts.push(document.createTextNode(text.slice(at, m.index)));
    const span = document.createElement('span');
    span.textContent = m[1] ?? m[0];
    span.className = m[1] ? (m[2] ? 'json-key' : 'json-string') : m[3] ? 'json-boolean' : m[0] === 'null' ? 'json-null' : 'json-number';
    parts.push(span);
    if (m[2]) parts.push(document.createTextNode(m[2]));
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push(document.createTextNode(text.slice(at)));
  node.replaceChildren(...parts);
  return node;
}

/** A <pre> showing text beautified and colored when it is JSON (or an SSE stream of JSON), as-is otherwise. */
export function jsonPre(text, className = 'preview') {
  const pre = document.createElement('pre');
  pre.className = className;
  const b = beautify(text);
  if (b.json) highlight(pre, b.text);
  else pre.textContent = b.text;
  return pre;
}
