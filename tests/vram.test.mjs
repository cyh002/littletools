// Unit tests for the VRAM lab's engine. Expected figures are worked out by hand from each config.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, parseConfig, estimateParams, kvBytesPerLayerToken, kvPerRequest, compute, gpusNeeded, GPUS, buildPrompt, checkSpec, matchGpu, QUANTS, KV_TYPES, GRID_SETS } from '../public/js/labs/vram.js';

const preset = (id) => parseConfig(PRESETS.find((p) => p[0] === id)[4]);
const GiB = 1024 ** 3;

test('parameter counts from the architecture match published totals (Gemma 3 and Mistral Small also ship a ~0.4B vision encoder)', () => {
  for (const [id, , published] of PRESETS) {
    const est = estimateParams(preset(id)).total / 1e9;
    const tolerance = /gemma-3|mistral-small/.test(id) ? 0.04 : 0.01;
    assert.ok(Math.abs(est - published) / published < tolerance, `${id}: estimated ${est.toFixed(2)}B vs ${published}B`);
  }
  assert.ok(Math.abs(estimateParams(preset('deepseek-v3')).active / 1e9 - 37.6) < 0.5); // ~37B active
});

test('KV cache per token: grouped-query and compressed (MLA) attention', () => {
  // Llama 3 8B: 2 (K and V) × 32 layers × 8 KV heads × 128 × 2 bytes = 128 KiB per token
  assert.equal(kvPerRequest(preset('llama-3.1-8b'), 1, 2), 131072);
  // Llama 3 70B: 2 × 80 × 8 × 128 × 2 = 320 KiB per token
  assert.equal(kvPerRequest(preset('llama-3.3-70b'), 1, 2), 327680);
  // DeepSeek V3: (512 latent + 64 rope) × 61 layers × 2 bytes, no separate K and V
  assert.equal(kvBytesPerLayerToken(preset('deepseek-v3'), 2), 1152);
  assert.equal(kvPerRequest(preset('deepseek-v3'), 1, 2), 70272);
  // FP8 cache halves it
  assert.equal(kvPerRequest(preset('llama-3.1-8b'), 1, 1), 65536);
});

test('sliding-window layers stop growing at the window', () => {
  // Gemma 3 27B: 62 layers, every 6th global (10), 52 local with a 1,024-token window; 2 × 16 × 128 × 2 = 8 KiB per layer-token
  const g = preset('gemma-3-27b');
  assert.equal(g.kinds.filter((k) => k === 'full').length, 10);
  assert.equal(kvPerRequest(g, 32768, 2), 10 * 8192 * 32768 + 52 * 8192 * 1024);
  // gpt-oss alternates 128-token sliding and full layers
  const o = preset('gpt-oss-120b');
  assert.equal(o.kinds.filter((k) => k === 'sliding').length, 18);
  assert.equal(kvPerRequest(o, 1000, 2), 18 * 2048 * 1000 + 18 * 2048 * 128);
});

test('config.json parsing: nested text_config, sliding flags, quantized configs', () => {
  const a = parseConfig(JSON.stringify({ model_type: 'gemma3', text_config: { num_hidden_layers: 6, hidden_size: 64, num_attention_heads: 4, num_key_value_heads: 2, head_dim: 16, sliding_window: 512, sliding_window_pattern: 6 } }));
  assert.deepEqual(a.kinds, ['sliding', 'sliding', 'sliding', 'sliding', 'sliding', 'full']);
  // Qwen2 carries a sliding_window but does not use it
  const q = parseConfig({ model_type: 'qwen2', num_hidden_layers: 2, hidden_size: 64, num_attention_heads: 4, sliding_window: 4096, use_sliding_window: false });
  assert.deepEqual(q.kinds, ['full', 'full']);
  assert.equal(q.kvHeads, 4);
  const z = parseConfig({ num_hidden_layers: 2, hidden_size: 64, num_attention_heads: 4, quantization_config: { quant_method: 'awq', bits: 4 } });
  assert.match(z.notes[0], /already quantized \(awq, 4-bit\)/);
  assert.throws(() => parseConfig({ hidden_size: 64 }), /Missing/);
});

const base = { bits: 16, kvBytes: 2, ctx: 32768, concurrency: 1, gpuMiB: 81559, util: 0.9, runtime: 'vllm' };

test('fit: Llama 3.1 8B BF16 on one H100 leaves room for about 445k tokens of cache', () => {
  const r = compute(preset('llama-3.1-8b'), { ...base, params: 8.03, gpus: 1 });
  assert.ok(r.fits);
  assert.ok(Math.abs(r.weights / GiB - 14.96) < 0.05);
  const tokens = r.kvBudget / 131072;
  assert.ok(tokens > 400_000 && tokens < 480_000, `tokens ${tokens}`);
  assert.equal(r.maxConcurrent, Math.floor(r.kvBudget / (131072 * 32768)));
});

test('fit: Llama 3.3 70B BF16 at 8k needs two H100s, at 32k four; tensor parallel splits weights and KV heads', () => {
  const a = preset('llama-3.3-70b');
  assert.equal(gpusNeeded(a, { ...base, params: 70.6, ctx: 8192, gpus: 1 }), 2);
  // two H100s at 90% leave roughly 20-25k tokens of cache, as vLLM reports
  const twoTokens = compute(a, { ...base, params: 70.6, gpus: 2 }).kvBudget / (327680 / 2);
  assert.ok(twoTokens > 18_000 && twoTokens < 28_000, `tokens ${twoTokens}`);
  const one = compute(a, { ...base, params: 70.6, gpus: 1 });
  assert.equal(one.fits, false);
  assert.equal(one.maxConcurrent, 0);
  assert.equal(gpusNeeded(a, { ...base, params: 70.6, gpus: 1 }), 4);
  const two = compute(a, { ...base, params: 70.6, gpus: 2 });
  assert.ok(Math.abs(two.weights - one.weights / 2) < 1);
  assert.equal(two.kvReq, one.kvReq / 2);
  // 16 GPUs but only 8 KV heads: the cache per GPU stops shrinking at 8
  const eight = compute(a, { ...base, params: 70.6, gpus: 8 });
  const sixteen = compute(a, { ...base, params: 70.6, gpus: 16 });
  assert.equal(eight.kvReq, sixteen.kvReq);
});

test('fit: MLA cache is copied to every GPU', () => {
  const a = preset('deepseek-v3');
  const one = compute(a, { ...base, params: 671, bits: 8, gpus: 1 });
  const eight = compute(a, { ...base, params: 671, bits: 8, gpus: 8, gpuMiB: 143771 });
  assert.equal(one.kvReq, eight.kvReq);
  assert.ok(eight.fits); // 671B FP8 on 8× H200
});

test('unified-memory boxes count the GPU share', () => {
  const g = Object.fromEntries(GPUS.map(([id, , mib]) => [id, mib / 1024]));
  assert.equal(g['ai-max-128'], 96);
  assert.equal(g['ai-max-64'], 48);
  assert.ok(g['dgx-spark'] > 115 && g['dgx-spark'] < 128);
  for (const id of ['rtx-3090', 'rtx-4090', 'rtx-5090']) assert.ok(g[id] > 23, id);
});

const SPEC = {
  hardware: { gpu_name: 'RTX 3090', memory_gib_per_gpu: 24, count: 2, server: 'Ollama', usable_fraction: 0.95 },
  workload: { tokens_per_request: 16384, concurrent_requests: 4, kv_cache_dtype: 'q8_0' },
  model: {
    name: 'Qwen3 32B AWQ', params_billion: 32.8, weight_format: 'awq4', bits_per_weight: 4.6,
    config: { model_type: 'qwen3', num_hidden_layers: 64, hidden_size: 5120, num_attention_heads: 64, num_key_value_heads: 8, head_dim: 128, intermediate_size: 25600, vocab_size: 151936, max_position_embeddings: 40960 },
  },
  sources: ['https://huggingface.co/Qwen/Qwen3-32B-AWQ'],
};

test('the AI prompt asks first, then lists every rule, and never changes', () => {
  const p = buildPrompt();
  assert.equal(p, buildPrompt());
  assert.match(p, /YOUR FIRST REPLY: ask me these questions/);
  assert.match(p, /1\. Which GPU or machine/);
  assert.match(p, /7\. Did you change the KV cache precision\?/);
  assert.match(p, /YOUR SECOND REPLY/);
  for (const field of ['hardware.memory_gib_per_gpu', 'hardware.server', 'workload.kv_cache_dtype', 'model.weight_format', 'model.config']) assert.match(p, new RegExp('- ' + field.replace('.', '\\.') + ': '));
  assert.match(p, /ud-q4_k_xl/);
  assert.match(p, /paste its numbered error list/);
  // the empty template is rejected with one line per required field
  const r = checkSpec(p);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map((e) => e.split(':')[0]), ['hardware.memory_gib_per_gpu', 'hardware.count', 'hardware.server', 'workload.tokens_per_request', 'workload.concurrent_requests', 'model.config', 'model.weight_format and model.bits_per_weight']);
});

test('checkSpec reads a reply with prose and a fence around it', () => {
  const r = checkSpec('Here you go:\n```json\n' + JSON.stringify(SPEC) + '\n```\nSources checked.');
  assert.equal(r.ok, true);
  const v = r.value;
  assert.equal(v.gpuName, 'RTX 3090');
  assert.equal(v.gpuGiB, 24);
  assert.equal(v.count, 2);
  assert.equal(v.server, 'llamacpp'); // "Ollama"
  assert.equal(v.util, 0.95);
  assert.equal(v.ctx, 16384);
  assert.equal(v.kv, 'q8_0');
  assert.equal(v.quant, 'awq4');
  assert.equal(v.bits, 4.6);
  assert.equal(v.arch.layers, 64);
  assert.deepEqual(r.notes, []);
});

test('checkSpec fills allowed nulls with stated defaults', () => {
  const spec = structuredClone(SPEC);
  spec.hardware.usable_fraction = null;
  spec.workload.kv_cache_dtype = 'BF16';
  spec.model.params_billion = null;
  spec.model.bits_per_weight = null;
  spec.model.weight_format = 'Q4_K_M';
  const r = checkSpec(JSON.stringify(spec));
  assert.equal(r.ok, true);
  assert.equal(r.value.util, 0.95);
  assert.equal(r.value.kv, 'fp16');
  assert.equal(r.value.quant, 'q4_k_m');
  assert.ok(Math.abs(r.value.params - 32.8) < 0.5);
  assert.deepEqual(r.notes.map((n) => n.split(':')[0]), ['usable share', 'parameters', 'bits per weight']);
});

test('checkSpec rejects deterministically, every problem in field order', () => {
  const spec = structuredClone(SPEC);
  spec.hardware.memory_gib_per_gpu = '24GB';
  spec.hardware.count = 1.5;
  spec.hardware.server = 'triton';
  spec.workload.tokens_per_request = 0;
  spec.model.weight_format = 'Q4_K_X';
  spec.model.config = '{"num_hidden_layers": 64}';
  const text = JSON.stringify(spec);
  const r = checkSpec(text);
  assert.equal(r.ok, false);
  assert.deepEqual(checkSpec(text), r);
  assert.deepEqual(r.errors, [
    'hardware.memory_gib_per_gpu: must be a number, without units. Got "24GB".',
    'hardware.count: must be a whole number. Got 1.5.',
    'hardware.server: must be one of vllm, llamacpp. Got "triton".',
    'workload.tokens_per_request: must be from 1 to 10000000. Got 0.',
    `model.weight_format: must be one of ${QUANTS.map((q) => q[0]).join(', ')}, or null. Got "Q4_K_X".`,
    'model.config: must be the config.json as a JSON object, not text. Got "{\\"num_hidden_layers\\": 64}".',
  ]);
  assert.match(r.report, /^The calculator rejected this JSON \(6 problems\):\n1\. hardware\.memory_gib_per_gpu/);
  assert.match(r.report, /Fix only these and reply with the whole JSON again in one ```json code block\.$/);
});

test('checkSpec explains unreadable replies', () => {
  assert.match(checkSpec('no json here').report, /No JSON object found/);
  assert.match(checkSpec('{ "hardware": { "count": 2, } }').report, /Not valid JSON .*no trailing commas/);
  const ud = structuredClone(SPEC);
  ud.model.weight_format = 'Q4_K_XL';
  assert.match(checkSpec(JSON.stringify(ud)).errors[0], /Got "Q4_K_XL"; did you mean "ud-q4_k_xl"\?$/);
  assert.match(checkSpec('{"hardware": 3, "workload": {}, "model": {}}').errors[0], /^hardware: must be an object with gpu_name, memory_gib_per_gpu/);
  const bad = structuredClone(SPEC);
  bad.model.config = { model_type: 'x' };
  assert.match(checkSpec(JSON.stringify(bad)).errors[0], /^model\.config: Missing num_hidden_layers/);
});

test('matchGpu finds a listed GPU by name and memory', () => {
  assert.equal(matchGpu('RTX 3090', 24)[0], 'rtx-3090');
  assert.equal(matchGpu('NVIDIA GeForce RTX 4090', 24)[0], 'rtx-4090');
  assert.equal(matchGpu('NVIDIA H100 80GB HBM3', 79.6)[0], 'h100');
  assert.equal(matchGpu('DGX Spark', 119.7)[0], 'dgx-spark');
  assert.equal(matchGpu('RTX 3090', 48), null); // a modded 48 GB card keeps its own figure
  assert.equal(matchGpu('RTX 3080', 10), null);
});

test('format and KV cache lists are consistent', () => {
  for (const list of [QUANTS, KV_TYPES]) {
    const ids = list.map((x) => x[0]);
    assert.equal(new Set(ids).size, ids.length, 'unique ids');
    const groups = list.map((x) => x[3]);
    const seen = groups.filter((g, i) => g !== groups[i - 1]);
    assert.equal(new Set(seen).size, seen.length, 'each group is contiguous');
  }
  for (const set of Object.values(GRID_SETS)) for (const [id] of set.cols) assert.ok(QUANTS.some((q) => q[0] === id), id);
  const bits = Object.fromEntries(QUANTS.map((q) => [q[0], q[2]]));
  assert.ok(bits.q8_0 > bits.q6_k && bits.q6_k > bits.q5_k_m && bits.q5_k_m > bits.q4_k_m && bits.q4_k_m > bits.q3_k_m && bits.q3_k_m > bits.q2_k);
  assert.ok(bits.iq4_xs > bits.iq3_xxs && bits.iq3_xxs > bits.iq2_xxs && bits.iq2_xxs > bits.iq1_s);
  assert.ok(bits['ud-q4_k_xl'] >= bits.q4_k_m);
  const kv = Object.fromEntries(KV_TYPES.map((k) => [k[0], k[2]]));
  assert.equal(kv.q8_0, 34 / 32);
  assert.equal(kv.q4_0, 18 / 32);
  assert.ok(kv.q5_1 > kv.q5_0 && kv.q5_0 > kv.q4_1 && kv.q4_1 > kv.q4_0);
});
