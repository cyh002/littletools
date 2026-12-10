// Cost: what a batch of LLM calls costs. Generation (prompt in, text out, with prompt caching) or
// embedding (text in, vectors out). Prices and model facts come from JSON an AI fills in; the
// arithmetic here is exact, and token counts and document lengths are the estimates.
import { $, el, status, copyWithFeedback } from '../ui.js?v=3';
import { checkJSON, rulesText, showResult, sourcesLine, exportText, wireExport, wireFeedback } from '../spec.js?v=2';

// ---------- maths (pure, tested) ----------

/** Characters (code points, so emoji count once) ÷ characters per token. */
export function estimateTokens(text, charsPerToken = 4) {
  const chars = [...String(text || '')].length;
  return { chars, tokens: chars ? Math.max(1, Math.round(chars / charsPerToken)) : 0 };
}

/** Inverse of the standard normal CDF (Acklam's approximation, |error| < 1.2e-9). */
export function zFor(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const tail = (q) => (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  if (p < 0.02425) return tail(Math.sqrt(-2 * Math.log(p)));
  if (p > 1 - 0.02425) return -tail(Math.sqrt(-2 * Math.log(1 - p)));
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * The p-th percentile of a log-normal with this mean and coefficient of variation (spread). Document
 * lengths are skewed (a few run long, none go below zero), which a log-normal fits and a normal doesn't.
 */
export function lognormalPercentile(mean, spread, p) {
  if (!(mean > 0)) return 0;
  if (!(spread > 0)) return mean;
  const s2 = Math.log(1 + spread * spread);
  return Math.exp(Math.log(mean) - s2 / 2 + zFor(p) * Math.sqrt(s2));
}

/**
 * The p-th percentile of the total length of n documents. The sum's mean is n × mean and its spread is
 * spread ÷ √n, matched to a log-normal (Fenton-Wilkinson). Long and short documents average out, so
 * the batch total's P90 sits much closer to its P50 than one document's does.
 */
export const sumPercentile = (mean, spread, n, p) => lognormalPercentile(n * mean, spread / Math.sqrt(n), p);

/** Tokens embedded for one document after chunking with overlap. */
export function embeddedTokens(x, chunk, overlap) {
  if (!(x > 0)) return 0;
  if (!(chunk > overlap) || x <= chunk) return x;
  const chunks = Math.ceil((x - overlap) / (chunk - overlap));
  return x + (chunks - 1) * overlap;
}

/**
 * Cost of a whole batch whose documents add up to `docTotal` tokens. Every component is linear in
 * docTotal, so per-document figures are the fixed share plus the per-token slope.
 * o: { mode, price: { input, output, cacheWrite, cacheRead, batch }, useBatch, caching,
 *      documents, runs, shared, outPerRun, outShare, cacheWrites, minCache, chunkFactor }
 * Prices are per million tokens. Returns [{ key, label, tokens, cost }].
 */
export function batchCost(o, docTotal) {
  const M = 1e6;
  const pr = o.price;
  const calls = o.documents * o.runs;
  const parts = [];
  if (o.mode === 'embedding') {
    const tokens = o.runs * docTotal * o.chunkFactor;
    parts.push({ key: 'input', label: 'Embedded tokens', tokens, cost: tokens * pr.input / M });
  } else {
    const canCache = o.caching && pr.cacheRead !== null;
    const write = pr.cacheWrite ?? pr.input; // no write fee: the first call pays the normal input price
    if (o.shared > 0) {
      if (canCache && o.shared >= (o.minCache || 0)) {
        const writes = Math.min(o.cacheWrites, calls);
        parts.push({ key: 'write', label: 'Shared prompt, cache writes', tokens: o.shared * writes, cost: o.shared * writes * write / M });
        parts.push({ key: 'read', label: 'Shared prompt, cache reads', tokens: o.shared * (calls - writes), cost: o.shared * (calls - writes) * pr.cacheRead / M });
      } else {
        parts.push({ key: 'shared', label: 'Shared prompt', tokens: o.shared * calls, cost: o.shared * calls * pr.input / M });
      }
    }
    if (canCache && o.runs > 1) {
      parts.push({ key: 'write', label: 'Documents, cache writes', tokens: docTotal, cost: docTotal * write / M });
      parts.push({ key: 'read', label: 'Documents, cache reads', tokens: docTotal * (o.runs - 1), cost: docTotal * (o.runs - 1) * pr.cacheRead / M });
    } else {
      parts.push({ key: 'input', label: 'Documents', tokens: docTotal * o.runs, cost: docTotal * o.runs * pr.input / M });
    }
    const out = calls * o.outPerRun + o.runs * o.outShare * docTotal;
    parts.push({ key: 'output', label: 'Output', tokens: out, cost: out * pr.output / M });
  }
  const keep = o.useBatch && pr.batch ? 1 - pr.batch : 1;
  return parts.map((x) => ({ ...x, cost: x.cost * keep }));
}

export const PERCENTILES = [50, 60, 75, 90, 95, 99];
const total = (parts, k = 'cost') => parts.reduce((s, x) => s + x[k], 0);

/** Everything the page shows, for one set of inputs. */
export function compute(o) {
  const p = o.percentile / 100;
  const chunkFactor = o.mode === 'embedding' ? embeddedTokens(o.docTokens, o.chunk, o.overlap) / o.docTokens || 1 : 1;
  const opts = { ...o, chunkFactor };
  const fixed = total(batchCost(opts, 0));
  const slope = total(batchCost(opts, 1)) - fixed; // cost per document token, across the batch
  const row = (pc) => {
    const q = pc / 100;
    const doc = lognormalPercentile(o.docTokens, o.spread, q);
    const docTotal = sumPercentile(o.docTokens, o.spread, o.documents, q);
    return { pc, doc, docCost: fixed / o.documents + slope * doc, docTotal, batch: total(batchCost(opts, docTotal)) };
  };
  const at = row(o.percentile);
  const parts = batchCost(opts, at.docTotal);
  const plain = o.mode === 'generation' && o.caching ? total(batchCost({ ...opts, caching: false }, at.docTotal)) : null;

  // Does the longest likely document fit the model's context?
  let context = null;
  if (o.context) {
    if (o.mode === 'embedding') {
      const piece = Math.min(o.chunk || at.doc, at.doc);
      context = { need: piece, fits: piece <= o.context, parts: 1 };
    } else {
      const room = o.context - o.shared - o.outPerRun;
      const need = o.shared + at.doc + o.outPerRun + o.outShare * at.doc;
      context = { need, fits: need <= o.context, parts: room > 0 ? Math.ceil(at.doc * (1 + o.outShare) / room) : Infinity };
    }
  }
  return { at, parts, total: total(parts), tokens: total(parts, 'tokens'), plain, rows: PERCENTILES.map(row), context, chunkFactor, p };
}

// ---------- the JSON an AI fills in ----------

const FIELDS = [
  ['mode', { type: 'enum', values: ['generation', 'embedding'], aliases: { chat: 'generation', completion: 'generation', text: 'generation', embeddings: 'embedding', embed: 'embedding' } }, '"generation" (text in, text out) or "embedding" (text in, vectors out)'],
  ['model.provider', { type: 'text', optional: true }, 'the provider as text, for example "Anthropic", "OpenAI", "Google", or the cloud it runs on'],
  ['model.name', { type: 'text' }, 'the exact model name as text'],
  ['model.context_tokens', { type: 'number', int: true, min: 128, max: 100000000, optional: true }, 'the largest input the model accepts, in tokens, a whole number, or null if unknown'],
  ['model.chars_per_token', { type: 'number', min: 1, max: 10, optional: true }, "the average characters per token of this model's tokenizer for English text, from 1 to 10 (about 4 for most current models), or null to use 4"],
  ['pricing.currency', { type: 'enum', values: ['usd', 'eur', 'gbp', 'sgd', 'jpy', 'cny', 'inr', 'aud', 'cad'], optional: true }, 'the currency code of the prices, for example "USD", or null for USD'],
  ['pricing.input_per_mtok', { type: 'number', min: 0, max: 10000 }, 'the standard price of 1 million input tokens'],
  ['pricing.output_per_mtok', { type: 'number', min: 0, max: 10000, optional: true }, 'the price of 1 million output tokens, including reasoning tokens if the model bills them as output. Required for generation; null for embedding'],
  ['pricing.cache_write_per_mtok', { type: 'number', min: 0, max: 10000, optional: true }, 'the price of writing 1 million tokens to the prompt cache (for example the 5-minute cache), or null if writes cost the normal input price'],
  ['pricing.cache_read_per_mtok', { type: 'number', min: 0, max: 10000, optional: true }, 'the price of 1 million cached input tokens read back, or null if the model has no prompt caching'],
  ['pricing.batch_discount', { type: 'number', min: 0, max: 1, percent: true, optional: true }, "the discount for the provider's batch API as a fraction (0.5 for half price), or null if there is none"],
  ['pricing.min_cache_tokens', { type: 'number', int: true, min: 0, max: 1000000, optional: true }, 'the shortest prompt the provider will cache, in tokens, or null if there is no minimum'],
  ['workload.documents', { type: 'number', int: true, min: 1, max: 1e9, optional: true }, 'how many documents, or null'],
  ['workload.runs_per_document', { type: 'number', int: true, min: 1, max: 1e6, optional: true }, 'calls per document (for embedding, how many times it is re-embedded), or null'],
  ['workload.document_tokens', { type: 'number', int: true, min: 1, max: 1e8, optional: true }, 'tokens in a typical document, or null'],
  ['workload.length_spread', { type: 'number', min: 0, max: 3, percent: true, optional: true }, 'how much document length varies, as a fraction of the typical length (0.3 for ±30%), or null'],
  ['workload.percentile', { type: 'number', min: 50, max: 99.9, optional: true }, 'the percentile to budget for, from 50 to 99.9, or null'],
  ['workload.shared_prompt_tokens', { type: 'number', int: true, min: 0, max: 1e8, optional: true }, 'tokens in the system prompt and instructions sent with every call, or null'],
  ['workload.output_tokens_per_run', { type: 'number', int: true, min: 0, max: 1e7, optional: true }, 'output tokens per call, or null'],
  ['workload.prompt_caching', { type: 'bool', optional: true }, 'true or false, or null'],
  ['workload.chunk_tokens', { type: 'number', int: true, min: 1, max: 1e7, optional: true }, 'embedding chunk size in tokens, or null'],
  ['workload.chunk_overlap_tokens', { type: 'number', int: true, min: 0, max: 1e7, optional: true }, 'tokens repeated between neighboring chunks, or null'],
];
const SECTIONS = ['model', 'pricing'];
const TEMPLATE = {
  mode: null,
  model: { provider: null, name: null, context_tokens: null, chars_per_token: null },
  pricing: { currency: null, input_per_mtok: null, output_per_mtok: null, cache_write_per_mtok: null, cache_read_per_mtok: null, batch_discount: null, min_cache_tokens: null },
  sources: [],
};
const QUESTIONS = [
  ['Which provider and model? It can be a chat model or an embedding model.', 'for example Claude Sonnet on Anthropic, GPT on OpenAI, text-embedding-3-small'],
  ['Are you generating text or creating embeddings?', 'generating text'],
  ['Are you paying list prices, or through a cloud marketplace or a negotiated rate?', 'list prices'],
  ['Will you send a long shared prompt with every call, so prompt caching matters?', 'yes'],
];

/** The prompt to paste into an AI. The same every time: it asks first, then fills in the template. */
export function buildPrompt() {
  return `You're helping me estimate what it costs to run a batch of LLM calls, using a calculator that reads JSON. We'll do it in two replies.

YOUR FIRST REPLY: ask me these questions as one numbered list, each with the suggested answer in brackets, so I can reply "defaults" or just correct a few. Don't look anything up and don't write any JSON yet.
${QUESTIONS.map(([q, a], i) => `${i + 1}. ${q} [${a}]`).join('\n')}

YOUR SECOND REPLY, after I answer: if any answer is unclear (for example a model name with several versions), ask about just that. Otherwise look up the provider's current pricing page and the model's documentation, and reply with only the JSON below filled in, in one \`\`\`json code block, with no comments. Leave out "workload"; I set that in the calculator.

The calculator rejects anything that breaks these rules:
${rulesText(FIELDS.filter(([p]) => !p.startsWith('workload.')))}
- sources: the pricing and documentation pages you used, as a list of URLs.
- Prices are per 1 million tokens, as plain numbers without currency symbols.
- Use null only where a rule allows it, and only for something you couldn't confirm. Don't guess.

If the calculator rejects the JSON, I'll paste its numbered error list. Fix only the fields it names and send the whole JSON again.

\`\`\`json
${JSON.stringify(TEMPLATE, null, 2)}
\`\`\``;
}

/** Checks the AI's reply (see spec.js). Returns { ok, value, notes, root } or { ok: false, errors, report }. */
export function checkSpec(text) {
  const res = checkJSON(text, {
    fields: FIELDS,
    sections: SECTIONS,
    template: TEMPLATE,
    extra: (got, root) => {
      const errors = [];
      if (got.mode === 'generation' && got['pricing.output_per_mtok'] === null) errors.push('pricing.output_per_mtok: required for generation, the price of 1 million output tokens.');
      if (root.workload !== undefined && root.workload !== null && (typeof root.workload !== 'object' || Array.isArray(root.workload))) errors.push('workload: must be an object, or left out.');
      if (got['workload.chunk_tokens'] && got['workload.chunk_overlap_tokens'] !== null && got['workload.chunk_overlap_tokens'] !== undefined && got['workload.chunk_overlap_tokens'] >= got['workload.chunk_tokens']) errors.push('workload.chunk_overlap_tokens: must be smaller than workload.chunk_tokens.');
      return errors;
    },
  });
  if (!res.ok) return res;
  const { got, root } = res;
  const g = (k) => got[k] ?? null;
  const value = {
    mode: got.mode,
    provider: g('model.provider'),
    name: got['model.name'],
    context: g('model.context_tokens'),
    charsPerToken: g('model.chars_per_token') ?? 4,
    currency: (g('pricing.currency') || 'usd').toUpperCase(),
    price: {
      input: got['pricing.input_per_mtok'],
      output: g('pricing.output_per_mtok') ?? 0,
      cacheWrite: g('pricing.cache_write_per_mtok'),
      cacheRead: g('pricing.cache_read_per_mtok'),
      batch: g('pricing.batch_discount'),
    },
    minCache: g('pricing.min_cache_tokens'),
    workload: Object.fromEntries(FIELDS.filter(([p]) => p.startsWith('workload.') && got[p] !== null && got[p] !== undefined).map(([p]) => [p.slice(9), got[p]])),
  };
  const notes = [];
  if (g('model.chars_per_token') === null) notes.push('characters per token: 4');
  if (g('pricing.currency') === null) notes.push('currency: USD');
  if (value.mode === 'generation' && value.price.cacheRead === null) notes.push('no prompt caching');
  if (value.mode === 'generation' && value.price.cacheRead !== null && value.price.cacheWrite === null) notes.push('cache writes at the input price');
  return { ok: true, value, notes, root };
}

// ---------- page ----------

const SAMPLE = `# Quarterly support review

## Summary
Ticket volume rose 12% quarter on quarter, driven by the new billing page. Median first response time held at 2 hours 10 minutes; resolution time fell from 19 to 16 hours.

## Top issues
1. **Invoice downloads** failed for customers on the legacy plan (fixed in week 6).
2. **SSO setup**: admins could not find where to upload IdP metadata.
3. **Usage exports** timed out for accounts with more than 50,000 rows.

## Actions
- Add an inline guide to the SSO settings page.
- Stream usage exports instead of building them in memory.
- Review the billing page copy with the support team before the next release.
`;

let spec = {
  mode: 'generation',
  provider: null,
  name: 'Example model (paste your own JSON)',
  context: 200000,
  charsPerToken: 4,
  currency: 'USD',
  price: { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3, batch: 0.5 },
  minCache: 1024,
};
let lastSources = [];
let lastExport = null;

const SYMBOLS = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥', INR: '₹', SGD: 'S$', AUD: 'A$', CAD: 'C$' };
export function money(v, currency = 'USD') {
  const sym = SYMBOLS[currency] || currency + ' ';
  const a = Math.abs(v);
  const n = a >= 100 ? Math.round(a).toLocaleString('en-US') : a >= 1 ? a.toFixed(2) : a >= 0.01 ? a.toFixed(3) : a === 0 ? '0' : a.toPrecision(3);
  return (v < 0 ? '−' : '') + sym + n;
}
const int = (n) => Math.round(n).toLocaleString('en-US');
const num = (id) => Number($(id).value);

function readOpts() {
  const mode = $('co-mode-embedding').checked ? 'embedding' : 'generation';
  const doc = estimateTokens($('co-doc').value, spec.charsPerToken);
  const exact = num('co-doc-exact');
  const shared = estimateTokens($('co-shared').value, spec.charsPerToken);
  const sharedExact = num('co-shared-exact');
  return {
    mode,
    price: spec.price,
    useBatch: $('co-batch').checked,
    caching: $('co-caching').checked,
    docChars: doc.chars,
    docEstimate: doc.tokens,
    docTokens: exact > 0 ? exact : doc.tokens,
    docExact: exact > 0,
    shared: mode === 'embedding' ? 0 : sharedExact > 0 ? sharedExact : shared.tokens,
    sharedExact: sharedExact > 0,
    documents: Math.round(num('co-docs')),
    runs: Math.round(num('co-runs')),
    outPerRun: mode === 'embedding' ? 0 : Math.round(num('co-out')),
    outShare: mode === 'embedding' ? 0 : num('co-out-share') / 100,
    spread: num('co-spread') / 100,
    percentile: num('co-pc'),
    cacheWrites: Math.max(1, Math.round(num('co-writes'))),
    minCache: spec.minCache,
    chunk: Math.round(num('co-chunk')),
    overlap: Math.round(num('co-overlap')),
    context: spec.context,
  };
}

const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, text) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}

/** Log-normal density with this mean and spread. */
function density(mean, spread, x) {
  const s2 = Math.log(1 + spread * spread);
  const mu = Math.log(mean) - s2 / 2;
  return x > 0 ? Math.exp(-((Math.log(x) - mu) ** 2) / (2 * s2)) / (x * Math.sqrt(2 * Math.PI * s2)) : 0;
}

/**
 * Document length: one document's spread (gold) against the batch average's (blue), with a
 * clickable marker at each percentile. Shaded up to the one being budgeted.
 */
function spreadChart(o, r) {
  const W = 560, H = 200, L = 8, R = 8, T = 34, B = 30;
  const n = o.documents;
  const xmax = lognormalPercentile(o.docTokens, o.spread, 0.995) * 1.05;
  const X = (x) => L + (W - L - R) * x / xmax;
  const steps = 120;
  const xs = Array.from({ length: steps + 1 }, (_, i) => xmax * i / steps);
  const one = xs.map((x) => density(o.docTokens, o.spread, x));
  const avgSpread = o.spread / Math.sqrt(n);
  const avg = n > 1 ? xs.map((x) => density(o.docTokens, avgSpread, x)) : null;
  const peak = Math.max(...one);
  const Y = (d, top) => H - B - (H - B - T) * Math.min(1, d / top);
  const line = (ds, top) => ds.map((d, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(d, top).toFixed(1)}`).join('');
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'vr-chart co-chart', role: 'img', 'aria-label': 'Document length distribution with percentile markers' });
  const cut = r.at.doc;
  const area = xs.filter((x) => x <= cut);
  if (area.length > 1) {
    const d = area.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(one[i], peak).toFixed(1)}`).join('') + `L${X(area.at(-1)).toFixed(1)},${H - B}L${X(0)},${H - B}Z`;
    chart.append(svg('path', { d, class: 'co-area' }));
  }
  chart.append(svg('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'axis' }));
  if (avg) chart.append(svg('path', { d: line(avg, Math.max(...avg)), class: 'co-avg' }));
  chart.append(svg('path', { d: line(one, peak), class: 'curve' }));
  let lastX = -99, lift = 0;
  for (const row of r.rows) {
    const x = X(row.doc);
    lift = x - lastX < 30 ? (lift ? 0 : 13) : 0;
    lastX = x;
    const g = svg('g', { class: 'co-mark' + (row.pc === o.percentile ? ' now' : ''), tabindex: 0, role: 'button', 'aria-label': `Budget at P${row.pc}` });
    g.append(svg('line', { x1: x, x2: x, y1: T - 4 - lift, y2: H - B }), svg('text', { x, y: T - 8 - lift, 'text-anchor': 'middle' }, 'P' + row.pc), svg('rect', { x: x - 12, y: 0, width: 24, height: H - B, class: 'hit' }));
    const pick = () => { $('co-pc').value = String(row.pc); render(); };
    g.addEventListener('click', pick);
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    chart.append(g);
  }
  for (const t of [0, 0.25, 0.5, 0.75, 1]) chart.append(svg('text', { x: X(xmax * t), y: H - 10, 'text-anchor': t === 0 ? 'start' : t === 1 ? 'end' : 'middle' }, int(xmax * t)));
  const wrap = el('div');
  const key = el('div', undefined, 'vr-legend');
  const k = (cls, text) => { const s = el('span'); s.append(el('i', undefined, cls), text); return s; };
  key.append(k('co-k-one', 'one document (tokens)'));
  if (avg) key.append(k('co-k-avg', `average of ${int(n)}`));
  wrap.append(chart, key);
  return wrap;
}

function setMode(mode) {
  $('co-mode-' + mode).checked = true;
  for (const n of document.querySelectorAll('[data-co-mode]')) n.hidden = n.dataset.coMode !== mode;
}

function render() {
  const o = readOpts();
  setMode(o.mode);
  $('co-doc-count').textContent = o.docChars
    ? `${int(o.docChars)} characters · ${o.docExact ? `${int(o.docTokens)} tokens (exact count)` : `≈ ${int(o.docTokens)} tokens (estimate)`}`
    : 'Paste a document';
  $('co-model').replaceChildren(el('b', spec.name), el('span', ` · ${money(spec.price.input, spec.currency)} in${o.mode === 'generation' ? ` · ${money(spec.price.output, spec.currency)} out` : ''} per 1M tokens${spec.context ? ` · ${int(spec.context)}-token context` : ''}`));
  const cacheable = o.mode === 'generation' && spec.price.cacheRead !== null;
  $('co-caching').disabled = !cacheable;
  $('co-caching-label').title = cacheable ? '' : 'This model has no prompt caching price';
  $('co-batch').disabled = !spec.price.batch;

  const bad = [];
  if (!(o.docTokens > 0)) bad.push('a document');
  if (!(o.documents >= 1)) bad.push('documents');
  if (!(o.runs >= 1)) bad.push('runs per document');
  if (!(o.spread >= 0)) bad.push('spread');
  if (!(o.percentile >= 50 && o.percentile < 100)) bad.push('percentile');
  if (o.mode === 'embedding' && !(o.chunk > o.overlap && o.overlap >= 0)) bad.push('chunk size larger than overlap');
  const root = $('co-out-box');
  if (bad.length) { root.replaceChildren(); return status('co-status', 'Check: ' + bad.join(', ') + '.', true); }
  status('co-status', '');

  const r = compute(o);
  const cur = spec.currency;
  const per = r.at;

  // Headline tiles
  const tiles = el('div', undefined, 'vr-stats co-tiles');
  const tile = (big, small) => { const t = el('div'); t.append(el('b', big), el('span', small)); return t; };
  tiles.append(
    tile(money(r.total, cur), `the whole batch at P${o.percentile}: ${int(o.documents)} document${o.documents === 1 ? '' : 's'} × ${o.runs} run${o.runs === 1 ? '' : 's'}`),
    tile(money(per.docCost, cur), `one document at P${o.percentile} (${int(per.doc)} tokens)`),
    r.plain !== null
      ? tile(r.plain > 0 ? `−${Math.round((1 - r.total / r.plain) * 100)}%` : '0%', `prompt caching saves ${money(r.plain - r.total, cur)} (${money(r.plain, cur)} without it)`)
      : tile(int(r.tokens), o.mode === 'embedding' ? `tokens embedded${r.chunkFactor > 1.001 ? `, ${((r.chunkFactor - 1) * 100).toFixed(0)}% of them chunk overlap` : ''}` : 'tokens billed'),
  );

  // Where the money goes
  const box = el('div', undefined, 'result');
  box.append(el('strong', `Where the money goes at P${o.percentile}`));
  const bar = el('div', undefined, 'vr-bar co-bar');
  const legend = el('div', undefined, 'vr-legend');
  const merged = [];
  for (const x of r.parts) { const m = merged.find((y) => y.key === x.key); if (m) { m.cost += x.cost; m.tokens += x.tokens; } else merged.push({ ...x }); }
  const NAMES = { input: o.mode === 'embedding' ? 'embedding' : 'documents', shared: 'shared prompt', write: 'cache writes', read: 'cache reads', output: 'output' };
  for (const x of merged) {
    const pct = r.total > 0 ? 100 * x.cost / r.total : 0;
    const seg = el('span', pct >= 12 ? money(x.cost, cur) : undefined, 'vr-seg co-' + x.key);
    seg.style.width = pct.toFixed(2) + '%';
    bar.append(seg);
    const item = el('span');
    item.append(el('i', undefined, 'co-' + x.key), `${NAMES[x.key]} ${Math.round(pct)}%`);
    legend.append(item);
  }
  box.append(bar, legend);
  const lines = el('div', undefined, 'table-wrap');
  const t = el('table');
  const head = el('tr');
  for (const h of ['Part', 'Tokens', 'Cost']) head.append(el('th', h));
  t.append(head);
  for (const x of r.parts) { const tr = el('tr'); tr.append(el('td', x.label), el('td', int(x.tokens)), el('td', money(x.cost, cur))); t.append(tr); }
  const ft = el('tr', undefined, 'co-total'); ft.append(el('td', 'Total'), el('td', int(r.tokens)), el('td', money(r.total, cur))); t.append(ft);
  lines.append(t);
  box.append(lines);

  // Percentiles
  const pcBox = el('div', undefined, 'result');
  pcBox.append(el('strong', 'How sure'));
  if (o.spread > 0) pcBox.append(spreadChart(o, r));
  const pt = el('table', undefined, 'co-pc');
  const ph = el('tr'); for (const h of ['', 'Document', 'Its cost', 'Whole batch']) ph.append(el('th', h)); pt.append(ph);
  const maxBatch = Math.max(...r.rows.map((x) => x.batch));
  for (const x of r.rows) {
    const tr = el('tr', undefined, x.pc === o.percentile ? 'now' : '');
    tr.tabIndex = 0;
    const meter = el('span', undefined, 'co-meter');
    const fill = el('i'); fill.style.width = (100 * x.batch / maxBatch).toFixed(1) + '%'; meter.append(fill);
    const last = el('td'); last.append(meter, el('span', money(x.batch, cur)));
    tr.append(el('td', 'P' + x.pc), el('td', int(x.doc) + ' tok'), el('td', money(x.docCost, cur)), last);
    const pick = () => { $('co-pc').value = String(x.pc); render(); };
    tr.addEventListener('click', pick);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    pt.append(tr);
  }
  const ptw = el('div', undefined, 'table-wrap'); ptw.append(pt); pcBox.append(ptw);

  // Notes: one short line each
  const notes = [];
  if (r.context && !r.context.fits) {
    notes.push(o.mode === 'embedding'
      ? `⚠ ${int(r.context.need)}-token chunk > ${int(o.context)} limit. Use smaller chunks.`
      : Number.isFinite(r.context.parts)
        ? `⚠ P${o.percentile} needs ${int(r.context.need)} tokens > ${int(o.context)} context. Split into ~${r.context.parts} parts (extra shared prompts not counted).`
        : `⚠ Shared prompt + output alone exceed the ${int(o.context)}-token context.`);
  }
  if (!o.docExact) notes.push(`Tokens ≈ characters ÷ ${spec.charsPerToken}, ±15%. Enter an exact count under Advanced.`);
  if (o.mode === 'generation') {
    notes.push('Output length is your guess: the least certain input.');
    if (o.caching && cacheable) notes.push(`Cache: ${o.cacheWrites} write${o.cacheWrites === 1 ? '' : 's'}, reads after. Assumes calls arrive before it expires.`);
    if (o.caching && cacheable && spec.minCache && o.shared < spec.minCache) notes.push(`Shared prompt < ${int(spec.minCache)}-token cache minimum: not cached.`);
  } else {
    notes.push(r.chunkFactor > 1.0005 ? `Chunk overlap adds ${((r.chunkFactor - 1) * 100).toFixed(1)}%. Query embeddings not counted.` : 'Fits one chunk, no overlap. Query embeddings not counted.');
  }
  if (o.useBatch && spec.price.batch) notes.push(`Batch API: −${Math.round(spec.price.batch * 100)}%, results not instant.`);
  const ul = el('ul', undefined, 'vr-notes');
  for (const n of notes) ul.append(el('li', n));

  root.replaceChildren(tiles, box, pcBox, ul);

  lastExport = {
    results: [
      `Whole batch at P${o.percentile}: ${money(r.total, cur)} (${int(r.tokens)} tokens)`,
      `One document at P${o.percentile}: ${int(per.doc)} tokens, ${money(per.docCost, cur)}`,
      ...(r.plain !== null ? [`Without prompt caching: ${money(r.plain, cur)}`] : []),
      ...r.parts.map((x) => `${x.label}: ${int(x.tokens)} tokens, ${money(x.cost, cur)}`),
      ...r.rows.map((x) => `P${x.pc}: one document ${int(x.doc)} tokens (${money(x.docCost, cur)}), batch ${money(x.batch, cur)}`),
    ],
    assumptions: [
      `Mode: ${o.mode}. ${int(o.documents)} documents × ${o.runs} runs.`,
      `Typical document: ${int(o.docTokens)} tokens (${o.docExact ? 'exact count' : `${int(o.docChars)} characters ÷ ${spec.charsPerToken}`}), length spread ±${Math.round(o.spread * 100)}% on a log-normal curve.`,
      ...(o.mode === 'generation' ? [`Shared prompt: ${int(o.shared)} tokens per call. Output: ${int(o.outPerRun)} tokens per call${o.outShare ? ` + ${Math.round(o.outShare * 100)}% of the document` : ''}.`, `Prompt caching ${o.caching && cacheable ? `on, ${o.cacheWrites} cache write${o.cacheWrites === 1 ? '' : 's'} of the shared prompt` : 'off'}.`] : [`Chunks of ${int(o.chunk)} tokens with ${int(o.overlap)} overlap.`]),
      `Batch API discount ${o.useBatch && spec.price.batch ? 'applied' : 'not applied'}.`,
      ...notes,
    ],
  };
}

/** The settings in the JSON shape the calculator reads, workload included, so a corrected reply pastes back. */
function currentSpec() {
  const o = readOpts();
  return {
    mode: o.mode,
    model: { provider: spec.provider, name: spec.name, context_tokens: spec.context, chars_per_token: spec.charsPerToken },
    pricing: {
      currency: spec.currency,
      input_per_mtok: spec.price.input,
      output_per_mtok: o.mode === 'embedding' ? null : spec.price.output,
      cache_write_per_mtok: spec.price.cacheWrite,
      cache_read_per_mtok: spec.price.cacheRead,
      batch_discount: spec.price.batch,
      min_cache_tokens: spec.minCache,
    },
    workload: {
      documents: o.documents,
      runs_per_document: o.runs,
      document_tokens: o.docTokens,
      length_spread: o.spread,
      percentile: o.percentile,
      shared_prompt_tokens: o.mode === 'embedding' ? null : o.shared,
      output_tokens_per_run: o.mode === 'embedding' ? null : o.outPerRun,
      prompt_caching: o.mode === 'embedding' ? null : o.caching,
      chunk_tokens: o.mode === 'embedding' ? o.chunk : null,
      chunk_overlap_tokens: o.mode === 'embedding' ? o.overlap : null,
    },
    sources: lastSources,
  };
}

export const exportCost = () => exportText({ tool: 'LLM cost', spec: currentSpec(), results: lastExport?.results || [], assumptions: lastExport?.assumptions || [] });

/** Prices and model facts typed under Advanced settings. */
function readManual() {
  const v = (id) => ($(id).value.trim() === '' ? null : Number($(id).value));
  spec = {
    ...spec,
    name: $('co-name').value.trim() || 'Custom model',
    context: v('co-context'),
    charsPerToken: v('co-cpt') || 4,
    price: { input: v('co-p-in') ?? 0, output: v('co-p-out') ?? 0, cacheWrite: v('co-p-cw'), cacheRead: v('co-p-cr'), batch: v('co-p-batch') === null ? null : v('co-p-batch') / 100 },
  };
}
function fillManual() {
  const put = (id, x) => { $(id).value = x === null || x === undefined ? '' : String(x); };
  put('co-name', spec.name); put('co-context', spec.context); put('co-cpt', spec.charsPerToken);
  put('co-p-in', spec.price.input); put('co-p-out', spec.price.output); put('co-p-cw', spec.price.cacheWrite); put('co-p-cr', spec.price.cacheRead);
  put('co-p-batch', spec.price.batch === null ? null : Math.round(spec.price.batch * 100));
}

function applySpec() {
  const box = $('co-ai-result');
  const res = checkSpec($('co-ai-json').value);
  if (!res.ok) return showResult(box, res, { copyId: 'co-ai-copy-error' });
  const v = res.value;
  spec = { mode: v.mode, provider: v.provider, name: v.name, context: v.context, charsPerToken: v.charsPerToken, currency: v.currency, price: v.price, minCache: v.minCache };
  lastSources = Array.isArray(res.root.sources) ? res.root.sources.filter((u) => typeof u === 'string') : [];
  fillManual();
  setMode(v.mode);
  const w = v.workload;
  const put = (id, x) => { if (x !== undefined) $(id).value = String(x); };
  put('co-docs', w.documents); put('co-runs', w.runs_per_document); put('co-out', w.output_tokens_per_run);
  put('co-spread', w.length_spread === undefined ? undefined : Math.round(w.length_spread * 100));
  put('co-chunk', w.chunk_tokens); put('co-overlap', w.chunk_overlap_tokens);
  if (w.document_tokens !== undefined && !$('co-doc').value.trim()) $('co-doc-exact').value = String(w.document_tokens);
  if (w.shared_prompt_tokens !== undefined && !$('co-shared').value.trim()) $('co-shared-exact').value = String(w.shared_prompt_tokens);
  if (w.percentile !== undefined) {
    const near = PERCENTILES.reduce((b, x) => (Math.abs(x - w.percentile) < Math.abs(b - w.percentile) ? x : b));
    $('co-pc').value = String(near);
  }
  if (w.prompt_caching !== undefined) $('co-caching').checked = w.prompt_caching;
  render();
  const head = el('p');
  head.append(el('b', '✓ Filled in. '), `${v.name}${v.provider ? ` (${v.provider})` : ''} · ${v.mode} · ${money(v.price.input, v.currency)} in${v.mode === 'generation' ? ` · ${money(v.price.output, v.currency)} out` : ''} per 1M tokens.`);
  const parts = [head];
  if (res.notes.length) parts.push(el('p', 'Defaults used: ' + res.notes.join('; ') + '.', 'muted'));
  parts.push(...sourcesLine(res.root));
    showResult(box, res, { okParts: parts });
}

export function init() {
  for (const pc of PERCENTILES) { const op = el('option', `P${pc}${pc === 50 ? ' (median)' : ''}`); op.value = String(pc); $('co-pc').append(op); }
  $('co-pc').value = '75';
  $('co-doc').value = SAMPLE;
  fillManual();
  setMode('generation');
  $('co-ai-copy').onclick = (e) => copyWithFeedback(e.currentTarget, buildPrompt());
  $('co-ai-apply').onclick = applySpec;
  $('co-ai-json').addEventListener('paste', () => setTimeout(applySpec, 0));
  wireExport($('co-export'), $('co-export-dl'), 'cost-check.md', exportCost);
  wireFeedback('co', 'Cost', exportCost);
  for (const id of ['co-mode-generation', 'co-mode-embedding', 'co-caching', 'co-batch', 'co-pc']) $(id).addEventListener('change', render);
  for (const id of ['co-doc', 'co-doc-exact', 'co-shared', 'co-shared-exact', 'co-docs', 'co-runs', 'co-out', 'co-out-share', 'co-spread', 'co-writes', 'co-chunk', 'co-overlap']) $(id).addEventListener('input', render);
  for (const id of ['co-name', 'co-context', 'co-cpt', 'co-p-in', 'co-p-out', 'co-p-cw', 'co-p-cr', 'co-p-batch']) $(id).addEventListener('input', () => { readManual(); render(); });
  render();
}
