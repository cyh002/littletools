import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateTokens, zFor, lognormalPercentile, sumPercentile, embeddedTokens, batchCost, compute, buildPrompt, checkSpec, money } from '../public/js/labs/cost.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

test('tokens are estimated from characters; an emoji is one character', () => {
  assert.deepEqual(estimateTokens('abcd'.repeat(100)), { chars: 400, tokens: 100 });
  assert.deepEqual(estimateTokens('abc', 3.5), { chars: 3, tokens: 1 });
  assert.equal(estimateTokens('😀😀').chars, 2);
  assert.deepEqual(estimateTokens(''), { chars: 0, tokens: 0 });
});

test('zFor inverts the normal distribution', () => {
  near(zFor(0.5), 0, 1e-9);
  near(zFor(0.9), 1.281552, 1e-5);
  near(zFor(0.99), 2.326348, 1e-5);
  near(zFor(0.1), -1.281552, 1e-5);
  near(zFor(0.75), 0.674490, 1e-5);
});

test('log-normal percentiles: skewed, and a batch total varies far less than one document', () => {
  assert.equal(lognormalPercentile(1000, 0, 0.9), 1000);
  const p50 = lognormalPercentile(1000, 0.4, 0.5);
  assert.ok(p50 < 1000); // the median of a skewed curve sits below its mean
  near(p50, 1000 / Math.sqrt(1.16), 0.01);
  const p90 = lognormalPercentile(1000, 0.4, 0.9);
  assert.ok(p90 > 1450 && p90 < 1600);
  assert.equal(sumPercentile(1000, 0.4, 1, 0.9), p90);
  const batch = sumPercentile(1000, 0.4, 1000, 0.9) / 1e6; // per document, across 1,000
  assert.ok(batch > 1.01 && batch < 1.025);
});

test('embedding chunks repeat their overlap', () => {
  assert.equal(embeddedTokens(400, 512, 64), 400);
  assert.equal(embeddedTokens(1000, 512, 64), 1128); // 3 chunks, 2 overlaps
  assert.equal(embeddedTokens(1000, 512, 0), 1000);
});

const PRICE = { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3, batch: 0.5 };
const BASE = { mode: 'generation', price: PRICE, useBatch: false, caching: false, documents: 10, runs: 1, shared: 1000, outPerRun: 500, outShare: 0, cacheWrites: 1, minCache: 0, chunkFactor: 1 };
const sum = (parts) => parts.reduce((s, x) => s + x.cost, 0);

test('generation cost without caching', () => {
  const parts = batchCost(BASE, 10000);
  assert.deepEqual(parts.map((x) => x.label), ['Shared prompt', 'Documents', 'Output']);
  near(sum(parts), 0.03 + 0.03 + 0.075, 1e-12);
});

test('prompt caching: one write, reads after, documents cached across runs', () => {
  const parts = batchCost({ ...BASE, caching: true }, 10000);
  assert.deepEqual(parts.map((x) => [x.label, x.tokens]), [['Shared prompt, cache writes', 1000], ['Shared prompt, cache reads', 9000], ['Documents', 10000], ['Output', 5000]]);
  near(sum(parts), 0.00375 + 0.0027 + 0.03 + 0.075, 1e-12);
  const three = batchCost({ ...BASE, caching: true, runs: 3 }, 10000);
  assert.deepEqual(three.slice(2, 4).map((x) => [x.label, x.tokens]), [['Documents, cache writes', 10000], ['Documents, cache reads', 20000]]);
  // no write fee: writes cost the input price; no read price: no caching at all
  near(batchCost({ ...BASE, caching: true, price: { ...PRICE, cacheWrite: null } }, 0)[0].cost, 1000 * 3 / 1e6, 1e-12);
  assert.equal(batchCost({ ...BASE, caching: true, price: { ...PRICE, cacheRead: null } }, 0)[0].label, 'Shared prompt');
  // below the provider's minimum, the shared prompt isn't cached
  assert.equal(batchCost({ ...BASE, caching: true, minCache: 2048 }, 0)[0].label, 'Shared prompt');
});

test('batch API discount and embedding mode', () => {
  near(sum(batchCost({ ...BASE, useBatch: true }, 10000)), 0.135 / 2, 1e-12);
  const emb = batchCost({ ...BASE, mode: 'embedding', price: { input: 0.02, output: 0, cacheWrite: null, cacheRead: null, batch: null }, chunkFactor: 1.128 }, 1e6);
  assert.deepEqual(emb.map((x) => x.label), ['Embedded tokens']);
  near(emb[0].tokens, 1.128e6, 1e-6);
  near(emb[0].cost, 0.02256, 1e-12);
});

test('compute: percentiles rise, caching saves, context is checked', () => {
  const o = { ...BASE, caching: true, docTokens: 3000, spread: 0.4, percentile: 90, documents: 1000, chunk: 512, overlap: 64, context: 4000 };
  const r = compute(o);
  const batches = r.rows.map((x) => x.batch);
  assert.deepEqual([...batches].sort((a, b) => a - b), batches);
  assert.ok(r.plain > r.total);
  assert.equal(r.at.pc, 90);
  assert.equal(r.context.fits, false); // 1000 shared + ~4,400 at P90 + 500 out > 4000
  assert.ok(r.context.parts >= 2);
  const emb = compute({ ...o, mode: 'embedding', caching: false, shared: 0, outPerRun: 0 });
  assert.ok(emb.chunkFactor > 1.1 && emb.chunkFactor < 1.2);
  assert.equal(emb.plain, null);
});

const GOOD = {
  mode: 'generation',
  model: { provider: 'Anthropic', name: 'Claude Sonnet', context_tokens: 200000, chars_per_token: 3.8 },
  pricing: { currency: 'USD', input_per_mtok: 3, output_per_mtok: 15, cache_write_per_mtok: 3.75, cache_read_per_mtok: 0.3, batch_discount: 0.5, min_cache_tokens: 1024 },
  sources: ['https://example.com/pricing'],
};

test('the cost prompt asks first, covers every model and pricing rule, and leaves workload to the page', () => {
  const p = buildPrompt();
  assert.equal(p, buildPrompt());
  assert.match(p, /YOUR FIRST REPLY: ask me these questions/);
  assert.match(p, /2\. Are you generating text or creating embeddings\?/);
  for (const f of ['mode', 'model.name', 'model.chars_per_token', 'pricing.input_per_mtok', 'pricing.cache_read_per_mtok', 'pricing.batch_discount']) assert.match(p, new RegExp('- ' + f.replace('.', '\\.') + ': '));
  assert.doesNotMatch(p, /- workload\./);
  const empty = checkSpec(p);
  assert.equal(empty.ok, false);
  assert.deepEqual(empty.errors.map((e) => e.split(':')[0]), ['mode', 'model.name', 'pricing.input_per_mtok']);
});

test('checkSpec accepts a priced model and states its defaults', () => {
  const r = checkSpec('```json\n' + JSON.stringify(GOOD) + '\n```');
  assert.equal(r.ok, true);
  assert.equal(r.value.charsPerToken, 3.8);
  assert.deepEqual(r.value.price, { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3, batch: 0.5 });
  assert.deepEqual(r.notes, []);
  const emb = checkSpec(JSON.stringify({ mode: 'Embeddings', model: { name: 'text-embedding-3-small', context_tokens: 8191 }, pricing: { input_per_mtok: 0.02, batch_discount: 50 } }));
  assert.equal(emb.ok, true);
  assert.equal(emb.value.mode, 'embedding');
  assert.equal(emb.value.price.batch, 0.5);
  assert.deepEqual(emb.notes, ['characters per token: 4', 'currency: USD']);
});

test('checkSpec rejects in field order, the same way every time', () => {
  const bad = structuredClone(GOOD);
  bad.mode = 'chat-completions';
  bad.pricing.input_per_mtok = '$3';
  bad.pricing.output_per_mtok = null;
  bad.pricing.currency = 'dollars';
  const text = JSON.stringify(bad);
  const r = checkSpec(text);
  assert.deepEqual(checkSpec(text), r);
  assert.deepEqual(r.errors, [
    'mode: must be one of generation, embedding. Got "chat-completions".',
    'pricing.currency: must be one of usd, eur, gbp, sgd, jpy, cny, inr, aud, cad, or null. Got "dollars".',
    'pricing.input_per_mtok: must be a number, without units. Got "$3".',
  ]);
  const gen = structuredClone(GOOD);
  gen.pricing.output_per_mtok = null;
  assert.deepEqual(checkSpec(JSON.stringify(gen)).errors, ['pricing.output_per_mtok: required for generation, the price of 1 million output tokens.']);
});

test('a workload section pastes back in', () => {
  const r = checkSpec(JSON.stringify({ ...GOOD, workload: { documents: 500, runs_per_document: 2, document_tokens: 4200, length_spread: 30, percentile: 90, prompt_caching: false, chunk_tokens: 512, chunk_overlap_tokens: 64 } }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.workload, { documents: 500, runs_per_document: 2, document_tokens: 4200, length_spread: 0.3, percentile: 90, prompt_caching: false, chunk_tokens: 512, chunk_overlap_tokens: 64 });
  assert.match(checkSpec(JSON.stringify({ ...GOOD, workload: { chunk_tokens: 100, chunk_overlap_tokens: 100 } })).errors[0], /^workload\.chunk_overlap_tokens: must be smaller/);
});

test('money keeps small amounts readable', () => {
  assert.equal(money(1234.5), '$1,235');
  assert.equal(money(12.345), '$12.35');
  assert.equal(money(0.1234), '$0.123');
  assert.equal(money(0.000412), '$0.000412');
  assert.equal(money(5, 'EUR'), '€5.00');
  assert.equal(money(0), '$0');
});

import { loadFeedback, saveFeedback, feedbackText } from '../public/js/spec.js';
test('feedback notes round-trip and export with their calculation', () => {
  const mem = { v: null, getItem() { return this.v; }, setItem(_, x) { this.v = x; } };
  assert.deepEqual(loadFeedback(mem), []);
  saveFeedback([{ at: '2026-12-09 10:00', tool: 'Cost', kind: 'Wrong number', note: 'Output too low', snapshot: 'Whole batch: $5' }], mem);
  const t = feedbackText(loadFeedback(mem));
  assert.match(t, /^# littletools feedback \(1 note\)/);
  assert.match(t, /## 1\. Cost · Wrong number · 2026-12-09 10:00\n\nOutput too low/);
  assert.match(t, /Whole batch: \$5/);
  mem.v = 'not json';
  assert.deepEqual(loadFeedback(mem), []);
});
