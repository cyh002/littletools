// Unit tests for the VRAM lab's engine. Expected figures are worked out by hand from each config.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, parseConfig, estimateParams, kvBytesPerLayerToken, kvPerRequest, compute, gpusNeeded, GPUS } from '../public/js/labs/vram.js';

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
