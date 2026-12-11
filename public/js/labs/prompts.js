// Prompts: keep every version of a prompt you paste, and diff any two. Everything stays in
// this browser's localStorage; Export is the only copy that leaves it.
import { $, el, download } from '../ui.js?v=4';
import { estimateTokens } from './cost.js?v=3';

const KEY = 'littletools:prompts';
const SVG = 'http://www.w3.org/2000/svg';

// ---------- diff (pure, tested) ----------

/** Split text into diff units: words, punctuation and whitespace runs, or whole lines. */
export function tokenize(text, mode = 'words') {
  if (mode === 'lines') return text.match(/[^\n]*\n|[^\n]+$/g) || [];
  return text.match(/\s+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_]/gu) || [];
}

function keyOf(tok, mode, ignoreWs) {
  if (!ignoreWs) return tok;
  if (mode === 'lines') return tok.trim().replace(/\s+/g, ' ');
  return /^\s+$/.test(tok) ? ' ' : tok;
}

/**
 * Myers diff of two token lists. Returns merged runs [{type: 'eq'|'add'|'del', text}].
 * Equal runs take B's text, so whitespace you ignored still shows as you wrote it last.
 * If the texts barely overlap it stops searching and reports a full replacement.
 */
export function diff(a, b, { mode = 'words', ignoreWs = false, maxD = 4000 } = {}) {
  const A = tokenize(a, mode), B = tokenize(b, mode);
  const ka = A.map(t => keyOf(t, mode, ignoreWs)), kb = B.map(t => keyOf(t, mode, ignoreWs));
  const n = A.length, m = B.length, max = n + m;
  const trace = [];
  let v = new Map([[1, 0]]), found = -1;
  for (let d = 0; d <= Math.min(max, maxD); d++) {
    const next = new Map();
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1))) ? (v.get(k + 1) ?? 0) : (v.get(k - 1) ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && ka[x] === kb[y]) { x++; y++; }
      next.set(k, x);
      if (x >= n && y >= m) { found = d; break; }
    }
    trace.push(next);
    v = next;
    if (found >= 0) break;
  }
  const ops = [];
  if (found < 0) {
    if (n) ops.push({ type: 'del', text: A.join('') });
    if (m) ops.push({ type: 'add', text: B.join('') });
    return ops;
  }
  // Walk back through the trace.
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    const prev = trace[d - 1], k = x - y;
    const down = k === -d || (k !== d && (prev.get(k - 1) ?? -1) < (prev.get(k + 1) ?? -1));
    const pk = down ? k + 1 : k - 1, px = prev.get(pk) ?? 0;
    // Undo the diagonal "snake" that followed the edit, then the edit itself.
    while (x > (down ? px : px + 1)) { x--; y--; ops.push({ type: 'eq', text: B[y] }); }
    if (down) { y--; ops.push({ type: 'add', text: B[y] }); }
    else { x--; ops.push({ type: 'del', text: A[x] }); }
  }
  while (x > 0 && y > 0) { x--; y--; ops.push({ type: 'eq', text: B[y] }); }
  ops.reverse();
  const out = [];
  for (const o of ops) {
    const last = out[out.length - 1];
    if (last && last.type === o.type) last.text += o.text; else out.push({ ...o });
  }
  return out;
}

/** Words added and removed in a diff (whitespace doesn't count). */
export function diffStats(ops) {
  const words = s => (s.match(/[\p{L}\p{N}_'’]+/gu) || []).length;
  let add = 0, del = 0;
  for (const o of ops) if (o.type === 'add') add += words(o.text); else if (o.type === 'del') del += words(o.text);
  return { add, del };
}

// ---------- secrets (pure, tested) ----------

const SECRET_PATTERNS = [
  ['API key', /\b(?:sk|ak|pk|rk)-[A-Za-z0-9_-]{16,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['JWT', /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
/** Names of the kinds of secret the text seems to contain. */
export function findSecrets(text) {
  return SECRET_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
}

// ---------- store (pure, tested) ----------

const uid = () => Math.random().toString(36).slice(2, 10);
export function emptyStore() {
  const id = uid();
  return { current: id, prompts: [{ id, name: 'Untitled prompt', versions: [] }] };
}
export function loadStore(store = globalThis.localStorage) {
  try {
    const s = JSON.parse(store?.getItem(KEY) || 'null');
    if (s && Array.isArray(s.prompts) && s.prompts.length) return s;
  } catch { /* fall through */ }
  return emptyStore();
}
export function saveStore(s, store = globalThis.localStorage) { store?.setItem(KEY, JSON.stringify(s)); }

/** Add a version unless the text is identical to the latest one. Returns the version or null. */
export function addVersion(prompt, text, label = '', now = Date.now()) {
  const last = prompt.versions[prompt.versions.length - 1];
  if (last && last.text === text) return null;
  const ver = { n: (last?.n || 0) + 1, t: now, label: label.trim(), text };
  prompt.versions.push(ver);
  return ver;
}

/** Merge an exported file into the store. Imported prompts are added, never overwrite. */
export function importInto(s, data) {
  const list = Array.isArray(data?.prompts) ? data.prompts : null;
  if (!list) throw new Error('Not a prompt history file.');
  let added = 0;
  for (const p of list) {
    if (typeof p?.name !== 'string' || !Array.isArray(p.versions)) continue;
    const versions = p.versions.filter(v => typeof v?.text === 'string').map((v, i) => ({
      n: Number.isInteger(v.n) ? v.n : i + 1, t: Number(v.t) || 0, label: String(v.label || ''), text: v.text,
    }));
    const taken = new Set(s.prompts.map(x => x.name));
    let name = p.name || 'Imported prompt';
    if (taken.has(name)) name += ' (imported)';
    s.prompts.push({ id: uid(), name, versions });
    added++;
  }
  if (!added) throw new Error('No prompts found in that file.');
  return added;
}

// ---------- UI ----------

// A and B are the two versions being compared. follow: A is always the version before B.
// pinB: the user picked B; otherwise B tracks the newest (the draft while you type).
let S, A = null, B = null, follow = true, pinB = false, pendingSecret = false;
const prompt = () => S.prompts.find(p => p.id === S.current) || S.prompts[0];
const draft = () => $('ph-text').value;
const dirty = () => { const p = prompt(); const last = p.versions[p.versions.length - 1]; return draft() !== (last?.text ?? ''); };
const tokens = t => estimateTokens(t).tokens;
const fmt = n => n.toLocaleString('en-US');
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// The points on the timeline: every saved version, plus the unsaved draft.
function points() {
  const p = prompt();
  const pts = p.versions.map(v => ({ key: v.n, label: 'v' + v.n, text: v.text, v }));
  if (dirty() && draft().trim()) pts.push({ key: 'draft', label: 'draft', text: draft(), draft: true });
  return pts;
}

function persist() {
  try { saveStore(S); return true; }
  catch { status('Browser storage is full. Export, then delete old prompts.', true); return false; }
}
function status(msg, bad = false) { const n = $('ph-status'); n.textContent = msg; n.dataset.error = String(bad); }

function renderPrompts() {
  const sel = $('ph-prompt');
  sel.replaceChildren(...S.prompts.map(p => {
    const o = el('option', `${p.name} (${p.versions.length})`);
    o.value = p.id;
    return o;
  }));
  sel.value = S.current;
}

function pick() {
  const pts = points();
  const keys = pts.map(p => p.key);
  if (!pinB || !keys.includes(B)) { B = keys[keys.length - 1] ?? null; pinB = false; }
  const bi = keys.indexOf(B);
  if (follow || !keys.includes(A) || keys.indexOf(A) >= bi) A = bi > 0 ? keys[bi - 1] : null;
  return pts;
}

function renderTimeline(pts) {
  const svg = $('ph-chart');
  svg.replaceChildren();
  const W = 600, H = 90, pad = 4;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!pts.length) { $('ph-scrub').hidden = true; return; }
  const max = Math.max(...pts.map(p => tokens(p.text)), 1);
  const slot = Math.min(60, (W - pad * 2) / pts.length), bw = Math.max(3, slot * 0.7);
  pts.forEach((p, i) => {
    const h = Math.max(2, (tokens(p.text) / max) * (H - 22));
    const r = document.createElementNS(SVG, 'rect');
    r.setAttribute('x', pad + i * slot + (slot - bw) / 2);
    r.setAttribute('y', H - 14 - h);
    r.setAttribute('width', bw);
    r.setAttribute('height', h);
    r.setAttribute('rx', 2);
    r.setAttribute('class', 'ph-bar' + (p.key === B ? ' b' : p.key === A ? ' a' : '') + (p.draft ? ' draft' : ''));
    const title = document.createElementNS(SVG, 'title');
    title.textContent = `${p.label}${p.v?.label ? ' · ' + p.v.label : ''} · ~${fmt(tokens(p.text))} tokens${p.v ? ' · ' + ago(p.v.t) : ''}\nClick: compare to · Shift-click: compare from`;
    r.append(title);
    r.addEventListener('click', e => {
      if (e.shiftKey) { if (p.key !== B) { A = p.key; follow = false; } }
      else { B = p.key; pinB = i < pts.length - 1; if (!follow && pts.findIndex(x => x.key === A) >= i) follow = true; }
      if (follow) { const keys = pts.map(x => x.key); const bi = keys.indexOf(B); A = bi > 0 ? keys[bi - 1] : null; }
      renderAll(false);
    });
    svg.append(r);
    if (pts.length <= 24 || p.key === A || p.key === B) {
      const t = document.createElementNS(SVG, 'text');
      t.setAttribute('x', pad + i * slot + slot / 2);
      t.setAttribute('y', H - 2);
      t.setAttribute('class', 'ph-tick' + (p.key === B || p.key === A ? ' on' : ''));
      t.textContent = p.label;
      svg.append(t);
    }
  });
  const scrub = $('ph-scrub');
  scrub.hidden = pts.length < 2;
  scrub.max = String(pts.length - 1);
  scrub.value = String(pts.findIndex(p => p.key === B));
}

function renderDiff(pts) {
  const out = $('ph-diff'), pa = pts.find(p => p.key === A), pb = pts.find(p => p.key === B);
  $('ph-follow').checked = follow;
  if (!pb) { out.replaceChildren(el('p', 'Paste a prompt and save it. Save the next version and the diff shows here.', 'muted')); $('ph-stats').replaceChildren(); return; }
  const before = pa?.text ?? '';
  const ops = diff(before, pb.text, { mode: $('ph-lines').checked ? 'lines' : 'words', ignoreWs: $('ph-ws').checked });
  const st = diffStats(ops), ta = tokens(before), tb = tokens(pb.text), dt = tb - ta;
  const stats = $('ph-stats');
  stats.replaceChildren(
    el('b', `${pa ? pa.label : '∅'} → ${pb.label}`),
    el('span', '+' + fmt(st.add), 'ph-plus'),
    el('span', '−' + fmt(st.del), 'ph-minus'),
    el('span', `~${fmt(tb)} tokens (${dt >= 0 ? '+' : '−'}${fmt(Math.abs(dt))})`, 'muted'),
  );
  if (pb.v?.label) stats.append(el('span', pb.v.label, 'ph-label'));
  const changed = ops.some(o => o.type !== 'eq');
  if (!changed) { out.replaceChildren(el('p', 'No differences' + ($('ph-ws').checked ? ' (ignoring whitespace).' : '.'), 'muted')); return; }
  const ctx = $('ph-changes').checked;
  const frag = [];
  ops.forEach((o, i) => {
    if (o.type === 'eq' && ctx) {
      // Collapse long unchanged stretches to their edges.
      const lines = o.text.split('\n');
      if (lines.length > 6) {
        const head = i > 0 ? lines.slice(0, 2).join('\n') + '\n' : '';
        const tail = i < ops.length - 1 ? '\n' + lines.slice(-2).join('\n') : '';
        if (head) frag.push(el('span', head));
        frag.push(el('span', `⋯ ${lines.length - (head ? 2 : 0) - (tail ? 2 : 0)} unchanged lines ⋯`, 'ph-skip'));
        if (tail) frag.push(el('span', tail));
        return;
      }
    }
    frag.push(el(o.type === 'add' ? 'ins' : o.type === 'del' ? 'del' : 'span', o.text));
  });
  out.replaceChildren(...frag);
}

function renderEditor() {
  const p = prompt(), d = dirty(), n = tokens(draft());
  $('ph-count').textContent = `~${fmt(n)} tokens` + (d && p.versions.length ? ' · unsaved changes' : '');
  $('ph-count').classList.toggle('dirty', d && p.versions.length > 0);
  const pb = points().find(x => x.key === B);
  $('ph-load').disabled = !pb || pb.draft;
  $('ph-load').textContent = pb && !pb.draft ? `Load ${pb.label} into editor` : 'Load into editor';
}

function renderAll(prompts = true) {
  if (prompts) renderPrompts();
  const pts = pick();
  renderTimeline(pts);
  renderDiff(pts);
  renderEditor();
}

function openPrompt(id) {
  S.current = id;
  const p = prompt();
  $('ph-text').value = p.versions[p.versions.length - 1]?.text ?? '';
  $('ph-name').value = p.name;
  follow = true; pinB = false; A = B = null; pendingSecret = false;
  persist();
  renderAll();
}

function save() {
  const text = draft();
  if (!text.trim() || !dirty()) return;
  const secrets = findSecrets(text);
  if (secrets.length && !pendingSecret) {
    pendingSecret = true;
    $('ph-save').textContent = 'Save anyway';
    status(`Looks like it contains a secret (${secrets.join(", ")}). It would be stored unencrypted in this browser.`, true);
    return;
  }
  const ver = addVersion(prompt(), text, $('ph-label').value);
  pendingSecret = false;
  $('ph-save').textContent = 'Save version';
  if (!ver) return;
  if (!persist()) { prompt().versions.pop(); return; }
  $('ph-label').value = '';
  follow = true; pinB = false;
  status(`Saved v${ver.n}.`);
  renderAll();
}

export function init() {
  S = loadStore();
  const p = prompt();
  $('ph-text').value = p.versions[p.versions.length - 1]?.text ?? '';
  $('ph-name').value = p.name;

  let t;
  $('ph-text').addEventListener('input', () => {
    if (pendingSecret) { pendingSecret = false; $('ph-save').textContent = 'Save version'; status(''); }
    pinB = false;
    renderEditor();
    clearTimeout(t); t = setTimeout(() => renderAll(false), 150);
  });
  $('ph-text').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
  $('ph-save').addEventListener('click', save);
  $('ph-prompt').addEventListener('change', e => openPrompt(e.target.value));
  $('ph-new').addEventListener('click', () => {
    const id = uid();
    S.prompts.push({ id, name: 'Prompt ' + (S.prompts.length + 1), versions: [] });
    openPrompt(id);
    $('ph-name').focus(); $('ph-name').select();
  });
  $('ph-name').addEventListener('change', () => { prompt().name = $('ph-name').value.trim() || 'Untitled prompt'; persist(); renderPrompts(); });
  $('ph-delete').addEventListener('click', () => {
    const p = prompt();
    if (!confirm(`Delete "${p.name}" and its ${p.versions.length} versions? This can't be undone.`)) return;
    S.prompts = S.prompts.filter(x => x.id !== p.id);
    if (!S.prompts.length) S = emptyStore();
    openPrompt(S.prompts[0].id);
    status('Deleted.');
  });
  $('ph-scrub').addEventListener('input', e => {
    const pts = points();
    B = pts[Number(e.target.value)]?.key ?? B;
    pinB = Number(e.target.value) < pts.length - 1;
    if (!follow && pts.findIndex(x => x.key === A) >= Number(e.target.value)) follow = true;
    if (follow) A = null;
    renderAll(false);
  });
  $('ph-follow').addEventListener('change', e => { follow = e.target.checked; renderAll(false); });
  for (const id of ['ph-lines', 'ph-ws', 'ph-changes']) $(id).addEventListener('change', () => renderAll(false));
  $('ph-load').addEventListener('click', () => {
    const pb = points().find(x => x.key === B);
    if (!pb || pb.draft) return;
    $('ph-text').value = pb.text;
    pinB = false;
    status(`Loaded ${pb.label}. Saving it makes it the newest version.`);
    renderAll(false);
  });
  $('ph-export').addEventListener('click', () => {
    download(`prompts-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ tool: 'littletools-prompts', version: 1, prompts: S.prompts }, null, 2), 'application/json');
  });
  $('ph-import-btn').addEventListener('click', () => $('ph-import').click());
  $('ph-import').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const n = importInto(S, JSON.parse(await file.text()));
      persist();
      status(`Imported ${n} prompt${n === 1 ? '' : 's'}.`);
      renderAll();
    } catch (err) { status(err instanceof SyntaxError ? 'That file isn’t valid JSON.' : err.message, true); }
  });
  renderAll();
}
