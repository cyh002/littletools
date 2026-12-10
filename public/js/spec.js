// Shared by the AI-filled tools (VRAM, Cost): check an AI's JSON reply against a field table, show
// the result, and export a calculation for an AI to check. Pure functions first, DOM helpers last.
import { el, copyWithFeedback, download } from './ui.js?v=3';

export const shown = (v) => { const t = JSON.stringify(v); return t === undefined ? 'nothing' : t.length > 48 ? t.slice(0, 45) + '…' : t; };
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** One "- path: rule." line per field, for the prompt. */
export const rulesText = (fields) => fields.map(([path, , text]) => `- ${path}: ${text}.`).join('\n');

/**
 * Checks an AI's reply against `fields` in table order. Deterministic: the same text always gives the
 * same result. Returns { ok: true, got, root } or { ok: false, errors, report }, where the report is
 * written to be pasted straight back to the AI.
 *
 * fields: [path, rule, text]. A path is "section.key" or a top-level "key". Rules:
 *   { type: 'text' | 'number' | 'enum' | 'bool' | 'custom', optional, … }
 *   number: min, max, int, percent (accept 10–100 as a percentage); enum: values, aliases;
 *   custom: validate(v) → { value } or { error }.
 * sections: top-level keys that must be objects. template: the empty JSON, to name a section's keys.
 * extra(got, root): cross-field errors, checked last.
 */
export function checkJSON(text, { fields, sections = [], template = {}, extra = () => [] }) {
  const t = String(text || '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  const reject = (errors, head) => ({
    ok: false,
    errors,
    report: `${head}\n${errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}\nFix only these and reply with the whole JSON again in one \`\`\`json code block.`,
  });
  const unreadable = 'The calculator could not read your reply:';
  if (start < 0 || end < start) return reject(['No JSON object found. Reply with the JSON object, starting with { and ending with }.'], unreadable);
  let root;
  try { root = JSON.parse(t.slice(start, end + 1)); } catch (err) {
    return reject([`Not valid JSON (${err.message}). Use double quotes, no comments and no trailing commas.`], unreadable);
  }
  if (!isObject(root)) return reject([`The top level must be one JSON object with ${sections.join(', ')}.`], unreadable);

  const errors = [];
  const got = {};
  for (const section of sections) {
    if (!isObject(root[section])) errors.push(`${section}: must be an object with ${Object.keys(template[section] || {}).join(', ')}. Got ${shown(root[section])}.`);
  }
  for (const [path, rule, text] of fields) {
    const dot = path.indexOf('.');
    const parent = dot < 0 ? root : root[path.slice(0, dot)];
    const key = dot < 0 ? path : path.slice(dot + 1);
    if (!isObject(parent)) continue; // the section error is already reported
    let v = parent[key];
    if (v === undefined || v === null) {
      if (!rule.optional) errors.push(`${path}: required, can't be null. It is ${text}.`);
      got[path] = null;
      continue;
    }
    if (rule.type === 'text') {
      if (typeof v !== 'string') { errors.push(`${path}: must be text or null. Got ${shown(v)}.`); continue; }
      got[path] = v.trim() || null;
    } else if (rule.type === 'bool') {
      if (typeof v !== 'boolean') { errors.push(`${path}: must be true or false. Got ${shown(v)}.`); continue; }
      got[path] = v;
    } else if (rule.type === 'number') {
      if (typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v)) v = Number(v);
      if (typeof v !== 'number' || !Number.isFinite(v)) { errors.push(`${path}: must be a number, without units. Got ${shown(parent[key])}.`); continue; }
      if (rule.percent && v > 1 && v <= 100) v /= 100;
      if (rule.int && !Number.isInteger(v)) { errors.push(`${path}: must be a whole number. Got ${shown(parent[key])}.`); continue; }
      if (v < rule.min || v > rule.max) { errors.push(`${path}: must be from ${rule.min} to ${rule.max}. Got ${shown(parent[key])}.`); continue; }
      got[path] = v;
    } else if (rule.type === 'enum') {
      const k = typeof v === 'string' ? v.trim().toLowerCase() : '';
      const id = rule.values.includes(k) ? k : rule.aliases?.[k];
      if (!id) {
        // Same letters once prefixes and punctuation are dropped: "Q4_K_XL" → ud-q4_k_xl.
        const bare = (x) => x.replace(/^(ud|gguf|unsloth)[-_ ]?/, '').replace(/[^a-z0-9]/g, '');
        const near = k && rule.values.find((x) => bare(x) === bare(k));
        errors.push(`${path}: must be one of ${rule.values.join(', ')}${rule.optional ? ', or null' : ''}. Got ${shown(v)}${near ? `; did you mean "${near}"?` : '.'}`);
        continue;
      }
      got[path] = id;
    } else if (rule.type === 'custom') {
      const r = rule.validate(v);
      if (r.error) { errors.push(`${path}: ${r.error}`); continue; }
      got[path] = r.value;
    }
  }
  errors.push(...extra(got, root));
  if (root.sources !== undefined && root.sources !== null && !Array.isArray(root.sources)) errors.push(`sources: must be a list of URLs. Got ${shown(root.sources)}.`);
  if (errors.length) return reject(errors, `The calculator rejected this JSON (${errors.length} ${errors.length === 1 ? 'problem' : 'problems'}):`);
  return { ok: true, got, root };
}

/** Source URLs from a checked JSON: http(s) only, so a pasted reply can't add a javascript: link. */
export const sourceLinks = (root) => (Array.isArray(root?.sources) ? root.sources.filter((u) => typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u)) : []);

/**
 * Text that asks an AI to check a calculation: the paste-back JSON, the results and the assumptions.
 * The JSON is in the same shape the calculator reads, so a corrected reply pastes straight back in.
 */
export function exportText({ tool, spec, results, assumptions }) {
  return `Please check this ${tool} calculation from tools.chriscyanya.com.

1. Check every figure in the JSON against its source, and against the provider's or vendor's current pages.
2. Check the results and the assumptions below.
3. If anything is wrong, reply with the corrected JSON in the same format, in one \`\`\`json code block, so I can paste it back into the calculator. Then list what you changed and why. If everything checks out, say so.

## Inputs (paste-back JSON)

\`\`\`json
${JSON.stringify(spec, null, 2)}
\`\`\`

## Results

${results.map((r) => `- ${r}`).join('\n')}

## Assumptions

${assumptions.map((a) => `- ${a}`).join('\n')}
`;
}

// ---------- DOM ----------

/** Shows a check result. Rejected: the error report and a copy button. Accepted: `okParts` nodes. */
export function showResult(box, res, { copyId, okParts = [] }) {
  box.hidden = false;
  if (!res.ok) {
    box.className = 'ai-result bad';
    const head = el('p');
    head.append(el('b', '✕ Not filled in. '), 'Nothing was changed. Copy this back to the AI and it will fix the JSON.');
    const copy = el('button', 'Copy error for AI', 'secondary small');
    copy.type = 'button';
    copy.id = copyId;
    copy.onclick = (e) => copyWithFeedback(e.currentTarget, res.report);
    box.replaceChildren(head, el('pre', res.report, 'ai-report'), copy);
    return;
  }
  box.className = 'ai-result ok';
  box.replaceChildren(...okParts);
}

/** A "Sources: a.com, b.com" line, or nothing. */
export function sourcesLine(root) {
  const links = sourceLinks(root);
  if (!links.length) return [];
  const p = el('p', 'Sources: ', 'muted');
  links.forEach((u, i) => {
    const a = el('a', new URL(u).hostname.replace(/^www\./, ''));
    a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer';
    p.append(i ? ', ' : '', a);
  });
  return [p];
}

/** Wires an "Export for AI" copy button and a download button to a text builder. */
export function wireExport(copyBtn, downloadBtn, filename, build) {
  copyBtn.onclick = (e) => copyWithFeedback(e.currentTarget, build());
  downloadBtn.onclick = () => download(filename, build(), 'text/markdown');
}

// ---------- feedback (kept in this browser only) ----------

const FB_KEY = 'littletools:feedback';
export const FEEDBACK_KINDS = ['Wrong number', 'Missing', 'Confusing', 'Idea'];

export function loadFeedback(store = globalThis.localStorage) {
  try { const v = JSON.parse(store?.getItem(FB_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function saveFeedback(list, store = globalThis.localStorage) { store?.setItem(FB_KEY, JSON.stringify(list)); }

/** Every note as one Markdown document, oldest first, each with the calculation it was written against. */
export function feedbackText(list) {
  if (!list.length) return 'No feedback saved yet.';
  return `# littletools feedback (${list.length} ${list.length === 1 ? 'note' : 'notes'})

Notes I wrote while using the calculators on tools.chriscyanya.com. Each has the calculation it was about. Use them to make the next version more accurate.

${list.map((f, i) => `## ${i + 1}. ${f.tool} · ${f.kind} · ${f.at}

${f.note}

<details><summary>Calculation at the time</summary>

${f.snapshot}
</details>`).join('\n\n')}
`;
}

/**
 * Wires a feedback box. ids: prefix, e.g. 'vr' for vr-fb-note, vr-fb-kind, vr-fb-save, vr-fb-count,
 * vr-fb-copy, vr-fb-dl, vr-fb-clear. snapshot() returns the current calculation as text.
 */
export function wireFeedback(prefix, tool, snapshot) {
  const id = (s) => document.getElementById(`${prefix}-fb-${s}`);
  const kind = id('kind');
  if (!kind.options.length) for (const k of FEEDBACK_KINDS) kind.append(new Option(k, k));
  const count = () => {
    const list = loadFeedback();
    const mine = list.filter((f) => f.tool === tool).length;
    id('count').textContent = list.length ? `${list.length} saved in this browser (${mine} on ${tool}).` : 'Nothing saved yet.';
    id('clear').disabled = !list.length;
  };
  id('save').onclick = () => {
    const note = id('note').value.trim();
    if (!note) { id('count').textContent = 'Write a note first.'; return; }
    const at = new Date().toISOString().slice(0, 16).replace('T', ' ');
    saveFeedback([...loadFeedback(), { at, tool, kind: kind.value, note, snapshot: snapshot() }]);
    id('note').value = '';
    count();
    id('count').textContent = '✓ Saved. ' + id('count').textContent;
  };
  id('copy').onclick = (e) => copyWithFeedback(e.currentTarget, feedbackText(loadFeedback()));
  id('dl').onclick = () => download('littletools-feedback.md', feedbackText(loadFeedback()), 'text/markdown');
  id('clear').onclick = () => {
    if (!confirm('Delete every saved feedback note in this browser? Copy or download them first if you need them.')) return;
    saveFeedback([]);
    count();
  };
  window.addEventListener('storage', count);
  count();
}
