// XML inspector: parse inert documents, never insert their nodes into the page.
import { $, el, status, copyWithFeedback, download, onSubmitKey } from '../ui.js?v=4';

const LIMIT = 1024 * 1024;
const SAMPLE = '<?xml version="1.0"?>\n<order id="ord_1042" currency="SGD"><items><item sku="KB-75">149</item><item sku="CAP-PBT">33.5</item></items><status>paid</status></order>';
const serializer = new XMLSerializer();
const serialize = n => serializer.serializeToString(n);
const xmlWhitespace = s => /^[\t\n\r ]*$/.test(s);
const bytes = s => new TextEncoder().encode(s).length;

export function parseXml(text) {
  if (!text.trim()) throw Error('Paste some XML first.');
  if (bytes(text) > LIMIT) throw Error('XML exceeds the 1 MiB input limit.');
  // Skip comments, CDATA and processing instructions when scanning markup.
  if (/<\!DOCTYPE\b/.test(text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g, ''))) throw Error('DOCTYPE and custom entities are not supported.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const error = doc.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml', 'parsererror')[0] || doc.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'parsererror')[0];
  if (error) throw Error(error.textContent.trim().slice(0, 350));
  if (!doc.documentElement || doc.doctype) throw Error('Expected an XML document without a DOCTYPE.');
  return doc;
}

// Reindent only element-only content. Mixed text, CDATA, and xml:space
// preserve subtrees are serialized unchanged; attribute values are escaped by
// the browser serializer. XML whitespace between elements may be significant
// to consumers, so formatting is explicit in the UI.
export function formatXml(doc, source, indent = '  ', minify = false) {
  const declaration = source.match(/^\uFEFF?(<\?xml\s[^?]*\?>)/)?.[1]?.replace(/encoding\s*=\s*(['"])[^'"]+\1/i, 'encoding="UTF-8"');
  // Serialize whole document first to preserve the browser's namespace context.
  // Modify a clone's whitespace nodes instead of serializing detached elements.
  const clone = doc.cloneNode(true);
  const stack = [[clone.documentElement, 0, false]];
  while (stack.length) {
    const [node, depth, inherited] = stack.pop();
    const space = node.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'space');
    const preserve = space === 'preserve' || (space !== 'default' && inherited);
    const children = Array.from(node.childNodes);
    const mixed = children.some(n => n.nodeType === 4 || (n.nodeType === 3 && !xmlWhitespace(n.nodeValue)));
    if (preserve || mixed) continue;
    const elements = children.filter(n => n.nodeType !== 3);
    // Do not remove whitespace from text-only or empty elements.
    if (!elements.some(n => n.nodeType === 1)) continue;
    for (const n of children) if (n.nodeType === 3) n.remove();
    if (!minify && depth < 80) {
      for (const n of elements) node.insertBefore(clone.createTextNode('\n' + indent.repeat(depth + 1)), n);
      node.append(clone.createTextNode('\n' + indent.repeat(depth)));
    }
    for (const n of elements) if (n.nodeType === 1) stack.push([n, depth + 1, preserve]);
  }
  const body = Array.from(clone.childNodes).map(serialize).join(minify ? '' : '\n');
  return declaration ? declaration + (minify ? '' : '\n') + body : body;
}

function paint(node, text) {
  const parts = [];
  let last = 0;
  const tokens = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[\w:.-]+|\/?>|"(?:[^"]*)"|'(?:[^']*)'|&[\w#]+;/g;
  for (const match of text.matchAll(tokens)) {
    if (match.index > last) parts.push(document.createTextNode(text.slice(last, match.index)));
    const t = match[0];
    parts.push(el('span', t, t.startsWith('<!--') ? 'json-count' : /^['"]/.test(t) ? 'json-string' : t.startsWith('&') ? 'json-number' : 'json-key'));
    last = match.index + t.length;
  }
  parts.push(document.createTextNode(text.slice(last)));
  node.replaceChildren(...parts);
}
function editor(field) {
  const wrap = el('div', undefined, 'json-editor');
  const layer = el('pre', undefined, 'json-editor-layer');
  layer.setAttribute('aria-hidden', 'true');
  field.setAttribute('wrap', 'off');
  field.before(wrap);
  wrap.append(layer, field);
  const scroll = () => { layer.scrollTop = field.scrollTop; layer.scrollLeft = field.scrollLeft; };
  const refresh = () => {
    const colored = field.value.length > 0 && field.value.length <= 32768;
    wrap.classList.toggle('highlighted', colored);
    if (colored) paint(layer, field.value + '\n'); else layer.replaceChildren();
    wrap.hidden = field.hidden;
    scroll();
  };
  field.addEventListener('input', refresh);
  field.addEventListener('scroll', scroll);
  refresh();
  return refresh;
}
function renderNode(node, depth, budget) {
  if (--budget.remaining < 0 || depth > 60) throw Error('Tree limit');
  if (node.nodeType !== 1) return el('div', serialize(node), node.nodeType === 8 ? 'json-count' : 'json-string');
  const start = el('span', '<' + node.nodeName, 'json-key');
  const attrs = Array.from(node.attributes);
  const children = Array.from(node.childNodes).filter(n => n.nodeType !== 3 || !xmlWhitespace(n.nodeValue));
  const line = el('div');
  line.append(start);
  for (const a of attrs) line.append(' ', el('span', a.name, 'json-number'), '=', el('span', JSON.stringify(a.value), 'json-string'));
  if (!node.hasChildNodes()) { line.append(el('span', '/>', 'json-key')); return line; }
  line.append(el('span', '>', 'json-key'));
  const close = el('span', '</' + node.nodeName + '>', 'json-key');
  if (!children.some(n => n.nodeType === 1)) {
    // Show the actual child content, including whitespace.
    for (const n of node.childNodes) line.append(el('span', serialize(n), n.nodeType === 8 ? 'json-count' : 'json-string'));
    line.append(close); return line;
  }
  const branch = el('details'); branch.open = depth < 4;
  const summary = el('summary'); summary.append(...line.childNodes, el('span', ' ' + children.length + ' nodes ', 'json-count'), el('span', close.textContent, 'json-count'));
  const nested = el('div', undefined, 'json-children');
  for (const n of children) nested.append(renderNode(n, depth + 1, budget));
  const end = el('div'); end.append(close);
  branch.append(summary, nested, end);
  return branch;
}

export function init() {
  const input = $('xml-in'), out = $('xml-out'), tree = $('xml-tree'), path = $('xml-path');
  input.value = SAMPLE;
  const refreshIn = editor(input), refreshOut = editor(out);
  let doc, pending, treeAvailable = false, raw = false;
  function view(wantRaw) {
    raw = wantRaw;
    const showRaw = raw || !treeAvailable;
    tree.hidden = showRaw;
    out.hidden = !showRaw;
    refreshOut();
    $('xml-view').textContent = showRaw ? 'Show tree' : 'Show raw';
    $('xml-view').disabled = !treeAvailable;
    for (const id of ['xml-expand', 'xml-collapse']) $(id).hidden = showRaw;
  }
  function query() {
    const target = $('xml-path-out'); target.replaceChildren();
    status('xml-path-status', '');
    if (!doc || !path.value.trim()) return;
    try {
      const root = doc.documentElement;
      const resolver = prefix => root.lookupNamespaceURI(prefix) || (prefix === 'default' ? root.lookupNamespaceURI(null) : null);
      const result = doc.evaluate(path.value, doc, resolver, XPathResult.ANY_TYPE, null);
      let value;
      if (result.resultType === XPathResult.NUMBER_TYPE) value = String(result.numberValue);
      else if (result.resultType === XPathResult.STRING_TYPE) value = result.stringValue;
      else if (result.resultType === XPathResult.BOOLEAN_TYPE) value = String(result.booleanValue);
      else {
        const matches = [];
        for (let n; (n = result.iterateNext()) && matches.length < 100;) matches.push(n.nodeType === 2 ? n.value : serialize(n));
        value = matches.length ? matches.join('\n') : '(no matches)';
        if (matches.length === 100) status('xml-path-status', 'Showing up to 100 matches.');
      }
      target.textContent = value;
    } catch (e) { status('xml-path-status', e.message, true); }
  }
  function apply(kind = 'format', live = false) {
    clearTimeout(pending);
    try {
      doc = parseXml(input.value);
      const indent = $('xml-indent').value === 'tab' ? '\t' : ' '.repeat(Number($('xml-indent').value));
      out.value = formatXml(doc, input.value, indent, kind === 'minify');
      treeAvailable = false; tree.replaceChildren();
      try { tree.append(renderNode(doc.documentElement, 0, {remaining: 3000})); treeAvailable = true; } catch { tree.replaceChildren(); }
      view(kind === 'minify' || (live && raw));
      for (const id of ['xml-copy','xml-download','xml-swap']) $(id).disabled = false;
      input.removeAttribute('aria-invalid');
      status('xml-status', 'Valid XML.');
      $('xml-stats').textContent = doc.getElementsByTagName('*').length.toLocaleString() + ' elements · ' + bytes(out.value).toLocaleString() + ' bytes' + (treeAvailable ? '' : ' · Tree limit reached; raw output available');
      query();
    } catch (e) {
      doc = null; treeAvailable = false; out.value = ''; tree.replaceChildren(); view(raw);
      input.setAttribute('aria-invalid', 'true');
      for (const id of ['xml-copy','xml-download','xml-swap']) $(id).disabled = true;
      $('xml-stats').textContent = ''; status('xml-status', e.message, true); query();
    }
  }
  input.addEventListener('input', () => { clearTimeout(pending); doc = null; treeAvailable = false; out.value = ''; tree.replaceChildren(); view(raw); for (const id of ['xml-copy','xml-download','xml-swap']) $(id).disabled = true; $('xml-stats').textContent = ''; query(); status('xml-status', 'Checking…'); pending = setTimeout(() => apply('format', true), 200); });
  onSubmitKey(input, () => apply());
  $('xml-format').onclick = () => apply();
  $('xml-minify').onclick = () => apply('minify');
  $('xml-indent').onchange = () => apply();
  $('xml-view').onclick = () => view(out.hidden);
  $('xml-expand').onclick = () => tree.querySelectorAll('details').forEach(n => n.open = true);
  $('xml-collapse').onclick = () => tree.querySelectorAll('details').forEach(n => n.open = false);
  $('xml-copy').onclick = e => copyWithFeedback(e.currentTarget, out.value);
  $('xml-download').onclick = () => download('data.xml', out.value, 'application/xml;charset=utf-8');
  $('xml-swap').onclick = () => { input.value = out.value; refreshIn(); apply(); };
  path.addEventListener('input', query);
  const file = $('xml-file');
  async function openFile(f) {
    if (!f) return;
    try {
      if (f.size > LIMIT) throw Error('XML exceeds the 1 MiB input limit.');
      input.value = new TextDecoder("utf-8", {fatal: true}).decode(await f.arrayBuffer()); input.setSelectionRange(0, 0); input.scrollLeft = input.scrollTop = 0; refreshIn(); apply();
    } catch (e) { status('xml-status', e.message, true); }
  }
  $('xml-open').onclick = () => file.click();
  file.onchange = () => { const f = file.files[0]; file.value = ''; openFile(f); };
  $('xml').addEventListener('dragover', e => { if (Array.from(e.dataTransfer?.types || []).includes('Files')) e.preventDefault(); });
  $('xml').addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); openFile(e.dataTransfer.files[0]); } });
  apply();
}
