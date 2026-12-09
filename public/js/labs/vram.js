// VRAM: how much GPU memory a model needs to serve, split into weights, KV cache, activations and
// overhead, and how many concurrent requests fit on a given GPU. Runs entirely in this tab.
import { $, el, status, copyWithFeedback, table } from '../ui.js';

const GiB = 1024 ** 3;

// ---------- reference data ----------

/** Effective bits per weight, including scales and zero points. */
// [id, label, bits per weight, group]. GGUF figures are whole-file rates measured on Llama-class
// models (embeddings and output layer included), so they run a little above the block size.
// Unsloth Dynamic (UD) keeps important layers at higher precision and varies per model: the
// figures here are typical, and the checkpoint's own file size × 8 ÷ parameters beats them.
export const QUANTS = [
  ['bf16', 'BF16 / FP16', 16, 'Full precision'],
  ['fp32', 'FP32', 32, 'Full precision'],
  ['fp8', 'FP8 (W8A8, native FP8)', 8, 'vLLM / SGLang'],
  ['int8', 'INT8 (W8A8, bitsandbytes 8-bit)', 8, 'vLLM / SGLang'],
  ['awq4', 'AWQ / GPTQ 4-bit, group size 128', 4.25, 'vLLM / SGLang'],
  ['nf4', 'bitsandbytes NF4 (double quant)', 4.13, 'vLLM / SGLang'],
  ['mxfp4', 'MXFP4 (gpt-oss experts)', 4.25, 'vLLM / SGLang'],
  ['nvfp4', 'NVFP4', 4.5, 'vLLM / SGLang'],
  ['q8_0', 'GGUF Q8_0', 8.5, 'GGUF K-quants'],
  ['q6_k', 'GGUF Q6_K', 6.56, 'GGUF K-quants'],
  ['q5_k_m', 'GGUF Q5_K_M', 5.69, 'GGUF K-quants'],
  ['q5_k_s', 'GGUF Q5_K_S', 5.54, 'GGUF K-quants'],
  ['q4_k_m', 'GGUF Q4_K_M', 4.85, 'GGUF K-quants'],
  ['q4_k_s', 'GGUF Q4_K_S', 4.58, 'GGUF K-quants'],
  ['q3_k_l', 'GGUF Q3_K_L', 4.27, 'GGUF K-quants'],
  ['q3_k_m', 'GGUF Q3_K_M', 3.91, 'GGUF K-quants'],
  ['q3_k_s', 'GGUF Q3_K_S', 3.5, 'GGUF K-quants'],
  ['q2_k', 'GGUF Q2_K', 3.0, 'GGUF K-quants'],
  ['q5_1', 'GGUF Q5_1', 6.0, 'GGUF legacy'],
  ['q5_0', 'GGUF Q5_0', 5.5, 'GGUF legacy'],
  ['q4_1', 'GGUF Q4_1', 5.0, 'GGUF legacy'],
  ['q4_0', 'GGUF Q4_0', 4.5, 'GGUF legacy'],
  ['iq4_nl', 'GGUF IQ4_NL', 4.5, 'GGUF I-quants'],
  ['iq4_xs', 'GGUF IQ4_XS', 4.25, 'GGUF I-quants'],
  ['iq3_m', 'GGUF IQ3_M', 3.66, 'GGUF I-quants'],
  ['iq3_s', 'GGUF IQ3_S', 3.44, 'GGUF I-quants'],
  ['iq3_xs', 'GGUF IQ3_XS', 3.3, 'GGUF I-quants'],
  ['iq3_xxs', 'GGUF IQ3_XXS', 3.06, 'GGUF I-quants'],
  ['iq2_m', 'GGUF IQ2_M', 2.7, 'GGUF I-quants'],
  ['iq2_s', 'GGUF IQ2_S', 2.5, 'GGUF I-quants'],
  ['iq2_xs', 'GGUF IQ2_XS', 2.31, 'GGUF I-quants'],
  ['iq2_xxs', 'GGUF IQ2_XXS', 2.06, 'GGUF I-quants'],
  ['iq1_m', 'GGUF IQ1_M', 1.75, 'GGUF I-quants'],
  ['iq1_s', 'GGUF IQ1_S', 1.56, 'GGUF I-quants'],
  ['ud-q5_k_xl', 'Unsloth UD-Q5_K_XL (typical)', 5.7, 'Unsloth Dynamic (UD)'],
  ['ud-q4_k_xl', 'Unsloth UD-Q4_K_XL (typical)', 4.9, 'Unsloth Dynamic (UD)'],
  ['ud-q3_k_xl', 'Unsloth UD-Q3_K_XL (typical)', 4.0, 'Unsloth Dynamic (UD)'],
  ['ud-q2_k_xl', 'Unsloth UD-Q2_K_XL (typical)', 3.1, 'Unsloth Dynamic (UD)'],
  ['ud-iq2_xxs', 'Unsloth UD-IQ2_XXS (typical)', 2.2, 'Unsloth Dynamic (UD)'],
  ['ud-iq1_s', 'Unsloth UD-IQ1_S (typical)', 1.6, 'Unsloth Dynamic (UD)'],
];

/** Bytes per cached key or value element. */
// [id, label, bytes per element, group]. llama.cpp block types store a scale per 32 values.
export const KV_TYPES = [
  ['fp16', 'FP16 / BF16 (default)', 2, 'Any server'],
  ['fp32', 'FP32', 4, 'Any server'],
  ['fp8', 'FP8 (vLLM / SGLang: --kv-cache-dtype fp8)', 1, 'vLLM / SGLang'],
  ['q8_0', 'q8_0', 34 / 32, 'llama.cpp (--cache-type-k / -v)'],
  ['q5_1', 'q5_1', 24 / 32, 'llama.cpp (--cache-type-k / -v)'],
  ['q5_0', 'q5_0', 22 / 32, 'llama.cpp (--cache-type-k / -v)'],
  ['q4_1', 'q4_1', 20 / 32, 'llama.cpp (--cache-type-k / -v)'],
  ['iq4_nl', 'iq4_nl', 18 / 32, 'llama.cpp (--cache-type-k / -v)'],
  ['q4_0', 'q4_0', 18 / 32, 'llama.cpp (--cache-type-k / -v)'],
];

/** Total memory as nvidia-smi / rocm-smi report it, in MiB (approximate). */
export const GPUS = [
  ['h100', 'H100 80GB', 81559],
  ['h200', 'H200 141GB', 143771],
  ['b200', 'B200 180GB', 183359],
  ['a100-80', 'A100 80GB', 81920],
  ['a100-40', 'A100 40GB', 40960],
  ['l40s', 'L40S 48GB', 46068],
  ['l4', 'L4 24GB', 23034],
  ['a10g', 'A10G 24GB', 23028],
  ['rtx-pro-6000', 'RTX PRO 6000 Blackwell 96GB', 97887],
  ['rtx-6000-ada', 'RTX 6000 Ada 48GB', 49140],
  ['rtx-5090', 'RTX 5090 32GB', 32607],
  ['rtx-4090', 'RTX 4090 24GB', 24564],
  ['rtx-3090', 'RTX 3090 24GB', 24576],
  ['mi300x', 'MI300X 192GB', 196592],
  // Unified-memory boxes: the share the GPU can actually address, not the RAM on the box.
  ['dgx-spark', 'DGX Spark (Digits), 128 GB unified', 119.7 * 1024],
  ['ai-max-128', 'Ryzen AI Max+ 395, 128 GB (96 GB to GPU)', 96 * 1024],
  ['ai-max-64', 'Ryzen AI Max+ 395, 64 GB (48 GB to GPU)', 48 * 1024],
  ['mac-64', 'Mac, 64 GB unified (≈75% for GPU)', 64 * 1024 * 0.75],
  ['mac-128', 'Mac, 128 GB unified (≈75% for GPU)', 128 * 1024 * 0.75],
  ['mac-512', 'Mac, 512 GB unified (≈75% for GPU)', 512 * 1024 * 0.75],
  ['custom', 'Custom…', 0],
];

const RUNTIMES = {
  vllm: { label: 'vLLM / SGLang', util: 90, batchTokens: 8192, maxSeqs: 256, overhead: [0.6, 1.2, 2.5] },
  llamacpp: { label: 'llama.cpp / Ollama', util: 95, batchTokens: 512, maxSeqs: 1, overhead: [0.25, 0.5, 1] },
};

// Architecture numbers from each model's config.json. Params are the published totals. An optional
// last entry is effective bits per weight for checkpoints that mix precisions (from published file size).
export const PRESETS = [
  ['llama-3.1-8b', 'Llama 3.1 8B', 8.03, 'bf16', { model_type: 'llama', num_hidden_layers: 32, hidden_size: 4096, num_attention_heads: 32, num_key_value_heads: 8, intermediate_size: 14336, vocab_size: 128256, max_position_embeddings: 131072 }],
  ['llama-3.3-70b', 'Llama 3.3 70B', 70.6, 'bf16', { model_type: 'llama', num_hidden_layers: 80, hidden_size: 8192, num_attention_heads: 64, num_key_value_heads: 8, intermediate_size: 28672, vocab_size: 128256, max_position_embeddings: 131072 }],
  ['llama-3.1-405b', 'Llama 3.1 405B', 405.9, 'fp8', { model_type: 'llama', num_hidden_layers: 126, hidden_size: 16384, num_attention_heads: 128, num_key_value_heads: 8, intermediate_size: 53248, vocab_size: 128256, max_position_embeddings: 131072 }],
  ['qwen3-8b', 'Qwen3 8B', 8.19, 'bf16', { model_type: 'qwen3', num_hidden_layers: 36, hidden_size: 4096, num_attention_heads: 32, num_key_value_heads: 8, head_dim: 128, intermediate_size: 12288, vocab_size: 151936, max_position_embeddings: 40960 }],
  ['qwen3-32b', 'Qwen3 32B', 32.8, 'bf16', { model_type: 'qwen3', num_hidden_layers: 64, hidden_size: 5120, num_attention_heads: 64, num_key_value_heads: 8, head_dim: 128, intermediate_size: 25600, vocab_size: 151936, max_position_embeddings: 40960 }],
  ['qwen3-30b-a3b', 'Qwen3 30B-A3B (MoE)', 30.5, 'bf16', { model_type: 'qwen3_moe', num_hidden_layers: 48, hidden_size: 2048, num_attention_heads: 32, num_key_value_heads: 4, head_dim: 128, intermediate_size: 6144, moe_intermediate_size: 768, num_experts: 128, num_experts_per_tok: 8, vocab_size: 151936, max_position_embeddings: 40960 }],
  ['qwen3-235b-a22b', 'Qwen3 235B-A22B (MoE)', 235.1, 'fp8', { model_type: 'qwen3_moe', num_hidden_layers: 94, hidden_size: 4096, num_attention_heads: 64, num_key_value_heads: 4, head_dim: 128, intermediate_size: 12288, moe_intermediate_size: 1536, num_experts: 128, num_experts_per_tok: 8, vocab_size: 151936, max_position_embeddings: 40960 }],
  ['gemma-3-12b', 'Gemma 3 12B', 12.2, 'bf16', { model_type: 'gemma3_text', num_hidden_layers: 48, hidden_size: 3840, num_attention_heads: 16, num_key_value_heads: 8, head_dim: 256, intermediate_size: 15360, vocab_size: 262208, sliding_window: 1024, sliding_window_pattern: 6, tie_word_embeddings: true, max_position_embeddings: 131072 }],
  ['gemma-3-27b', 'Gemma 3 27B', 27.4, 'bf16', { model_type: 'gemma3_text', num_hidden_layers: 62, hidden_size: 5376, num_attention_heads: 32, num_key_value_heads: 16, head_dim: 128, intermediate_size: 21504, vocab_size: 262208, sliding_window: 1024, sliding_window_pattern: 6, tie_word_embeddings: true, max_position_embeddings: 131072 }],
  ['mistral-small-24b', 'Mistral Small 3.2 24B', 24.0, 'bf16', { model_type: 'mistral', num_hidden_layers: 40, hidden_size: 5120, num_attention_heads: 32, num_key_value_heads: 8, head_dim: 128, intermediate_size: 32768, vocab_size: 131072, sliding_window: null, max_position_embeddings: 131072 }],
  ['mixtral-8x7b', 'Mixtral 8x7B (MoE)', 46.7, 'bf16', { model_type: 'mixtral', num_hidden_layers: 32, hidden_size: 4096, num_attention_heads: 32, num_key_value_heads: 8, intermediate_size: 14336, num_local_experts: 8, num_experts_per_tok: 2, vocab_size: 32000, max_position_embeddings: 32768 }],
  ['phi-4', 'Phi-4 14B', 14.7, 'bf16', { model_type: 'phi3', num_hidden_layers: 40, hidden_size: 5120, num_attention_heads: 40, num_key_value_heads: 10, intermediate_size: 17920, vocab_size: 100352, max_position_embeddings: 16384 }],
  ['gpt-oss-20b', 'gpt-oss-20b (MoE)', 20.9, 'mxfp4', { model_type: 'gpt_oss', num_hidden_layers: 24, hidden_size: 2880, num_attention_heads: 64, num_key_value_heads: 8, head_dim: 64, intermediate_size: 2880, num_local_experts: 32, num_experts_per_tok: 4, vocab_size: 201088, sliding_window: 128, layer_types: Array.from({ length: 24 }, (_, i) => (i % 2 ? 'full_attention' : 'sliding_attention')), max_position_embeddings: 131072 }, 5.3],
  ['gpt-oss-120b', 'gpt-oss-120b (MoE)', 116.8, 'mxfp4', { model_type: 'gpt_oss', num_hidden_layers: 36, hidden_size: 2880, num_attention_heads: 64, num_key_value_heads: 8, head_dim: 64, intermediate_size: 2880, num_local_experts: 128, num_experts_per_tok: 4, vocab_size: 201088, sliding_window: 128, layer_types: Array.from({ length: 36 }, (_, i) => (i % 2 ? 'full_attention' : 'sliding_attention')), max_position_embeddings: 131072 }, 4.45],
  ['deepseek-v3', 'DeepSeek V3 / R1 671B (MoE, MLA)', 671, 'fp8', { model_type: 'deepseek_v3', num_hidden_layers: 61, hidden_size: 7168, num_attention_heads: 128, num_key_value_heads: 128, q_lora_rank: 1536, kv_lora_rank: 512, qk_rope_head_dim: 64, qk_nope_head_dim: 128, v_head_dim: 128, intermediate_size: 18432, moe_intermediate_size: 2048, n_routed_experts: 256, n_shared_experts: 1, num_experts_per_tok: 8, first_k_dense_replace: 3, vocab_size: 129280, max_position_embeddings: 163840 }],
];

// ---------- architecture ----------

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Read a Hugging Face config.json (or the text part of a multimodal one) into the numbers we need. */
export function parseConfig(json) {
  const root = typeof json === 'string' ? JSON.parse(json) : json;
  const c = root.text_config || root.llm_config || root.language_config || root;
  const layers = num(c.num_hidden_layers) ?? num(c.n_layer) ?? num(c.num_layers);
  const hidden = num(c.hidden_size) ?? num(c.n_embd) ?? num(c.d_model);
  const heads = num(c.num_attention_heads) ?? num(c.n_head);
  if (!layers || !hidden || !heads) throw Error('Missing num_hidden_layers, hidden_size or num_attention_heads');
  const kvHeads = num(c.num_key_value_heads) ?? (c.multi_query ? 1 : heads);
  const headDim = num(c.head_dim) ?? hidden / heads;
  const type = String(c.model_type || root.model_type || '');
  const notes = [];

  const mla = num(c.kv_lora_rank) ? {
    rank: c.kv_lora_rank, rope: num(c.qk_rope_head_dim) ?? 64, nope: num(c.qk_nope_head_dim) ?? 128,
    v: num(c.v_head_dim) ?? 128, qRank: num(c.q_lora_rank) ?? 0,
  } : null;

  // Which layers keep a full cache, a sliding window, or a fixed-size state.
  const window = num(c.sliding_window) ?? num(c.attention_window_size);
  let kinds;
  if (Array.isArray(c.layer_types) && c.layer_types.length) {
    kinds = c.layer_types.map((t) => (/linear|mamba|ssm|recurrent/i.test(t) ? 'linear' : /sliding|local|chunk/i.test(t) && window ? 'sliding' : 'full'));
  } else if (window && num(c.sliding_window_pattern)) {
    const p = c.sliding_window_pattern; // every p-th layer is global
    kinds = Array.from({ length: layers }, (_, i) => ((i + 1) % p === 0 ? 'full' : 'sliding'));
  } else if (window && /^gemma2/.test(type)) {
    kinds = Array.from({ length: layers }, (_, i) => (i % 2 === 0 ? 'sliding' : 'full'));
  } else if (window && /^(mistral|mixtral)$/.test(type) && c.use_sliding_window !== false) {
    kinds = Array(layers).fill('sliding');
  } else {
    kinds = Array(layers).fill('full');
  }
  if (c.hybrid_override_pattern) notes.push('Hybrid Mamba layers (hybrid_override_pattern) are not modelled; every layer is counted as attention, which overstates the KV cache.');

  const experts = num(c.num_local_experts) ?? num(c.num_experts) ?? num(c.n_routed_experts) ?? 0;
  const moe = experts > 1 ? {
    experts,
    topK: num(c.num_experts_per_tok) ?? num(c.moe_topk) ?? 2,
    inter: num(c.moe_intermediate_size) ?? num(c.intermediate_size),
    shared: (num(c.n_shared_experts) ?? 0) * (num(c.moe_intermediate_size) ?? 0) + (num(c.shared_expert_intermediate_size) ?? 0),
    denseLayers: num(c.first_k_dense_replace) ?? 0,
  } : null;

  const linear = num(c.linear_num_value_heads) ? {
    stateBytes: c.linear_num_value_heads * (num(c.linear_key_head_dim) ?? 128) * (num(c.linear_value_head_dim) ?? 128) * 4,
  } : null;

  const tie = c.tie_word_embeddings ?? root.tie_word_embeddings ?? /^gemma/.test(type);
  const quant = root.quantization_config || c.quantization_config;
  if (quant) notes.push(`This config is already quantized (${quant.quant_method || 'unknown method'}${quant.bits ? ', ' + quant.bits + '-bit' : ''}). Pick the matching weight format.`);

  return {
    type, layers, hidden, heads, kvHeads, headDim, mla, kinds, window: window ?? null, moe, linear,
    inter: num(c.intermediate_size) ?? 4 * hidden, vocab: num(c.vocab_size) ?? 32000, tie: Boolean(tie),
    maxContext: num(c.max_position_embeddings) ?? null, notes,
  };
}

/** Parameter count worked out from the architecture: total, and active per token for MoE. */
export function estimateParams(a) {
  let attn;
  if (a.mla) {
    const m = a.mla;
    const q = m.qRank ? a.hidden * m.qRank + m.qRank * a.heads * (m.nope + m.rope) : a.hidden * a.heads * (m.nope + m.rope);
    attn = q + a.hidden * (m.rank + m.rope) + m.rank * a.heads * (m.nope + m.v) + a.heads * m.v * a.hidden;
  } else {
    attn = 2 * a.hidden * a.heads * a.headDim + 2 * a.hidden * a.kvHeads * a.headDim;
  }
  const dense = 3 * a.hidden * a.inter;
  let total = a.vocab * a.hidden * (a.tie ? 1 : 2);
  let active = total;
  for (let i = 0; i < a.layers; i++) {
    total += attn;
    active += attn;
    if (a.moe && i >= a.moe.denseLayers) {
      const expert = 3 * a.hidden * a.moe.inter;
      const shared = 3 * a.hidden * a.moe.shared + a.hidden * a.moe.experts;
      total += a.moe.experts * expert + shared;
      active += a.moe.topK * expert + shared;
    } else {
      total += dense;
      active += dense;
    }
  }
  return { total, active };
}

/** KV cache bytes per token per layer, for the whole model (before any tensor-parallel split). */
export function kvBytesPerLayerToken(a, kvBytes) {
  return a.mla ? (a.mla.rank + a.mla.rope) * kvBytes : 2 * a.kvHeads * a.headDim * kvBytes;
}

/** KV cache for one request of `ctx` tokens, for the whole model. */
export function kvPerRequest(a, ctx, kvBytes) {
  const perLayer = kvBytesPerLayerToken(a, kvBytes);
  let bytes = 0;
  for (const k of a.kinds) {
    if (k === 'full') bytes += perLayer * ctx;
    else if (k === 'sliding') bytes += perLayer * Math.min(ctx, a.window);
    else if (a.linear) bytes += a.linear.stateBytes;
  }
  return bytes;
}

/** Fraction of the KV cache each GPU holds under tensor parallelism. */
function kvShare(a, tp) {
  if (a.mla) return 1; // the compressed latent cache is replicated on every GPU
  return Math.ceil(a.kvHeads / tp) / a.kvHeads; // heads split across GPUs; replicated once tp > kv heads
}

/**
 * Work out memory per GPU.
 * opts: { params (billions), bits, kvBytes, ctx, concurrency, gpuMiB, gpus, util (0-1), runtime }
 */
export function compute(a, opts) {
  const rt = RUNTIMES[opts.runtime] || RUNTIMES.vllm;
  const tp = Math.max(1, opts.gpus);
  const weights = (opts.params * 1e9 * opts.bits) / 8 / tp;
  const share = kvShare(a, tp);
  const kvReq = kvPerRequest(a, opts.ctx, opts.kvBytes) * share;
  const kvToken = a.kinds.filter((k) => k === 'full').length * kvBytesPerLayerToken(a, opts.kvBytes) * share;

  // Peak activations while the server runs a batch of tokens: hidden states, attention and
  // MLP intermediates, plus logits for the sampled rows. An estimate, shown as a range.
  const interEff = a.moe ? a.moe.inter * a.moe.topK + a.moe.shared : a.inter;
  const tokens = Math.min(rt.batchTokens, Math.max(opts.ctx, 1) * Math.max(opts.concurrency, 1));
  const act = tokens * (4 * a.hidden + (3 * interEff) / tp) * 2 + Math.min(rt.maxSeqs, Math.max(opts.concurrency, 1)) * a.vocab * 4;
  const activations = [act * 0.5, act, act * 2];
  const overhead = rt.overhead.map((g) => g * GiB);

  const capacity = opts.gpuMiB * 1024 * 1024;
  const usable = capacity * opts.util;
  const fixed = weights + activations[1] + overhead[1];
  const kv = kvReq * opts.concurrency;
  const needed = fixed + kv;
  const kvBudget = usable - fixed;
  const maxConcurrent = kvReq > 0 && kvBudget > 0 ? Math.floor(kvBudget / kvReq) : 0;

  // Longest single request that fits, capped at the model's own limit.
  let maxCtx = 0;
  if (kvBudget > 0) {
    let lo = 0;
    let hi = 1 << 24;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (kvPerRequest(a, mid, opts.kvBytes) * share <= kvBudget) lo = mid; else hi = mid - 1;
    }
    maxCtx = lo;
  }
  return {
    tp, weights, kvReq, kvToken, kv, activations, overhead, capacity, usable, needed,
    low: weights + kv + activations[0] + overhead[0], high: weights + kv + activations[2] + overhead[2],
    fits: needed <= usable, kvBudget, maxConcurrent, maxCtx,
  };
}

/** Smallest power-of-two GPU count (up to 64) that fits, or null. */
export function gpusNeeded(a, opts) {
  for (let g = 1; g <= 64; g *= 2) if (compute(a, { ...opts, gpus: g }).fits) return g;
  return null;
}

// ---------- formatting ----------

export const gib = (bytes) => (bytes / GiB >= 100 ? (bytes / GiB).toFixed(0) : (bytes / GiB).toFixed(1)) + ' GiB';
const size = (bytes) => (bytes >= GiB ? gib(bytes) : bytes >= 1024 ** 2 ? (bytes / 1024 ** 2).toFixed(1) + ' MiB' : (bytes / 1024).toFixed(1) + ' KiB');
// Context sizes are usually powers of two: 32,768 reads as 32k, 131,072 as 128k.
const tokensFmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1024 && n % 1024 === 0 ? n / 1024 + 'k' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n));
const intFmt = (n) => new Intl.NumberFormat('en-US').format(n);

// ---------- page ----------

// ---------- AI-filled spec: a prompt out, JSON back in ----------

const SERVERS = { sglang: 'vllm', tensorrt: 'vllm', 'tensorrt-llm': 'vllm', trtllm: 'vllm', 'llama.cpp': 'llamacpp', 'llama-cpp': 'llamacpp', ollama: 'llamacpp', 'lm studio': 'llamacpp', lmstudio: 'llamacpp' };

/**
 * Every field the AI fills in, in the order it is checked. The prompt's rules and the checker both
 * come from this table, so what the prompt asks for is exactly what the checker accepts.
 * [path, rule, what to tell the AI]
 */
const FIELDS = [
  ['hardware.gpu_name', { type: 'text', optional: true }, 'the GPU or machine name as text, or null'],
  ['hardware.memory_gib_per_gpu', { type: 'number', min: 1, max: 2048 }, 'the memory one GPU can actually use, in GiB, a number from 1 to 2048. For unified memory (Apple silicon, DGX Spark, Ryzen AI Max) give the share the GPU can address, not the total RAM'],
  ['hardware.count', { type: 'number', int: true, min: 1, max: 64 }, 'how many GPUs or machines, a whole number from 1 to 64'],
  ['hardware.server', { type: 'enum', values: ['vllm', 'llamacpp'], aliases: SERVERS }, '"vllm" (also for SGLang and TensorRT-LLM) or "llamacpp" (also for Ollama and LM Studio)'],
  ['hardware.usable_fraction', { type: 'number', min: 0.1, max: 1, percent: true, optional: true }, "the share of GPU memory the server may use, from 0.1 to 1, or null for the server's default (vLLM 0.9, llama.cpp 0.95)"],
  ['workload.tokens_per_request', { type: 'number', int: true, min: 1, max: 10000000 }, 'prompt plus answer tokens for one request, a whole number'],
  ['workload.concurrent_requests', { type: 'number', int: true, min: 1, max: 100000 }, 'how many requests are served at the same time, a whole number'],
  ['workload.kv_cache_dtype', { type: 'enum', values: KV_TYPES.map((k) => k[0]), aliases: { bf16: 'fp16', f16: 'fp16', float16: 'fp16', auto: 'fp16', f32: 'fp32', float32: 'fp32', fp8_e4m3: 'fp8', fp8_e5m2: 'fp8' }, optional: true }, `one of ${KV_TYPES.map((k) => k[0]).join(', ')}, or null for the default fp16`],
  ['model.name', { type: 'text', optional: true }, 'the model and checkpoint as text, for example "Qwen3 32B Q4_K_M"'],
  ['model.params_billion', { type: 'number', min: 0.01, max: 5000, optional: true }, 'the published total parameter count of the text model, in billions, or null to estimate it from the config'],
  ['model.weight_format', { type: 'enum', values: QUANTS.map((q) => q[0]), aliases: { fp16: 'bf16', f16: 'bf16', awq: 'awq4', gptq: 'awq4' }, optional: true }, `one of ${QUANTS.map((q) => q[0]).join(', ')}, or null`],
  ['model.bits_per_weight', { type: 'number', min: 1, max: 32, optional: true }, "the effective bits per weight of that exact checkpoint: its file size in bytes × 8 ÷ parameters, from 1 to 32, or null to use the weight format's typical figure. weight_format and bits_per_weight can't both be null"],
  ['model.config', { type: 'config' }, "the model's config.json from its Hugging Face repo, as a JSON object, unchanged. For a multimodal model its text_config is enough. It must include num_hidden_layers, hidden_size and num_attention_heads, and should include model_type, num_key_value_heads, head_dim, intermediate_size, vocab_size, max_position_embeddings, plus any sliding_window or layer_types, mixture-of-experts fields (num_experts or num_local_experts, num_experts_per_tok, moe_intermediate_size) and compressed-attention fields (kv_lora_rank, qk_rope_head_dim)"],
];

const TEMPLATE = {
  hardware: { gpu_name: null, memory_gib_per_gpu: null, count: null, server: null, usable_fraction: null },
  workload: { tokens_per_request: null, concurrent_requests: null, kv_cache_dtype: null },
  model: { name: null, params_billion: null, weight_format: null, bits_per_weight: null, config: null },
  sources: [],
};

const QUESTIONS = [
  ['Which GPU or machine (a Mac, DGX Spark, Ryzen AI Max…), and how much memory does it have?', 'for example RTX 4090, 24 GB'],
  ['How many of them?', '1'],
  ['Which model, and which exact checkpoint or quantization (the Hugging Face repo or GGUF file)?', 'for example Qwen3 32B, Q4_K_M GGUF'],
  ['Which server: vLLM, SGLang, llama.cpp, Ollama or LM Studio?', 'Ollama'],
  ['How many tokens per request, prompt plus answer?', '8192'],
  ['How many requests at the same time?', '1'],
  ['Did you change the KV cache precision?', 'no, server default'],
];

/** The prompt to paste into an AI. The same every time: the AI asks first, then fills in the template. */
export function buildPrompt() {
  return `You're helping me work out how much GPU memory it takes to serve an LLM, using a calculator that reads JSON. We'll do it in two replies.

YOUR FIRST REPLY: ask me these questions as one numbered list, each with the suggested answer in brackets, so I can reply "defaults" or just correct a few. Don't look anything up and don't write any JSON yet.
${QUESTIONS.map(([q, a], i) => `${i + 1}. ${q} [${a}]`).join('\n')}

YOUR SECOND REPLY, after I answer: if any answer is unclear (for example a model with several quantized checkpoints, or a GPU sold with different memory sizes), ask about just that. Otherwise look up the model's config.json on Hugging Face, the checkpoint's file size and the GPU's usable memory, and reply with only the JSON below filled in, in one \`\`\`json code block, with no comments.

The calculator rejects anything that breaks these rules:
${FIELDS.map(([path, , text]) => `- ${path}: ${text}.`).join('\n')}
- sources: the pages you used, as a list of URLs.
- Use null only where a rule allows it, and only for something neither of us could confirm. Don't guess.

If the calculator rejects the JSON, I'll paste its numbered error list. Fix only the fields it names and send the whole JSON again.

\`\`\`json
${JSON.stringify(TEMPLATE, null, 2)}
\`\`\``;
}

const shown = (v) => { const t = JSON.stringify(v); return t === undefined ? 'nothing' : t.length > 48 ? t.slice(0, 45) + '…' : t; };

/**
 * Checks the AI's reply against FIELDS in a fixed order. Deterministic: the same text always gives
 * the same result. Returns { ok: true, value, notes } or { ok: false, errors, report }, where the
 * report is written to be pasted straight back to the AI.
 */
export function checkSpec(text) {
  const t = String(text || '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  const reject = (errors, head) => ({
    ok: false,
    errors,
    report: `${head}\n${errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}\nFix only these and reply with the whole JSON again in one \`\`\`json code block.`,
  });
  if (start < 0 || end < start) return reject(['No JSON object found. Reply with the JSON object, starting with { and ending with }.'], 'The calculator could not read your reply:');
  let root;
  try { root = JSON.parse(t.slice(start, end + 1)); } catch (err) {
    return reject([`Not valid JSON (${err.message}). Use double quotes, no comments and no trailing commas.`], 'The calculator could not read your reply:');
  }
  if (!root || typeof root !== 'object' || Array.isArray(root)) return reject(['The top level must be one JSON object with hardware, workload and model.'], 'The calculator could not read your reply:');

  const errors = [];
  const got = {};
  for (const section of ['hardware', 'workload', 'model']) {
    const v = root[section];
    if (!v || typeof v !== 'object' || Array.isArray(v)) errors.push(`${section}: must be an object with ${Object.keys(TEMPLATE[section]).join(', ')}. Got ${shown(v)}.`);
  }
  for (const [path, rule, text] of FIELDS) {
    const [section, key] = path.split('.');
    const parent = root[section];
    if (!parent || typeof parent !== 'object' || Array.isArray(parent)) continue; // already reported
    let v = parent[key];
    if (v === undefined || v === null) {
      if (!rule.optional) errors.push(`${path}: required, can't be null. It is ${text}.`);
      got[path] = null;
      continue;
    }
    if (rule.type === 'text') {
      if (typeof v !== 'string') { errors.push(`${path}: must be text or null. Got ${shown(v)}.`); continue; }
      got[path] = v.trim() || null;
    } else if (rule.type === 'number') {
      if (typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v)) v = Number(v);
      if (typeof v !== 'number' || !Number.isFinite(v)) { errors.push(`${path}: must be a number, without units. Got ${shown(parent[key])}.`); continue; }
      if (rule.percent && v > 1 && v <= 100) v /= 100;
      if (rule.int && !Number.isInteger(v)) { errors.push(`${path}: must be a whole number. Got ${shown(parent[key])}.`); continue; }
      if (v < rule.min || v > rule.max) { errors.push(`${path}: must be from ${rule.min} to ${rule.max}. Got ${shown(parent[key])}.`); continue; }
      got[path] = v;
    } else if (rule.type === 'enum') {
      const k = typeof v === 'string' ? v.trim().toLowerCase() : '';
      const id = rule.values.includes(k) ? k : rule.aliases[k];
      if (!id) {
        // Same letters once prefixes and punctuation are dropped: "Q4_K_XL" → ud-q4_k_xl.
        const bare = (x) => x.replace(/^(ud|gguf|unsloth)[-_ ]?/, '').replace(/[^a-z0-9]/g, '');
        const near = k && rule.values.find((x) => bare(x) === bare(k));
        errors.push(`${path}: must be one of ${rule.values.join(', ')}${rule.optional ? ', or null' : ''}. Got ${shown(v)}${near ? `; did you mean "${near}"?` : '.'}`);
        continue;
      }
      got[path] = id;
    } else if (rule.type === 'config') {
      if (typeof v !== 'object' || Array.isArray(v)) { errors.push(`${path}: must be the config.json as a JSON object, not text. Got ${shown(v)}.`); continue; }
      try { got.arch = parseConfig(v); got[path] = v; } catch (err) { errors.push(`${path}: ${err.message}.`); }
    }
  }
  if (got['model.weight_format'] === null && got['model.bits_per_weight'] === null) errors.push("model.weight_format and model.bits_per_weight: give at least one. bits_per_weight is the checkpoint's file size in bytes × 8 ÷ parameters.");
  if (root.sources !== undefined && root.sources !== null && !Array.isArray(root.sources)) errors.push(`sources: must be a list of URLs. Got ${shown(root.sources)}.`);
  if (errors.length) return reject(errors, `The calculator rejected this JSON (${errors.length} ${errors.length === 1 ? 'problem' : 'problems'}):`);

  const value = {
    gpuName: got['hardware.gpu_name'],
    gpuGiB: got['hardware.memory_gib_per_gpu'],
    count: got['hardware.count'],
    server: got['hardware.server'],
    util: got['hardware.usable_fraction'] ?? RUNTIMES[got['hardware.server']].util / 100,
    ctx: got['workload.tokens_per_request'],
    concurrency: got['workload.concurrent_requests'],
    kv: got['workload.kv_cache_dtype'] ?? 'fp16',
    modelName: got['model.name'] || 'model from JSON',
    params: got['model.params_billion'] ?? Math.round(estimateParams(got.arch).total / 1e7) / 100,
    quant: got['model.weight_format'],
    bits: got['model.bits_per_weight'],
    arch: got.arch,
    config: got['model.config'],
    sources: Array.isArray(root.sources) ? root.sources.filter((x) => typeof x === 'string') : [],
  };
  const notes = [];
  if (got['hardware.usable_fraction'] === null) notes.push(`usable share: the server's default, ${Math.round(value.util * 100)}%`);
  if (got['workload.kv_cache_dtype'] === null) notes.push('KV cache: the default, fp16');
  if (got['model.params_billion'] === null) notes.push(`parameters: estimated from the config, ${value.params}B`);
  if (value.bits === null) { const q = QUANTS.find((x) => x[0] === value.quant); notes.push(`bits per weight: ${q[1].replace(/^GGUF |^Unsloth /, '').split(/ \(|,/)[0]}'s typical ${q[2]}`); }
  return { ok: true, value, notes };
}

let arch = null;
let archSource = '';
let archConfig = null; // the raw config.json behind `arch`
let customGpuName = '';

function grouped(select, list, label) {
  let group = null;
  for (const item of list) {
    if (!group || group.label !== item[3]) {
      group = document.createElement('optgroup');
      group.label = item[3];
      select.append(group);
    }
    group.append(option(item[0], label(item)));
  }
}

function option(value, label) {
  const o = el('option', label);
  o.value = value;
  return o;
}

function loadPreset(id) {
  const p = PRESETS.find((x) => x[0] === id);
  arch = parseConfig(p[4]);
  archConfig = p[4];
  archSource = p[1];
  $('vr-params').value = String(p[2]);
  $('vr-quant').value = p[3];
  $('vr-bits').value = p[5] ? String(p[5]) : '';
  status('vr-config-status', '');
}

function applyConfig() {
  try {
    arch = parseConfig($('vr-config').value);
    archConfig = JSON.parse($('vr-config').value);
    archSource = 'pasted config.json';
    $('vr-params').value = (estimateParams(arch).total / 1e9).toFixed(2);
    $('vr-preset').value = '';
    status('vr-config-status', `Read ${arch.layers} layers. Parameters estimated from the architecture; replace with the published figure if you have it.`);
    render();
  } catch (err) {
    status('vr-config-status', 'Could not read that config: ' + err.message, true);
  }
}

function readOpts() {
  const quant = QUANTS.find((q) => q[0] === $('vr-quant').value);
  const gpu = GPUS.find((g) => g[0] === $('vr-gpu').value);
  $('vr-custom-wrap').hidden = gpu[0] !== 'custom';
  const gpuMiB = gpu[0] === 'custom' ? Number($('vr-custom-gb').value) * 1024 : gpu[2];
  return {
    params: Number($('vr-params').value),
    bits: $('vr-bits').value ? Number($('vr-bits').value) : quant[2],
    kvBytes: KV_TYPES.find((k) => k[0] === $('vr-kv').value)[2],
    ctx: Math.round(Number($('vr-ctx').value)),
    concurrency: Math.round(Number($('vr-conc').value)),
    gpuMiB,
    gpuLabel: gpu[0] === 'custom' ? (customGpuName ? `${customGpuName} (${$('vr-custom-gb').value} GiB)` : `${$('vr-custom-gb').value} GiB GPU`) : gpu[1],
    gpus: Number($('vr-gpus').value),
    util: Number($('vr-util').value) / 100,
    runtime: $('vr-runtime').value,
  };
}

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, text) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}
const short = (bytes) => (bytes / GiB >= 100 ? (bytes / GiB).toFixed(0) : (bytes / GiB).toFixed(1));

/** A stacked bar of one scenario against the usable limit. `scale` is the byte width of the whole track. */
function stack(r, scale, labels) {
  const track = el('div', undefined, 'vr-track');
  const wrap = el('div', undefined, 'vr-bar');
  const parts = [['weights', r.weights], ['kv', r.kv], ['act', r.activations[1]], ['over', r.overhead[1]]];
  for (const [cls, bytes] of parts) {
    const pct = 100 * bytes / scale;
    const seg = el('span', labels && pct >= 9 ? short(bytes) : undefined, 'vr-seg vr-' + cls);
    seg.style.width = pct.toFixed(2) + '%';
    wrap.append(seg);
  }
  const mark = el('span', undefined, 'vr-mark');
  mark.style.left = (100 * r.usable / scale).toFixed(2) + '%';
  track.append(wrap, mark);
  return track;
}

function legend() {
  const box = el('div', undefined, 'vr-legend');
  for (const [cls, label] of [['weights', 'weights'], ['kv', 'KV cache'], ['act', 'activations'], ['over', 'overhead']]) {
    const item = el('span');
    item.append(el('i', undefined, 'vr-' + cls), label);
    box.append(item);
  }
  const lim = el('span');
  lim.append(el('i', undefined, 'vr-limit'), 'usable limit');
  box.append(lim);
  return box;
}

/** The main bar, with GiB on each segment and the usable limit labelled. */
function mainBar(r) {
  const scale = Math.max(r.capacity, r.needed) * 1.02;
  const track = stack(r, scale, true);
  const tag = el('span', `usable ${gib(r.usable)}`, 'vr-mark-label');
  const at = 100 * r.usable / scale;
  tag.style.left = at.toFixed(2) + '%';
  if (at > 70) tag.classList.add('left');
  track.append(tag);
  return track;
}

/** Weight format × KV precision: which combinations fit, as mini bars. Click a row to use it. */
function optionsChart(o, current) {
  const gguf = o.runtime === 'llamacpp';
  const quantName = (id) => ({ bf16: 'BF16', fp8: 'FP8', awq4: '4-bit AWQ' }[id] || QUANTS.find((q) => q[0] === id)[1].replace(/^GGUF |^Unsloth /, '').split(/ \(|,/)[0]);
  const kvName = (id) => (id === 'fp16' ? 'BF16' : KV_TYPES.find((k) => k[0] === id)[1].split(' (')[0]);
  const curQuant = $('vr-bits').value ? null : $('vr-quant').value;
  const weights = [[curQuant, o.bits, curQuant ? quantName(curQuant) : `${o.bits} bits`]];
  for (const id of gguf ? ['bf16', 'q8_0', 'q4_k_m', 'iq3_xxs'] : ['bf16', 'fp8', 'awq4']) {
    const bits = QUANTS.find((q) => q[0] === id)[2];
    if (!weights.some((w) => w[1] === bits)) weights.push([id, bits, quantName(id)]);
  }
  const curKv = $('vr-kv').value;
  const kvs = [[curKv, o.kvBytes, kvName(curKv)]];
  for (const id of gguf ? ['fp16', 'q8_0'] : ['fp16', 'fp8']) {
    const bytes = KV_TYPES.find((k) => k[0] === id)[2];
    if (!kvs.some((k) => k[1] === bytes)) kvs.push([id, bytes, kvName(id)]);
  }

  const rows = [];
  for (const [wid, bits, wname] of weights) {
    for (const [kid, kvBytes, kname] of kvs) {
      const r = compute(arch, { ...o, bits, kvBytes });
      const gpus = r.fits ? o.gpus : gpusNeeded(arch, { ...o, bits, kvBytes });
      rows.push({ wid, kid, wname, kname, r, gpus, now: bits === o.bits && kvBytes === o.kvBytes });
    }
  }
  rows.sort((a, b) => a.r.needed - b.r.needed);
  const scale = Math.max(current.capacity, ...rows.map((x) => x.r.needed)) * 1.02;

  const box = el('div', undefined, 'result');
  box.append(el('strong', 'What would fit'), el('p', `Weights and KV cache precision on ${o.gpus}× ${o.gpuLabel}, smallest first. Click a row to use it.`, 'muted'));
  const list = el('div', undefined, 'vr-options');
  for (const x of rows) {
    const row = el('button', undefined, 'vr-option' + (x.now ? ' now' : '') + (x.r.fits ? ' fits' : ''));
    row.type = 'button';
    const label = el('span', undefined, 'vr-option-label');
    label.append(el('b', x.wname), el('span', 'cache ' + x.kname));
    const verdict = el('span', x.r.fits ? `✓ ${intFmt(x.r.maxConcurrent)} req` : x.gpus ? `✕ needs ${x.gpus} GPUs` : '✕ too big', 'vr-option-verdict');
    row.append(label, stack(x.r, scale, false), verdict);
    row.title = `${x.wname} weights, ${x.kname} KV cache: ${gib(x.r.needed)} of ${gib(x.r.usable)} usable`;
    if (!x.now) {
      row.addEventListener('click', () => {
        if (x.wid) { $('vr-quant').value = x.wid; $('vr-bits').value = ''; }
        if (x.kid) $('vr-kv').value = x.kid;
        if (!x.r.fits && x.gpus && [...$('vr-gpus').options].some((op) => op.value === String(x.gpus))) $('vr-gpus').value = String(x.gpus);
        render();
      });
    } else row.disabled = true;
    list.append(row);
  }
  box.append(list);
  return box;
}

/** How many requests fit as each request gets longer, with the requested point marked. */
function contextCurve(o, r) {
  const limit = Math.min(arch.maxContext || 131072, 1 << 20);
  const xs = [];
  for (let c = 1024; c <= limit; c *= 2) xs.push(c);
  if (xs[xs.length - 1] !== limit && limit > 1024) xs.push(limit);
  const ys = xs.map((ctx) => compute(arch, { ...o, ctx }).maxConcurrent);
  // Drawn at the panel's real width so the 11px labels stay 11px on any screen.
  const W = Math.max(280, Math.min(720, ($('vr-out').clientWidth || 560) - 26)), H = 200, L = 14, R = 14, T = 26, B = 30;
  const lx = (c) => L + (W - L - R) * (Math.log2(c / xs[0]) / Math.log2(xs[xs.length - 1] / xs[0] || 2));
  // Log scale, so 3 requests and 400 requests both stay readable.
  const yMax = Math.log2(Math.max(1, ...ys, o.concurrency) + 1) * 1.12;
  const ly = (v) => H - B - (H - T - B) * (Math.log2(v + 1) / yMax);

  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'vr-chart', role: 'img', 'aria-label': 'Concurrent requests that fit at each request length' });
  chart.append(svg('line', { x1: L, x2: W - R, y1: H - B, y2: H - B, class: 'axis' }));
  const need = ly(o.concurrency);
  chart.append(svg('line', { x1: L, x2: W - R, y1: need, y2: need, class: 'need' }));
  // Short lengths fit the most requests, so the left side under the line is always clear.
  chart.append(svg('text', { x: L, y: Math.min(need + 14, H - B - 4), 'text-anchor': 'start', class: 'need-label' }, `you asked for ${o.concurrency}`));
  if (o.ctx >= xs[0] && o.ctx <= xs[xs.length - 1]) {
    const cx = lx(o.ctx);
    chart.append(svg('line', { x1: cx, x2: cx, y1: T - 8, y2: H - B, class: 'now' }));
  }
  chart.append(svg('polyline', { points: xs.map((c, i) => `${lx(c).toFixed(1)},${ly(ys[i]).toFixed(1)}`).join(' '), class: 'curve' }));
  xs.forEach((c, i) => {
    const x = lx(c);
    const ok = ys[i] >= o.concurrency;
    chart.append(svg('circle', { cx: x, cy: ly(ys[i]), r: 4.5, class: ok ? 'dot ok' : 'dot bad' }));
    chart.append(svg('text', { x, y: ly(ys[i]) - 9, 'text-anchor': 'middle', class: 'val' }, intFmt(ys[i])));
    const crowded = (W - L - R) / xs.length < 46; // on a phone, label every other length
    if (!crowded || i % 2 === 0 || i === xs.length - 1) {
      if (!(crowded && i === xs.length - 2)) chart.append(svg('text', { x, y: H - 10, 'text-anchor': i === 0 ? 'start' : i === xs.length - 1 ? 'end' : 'middle', class: 'tick' }, tokensFmt(c)));
    }
  });

  const box = el('div', undefined, 'result');
  box.append(el('strong', 'Requests that fit as each request gets longer'));
  if (!ys.some((y) => y > 0)) {
    box.append(el('p', 'The weights alone leave no room for a KV cache on this setup, at any length. Pick a row above that fits first.', 'muted'));
    return box;
  }
  box.append(el('p', `Green dots meet your ${o.concurrency} concurrent requests; the dashed line marks ${tokensFmt(o.ctx)} tokens.`, 'muted'));
  box.append(chart);
  return box;
}

// ---------- hardware first: which models run on these GPUs ----------

const parsed = new Map();
const presetArch = (p) => { if (!parsed.has(p[0])) parsed.set(p[0], parseConfig(p[4])); return parsed.get(p[0]); };

/** The three weight formats the grid compares, per server. */
export const GRID_SETS = {
  server: { label: '16 · 8 · 4-bit', cols: [['bf16', '16-bit'], ['fp8', 'FP8'], ['awq4', 'AWQ 4-bit']] },
  gguf: { label: 'GGUF', cols: [['q8_0', 'Q8_0'], ['q6_k', 'Q6_K'], ['q5_k_m', 'Q5_K_M'], ['q4_k_m', 'Q4_K_M'], ['q3_k_m', 'Q3_K_M']] },
  small: { label: 'Small GGUF', cols: [['ud-q4_k_xl', 'UD-Q4_K_XL'], ['iq4_xs', 'IQ4_XS'], ['ud-q2_k_xl', 'UD-Q2_K_XL'], ['iq2_xxs', 'IQ2_XXS'], ['ud-iq1_s', 'UD-IQ1_S']] },
};
let gridSet = null; // null: follow the server (GGUF for llama.cpp)
const gridFormats = (runtime) => GRID_SETS[gridSet || (runtime === 'llamacpp' ? 'gguf' : 'server')].cols;

function renderHardware(o) {
  const total = o.gpuMiB * 1024 * 1024 * o.gpus;
  $('vr-hw').replaceChildren(
    el('b', `${o.gpus}× ${o.gpuLabel}`),
    el('span', ` = ${gib(total)} total · ${gib(total * o.util)} for the server`),
  );
}

function renderMatrix(o) {
  const root = $('vr-matrix');
  const formats = gridFormats(o.runtime);
  const rows = PRESETS.map((p) => {
    const a = presetArch(p);
    const cells = formats.map(([q]) => {
      // gpt-oss keeps its experts in MXFP4 in every published checkpoint below 16-bit,
      // so FP8 and GGUF files come out near its effective rate.
      const quant = q !== 'bf16' && p[5] ? 'mxfp4' : q;
      const bits = quant === 'mxfp4' ? p[5] : QUANTS.find((x) => x[0] === quant)[2];
      const r = compute(a, { ...o, params: p[2], bits });
      return { quant, bits, r };
    });
    return { p, cells };
  }).sort((x, y) => x.p[2] - y.p[2]);

  const fitting = rows.filter((x) => x.cells.some((c) => c.r.fits)).length;
  const box = el('div', undefined, 'result vr-grid-box');
  const head = el('div', undefined, 'vr-grid-head');
  const count = el('b', `${fitting}/${rows.length}`);
  const words = el('div');
  words.append(el('strong', 'Models that run on this hardware'), el('span', `at ${tokensFmt(o.ctx)} tokens × ${o.concurrency} requests. Numbers are how many requests fit. Click one to see why.`, 'muted'));
  head.append(count, words);
  box.append(head);

  const picker = el('div', undefined, 'vr-grid-sets');
  const active = gridSet || (o.runtime === 'llamacpp' ? 'gguf' : 'server');
  for (const [id, set] of Object.entries(GRID_SETS)) {
    const b = el('button', set.label, 'secondary small' + (id === active ? ' on' : ''));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(id === active));
    b.addEventListener('click', () => { gridSet = id; render(); });
    picker.append(b);
  }
  box.append(picker);
  const grid = el('div', undefined, 'vr-grid');
  grid.style.gridTemplateColumns = `minmax(0, 1.5fr) repeat(${formats.length}, minmax(0, 1fr))`;
  if (formats.length > 3) grid.classList.add('wide');
  grid.append(el('span', 'Model', 'vr-grid-col'));
  for (const [, label] of formats) grid.append(el('span', label, 'vr-grid-col'));
  const currentPreset = $('vr-preset').value;
  for (const { p, cells } of rows) {
    const name = el('span', undefined, 'vr-grid-model');
    name.title = p[1];
    name.append(el('b', p[1].replace(/ \(.*\)$/, '')), el('span', p[2] + 'B' + (/MoE/.test(p[1]) ? ' · MoE' : '')));
    grid.append(name);
    for (const c of cells) {
      const btn = el('button', c.r.fits ? '✓ ' + intFmt(c.r.maxConcurrent) : c.r.maxConcurrent > 0 ? String(c.r.maxConcurrent) : '✕', 'vr-cell ' + (c.r.fits ? 'ok' : c.r.maxConcurrent > 0 ? 'some' : 'no'));
      btn.type = 'button';
      btn.title = `${p[1]}, ${c.bits} bits/weight: ${gib(c.r.needed)} of ${gib(c.r.usable)} usable${o.gpus > 1 ? ' per GPU' : ''}` + (c.r.fits ? '' : c.r.maxConcurrent > 0 ? `; only ${c.r.maxConcurrent} requests fit` : '; the weights alone do not fit');
      if (currentPreset === p[0] && $('vr-quant').value === c.quant) btn.classList.add('now');
      btn.addEventListener('click', () => {
        $('vr-preset').value = p[0];
        loadPreset(p[0]);
        $('vr-quant').value = c.quant;
        $('vr-bits').value = c.quant === 'mxfp4' && p[5] ? String(p[5]) : '';
        render();
        if (window.innerWidth < 760) $('vr-detail-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      grid.append(btn);
    }
  }
  box.append(grid);
  const key = el('p', undefined, 'vr-grid-key');
  key.append(el('i', undefined, 'vr-cell ok'), 'fits your load ', el('i', undefined, 'vr-cell some'), 'fewer requests ', el('i', undefined, 'vr-cell no'), "doesn't load");
  box.append(key);
  root.replaceChildren(box);
}

let lastSummary = '';

function render() {
  if (!arch) return;
  const o = readOpts();
  const root = $('vr-out');
  const wasOpen = root.querySelector('.vr-more')?.open ?? false;
  root.replaceChildren();
  const bad = [];
  if (!(o.ctx > 0)) bad.push('tokens per request');
  if (!(o.concurrency > 0)) bad.push('concurrent requests');
  if (!(o.gpuMiB > 0)) bad.push('GPU memory');
  if (!(o.util > 0 && o.util <= 1)) bad.push('usable %');
  if (bad.length) {
    $('vr-matrix').replaceChildren();
    return status('vr-status', 'Check: ' + bad.join(', ') + '.', true);
  }
  renderHardware(o);
  renderMatrix(o);
  $('vr-detail-title').textContent = 'Memory: ' + archSource;
  if (!(o.params > 0)) bad.push('parameters');
  if (!(o.bits > 0)) bad.push('bits per weight');
  if (bad.length) return status('vr-status', 'Check: ' + bad.join(', ') + '.', true);

  const r = compute(arch, o);
  const per = o.gpus > 1 ? ' per GPU' : '';
  const verdict = el('p', undefined, 'verdict vr-verdict-line ' + (r.fits ? 'ok' : 'bad'));
  if (r.fits) {
    verdict.textContent = `Fits. Needs about ${gib(r.needed)}${per} of ${gib(r.usable)} usable (${Math.round(o.util * 100)}% of ${gib(r.capacity)}).`;
  } else {
    const need = gpusNeeded(arch, o);
    verdict.textContent = `Doesn't fit. Needs about ${gib(r.needed)}${per}, but only ${gib(r.usable)} is usable.` + (need ? ` ${need}× ${o.gpuLabel} would fit.` : ' Even 64 of these GPUs would not fit.');
  }
  status('vr-status', '');

  const banner = el('div', undefined, 'vr-banner ' + (r.fits ? 'ok' : 'bad'));
  const words = el('div');
  words.append(el('b', r.fits ? 'Fits' : "Doesn't fit"), el('span', `${gib(r.needed)} of ${gib(r.usable)} usable${per} · ${o.gpus}× ${o.gpuLabel}`));
  banner.append(el('span', r.fits ? '✓' : '✕', 'vr-banner-icon'), words);
  const head = el('div', undefined, 'result');
  head.append(el('strong', `${archSource} · ${o.bits} bits/weight · ${intFmt(o.ctx)} tokens × ${o.concurrency}`), banner, mainBar(r), legend(), verdict);
  root.append(head);

  const big = el('div', undefined, 'vr-stats');
  const stat = (n, label) => { const d = el('div'); d.append(el('b', n), el('span', label)); big.append(d); };
  stat(intFmt(r.maxConcurrent), `concurrent requests at ${tokensFmt(o.ctx)} tokens`);
  const capped = arch.maxContext && r.maxCtx > arch.maxContext;
  stat(r.maxCtx ? tokensFmt(capped ? arch.maxContext : r.maxCtx) : '0', capped ? `tokens for one request: the model's maximum (memory allows ${tokensFmt(r.maxCtx)})` : 'tokens for one request');
  stat(size(r.kvReq / o.ctx), 'KV cache per token' + per + (arch.kinds.some((k) => k !== 'full') ? ', averaged at this length' : ''));
  root.append(big);
  root.append(optionsChart(o, r), contextCurve(o, r));
  const more = el('details', undefined, 'result vr-more');
  more.open = wasOpen;
  more.append(el('summary', 'Breakdown and notes'));
  root.append(more);

  const range = (arr) => `${gib(arr[0])} – ${gib(arr[2])}`;
  const rows = [
    ['Weights', gib(r.weights), `${o.params}B params × ${o.bits} bits${o.gpus > 1 ? ' ÷ ' + o.gpus + ' GPUs' : ''}`],
    ['KV cache', gib(r.kv), `${size(r.kvReq)} per request × ${o.concurrency}`],
    ['Activations', gib(r.activations[1]), 'estimate, ' + range(r.activations)],
    ['Overhead', gib(r.overhead[1]), 'CUDA context, libraries, graphs; ' + range(r.overhead)],
    ['Total', gib(r.needed), `likely range ${gib(r.low)} – ${gib(r.high)}`],
  ];
  const wrap = el('div', undefined, 'table-wrap');
  wrap.append(table(['' + (o.gpus > 1 ? 'Per GPU' : 'Memory'), 'Size', 'How'], rows));
  more.append(wrap);

  const notes = [...arch.notes];
  const kinds = arch.kinds.reduce((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {});
  if (arch.mla) notes.push(`Compressed (MLA) attention: the cache holds ${arch.mla.rank + arch.mla.rope} values per layer per token instead of full keys and values, and it is copied to every GPU rather than split.`);
  else if (arch.kvHeads < arch.heads) notes.push(`Grouped-query attention: ${arch.kvHeads} KV heads for ${arch.heads} attention heads, so the cache is ${arch.heads / arch.kvHeads}× smaller than counting every head.`);
  if (!arch.mla && o.gpus > arch.kvHeads) notes.push(`More GPUs (${o.gpus}) than KV heads (${arch.kvHeads}): each GPU keeps a full copy of one head's cache, so the KV cache stops shrinking as you add GPUs.`);
  if (o.runtime === 'vllm' && o.gpus > 1 && arch.heads % o.gpus !== 0) notes.push(`vLLM's tensor parallelism needs the ${arch.heads} attention heads to divide evenly across GPUs, so ${o.gpus} GPUs won't split this model that way. Use pipeline parallelism, a GPU count that divides ${arch.heads}, or llama.cpp.`);
  const kvId = $('vr-kv').value;
  if (o.runtime === 'llamacpp' && kvId === 'fp8') notes.push('llama.cpp has no FP8 cache. Use q8_0 (about the same size) with --cache-type-k q8_0 --cache-type-v q8_0.');
  if (o.runtime === 'vllm' && /^(q|iq)/.test(kvId)) notes.push(`${kvId} is a llama.cpp cache type. vLLM and SGLang quantize the cache to FP8 only (--kv-cache-dtype fp8).`);
  if (o.runtime === 'llamacpp' && /^(q|iq)/.test(kvId)) notes.push(`A quantized V cache in llama.cpp needs flash attention (-fa). Ollama: OLLAMA_FLASH_ATTENTION=1 and OLLAMA_KV_CACHE_TYPE=${kvId}.`);
  if (kinds.sliding) notes.push(`${kinds.sliding} of ${arch.layers} layers use a ${intFmt(arch.window)}-token sliding window, so their cache stops growing past that length.`);
  if (kinds.linear) notes.push(`${kinds.linear} linear-attention layers keep a fixed-size state per request instead of a growing cache.`);
  if (PRESETS.find((x) => x[1] === archSource)?.[5] && $('vr-bits').value) notes.push(`Bits per weight is the checkpoint's effective rate: quantized experts with BF16 attention and embeddings.`);
  if (arch.moe) notes.push(`Mixture of experts: all ${arch.moe.experts} experts sit in memory even though ${arch.moe.topK} run per token (about ${(estimateParams(arch).active / 1e9).toFixed(1)}B active parameters).`);
  if (arch.maxContext && o.ctx > arch.maxContext) notes.push(`${intFmt(o.ctx)} tokens is longer than this model's max_position_embeddings (${intFmt(arch.maxContext)}).`);
  if (o.runtime === 'vllm') notes.push('vLLM reserves the whole usable share up front and fills what is left after weights with KV cache; requests only use blocks as they grow, so many short requests can share it.');
  else notes.push('llama.cpp allocates the full context for every parallel slot at start-up. Ollama multiplies the context by OLLAMA_NUM_PARALLEL.');
  if (o.gpuLabel.startsWith('DGX Spark')) notes.push('DGX Spark shares its 128 GB between the CPU and GPU; the OS keeps a few GiB, so about 119.7 GiB is counted here. Two Sparks can be linked over their ConnectX port.');
  if (o.gpuLabel.startsWith('Ryzen AI Max')) notes.push('Ryzen AI Max+ 395 sets aside up to 75% of RAM for the GPU in the BIOS (Variable Graphics Memory), which is what is counted here. On Linux, ROCm and Vulkan can use more through shared memory (GTT), so treat this as the safe figure.');
  if (o.gpuLabel.startsWith('Mac')) notes.push('On a Mac the GPU can use about 75% of unified memory by default; macOS lets you raise that limit.');
  const ul = el('ul', undefined, 'vr-notes');
  for (const n of notes) ul.append(el('li', n));
  more.append(ul);

  lastSummary = [
    `${archSource}, ${o.params}B params, ${o.bits} bits/weight, KV ${$('vr-kv').selectedOptions[0].textContent}`,
    `${intFmt(o.ctx)} tokens × ${o.concurrency} concurrent on ${o.gpus}× ${o.gpuLabel} (${Math.round(o.util * 100)}% usable, ${RUNTIMES[o.runtime].label})`,
    verdict.textContent,
    ...rows.map(([a, b, c]) => `${a}${per}: ${b} (${c})`),
    `Max concurrent requests at ${intFmt(o.ctx)} tokens: ${intFmt(r.maxConcurrent)}`,
    `Longest single request: ${intFmt(r.maxCtx)} tokens`,
    'Estimate from tools.chriscyanya.com/#vram. Activations and overhead are approximate.',
  ].join('\n');
}

/** A listed GPU with the same name and memory, so its notes apply; otherwise the JSON's own figures are used. */
export function matchGpu(name, gib) {
  if (!name || !gib) return null;
  const norm = (x) => x.toLowerCase().replace(/nvidia|geforce|amd|radeon|\(.*?\)|\d+\s*gb\b|hbm\d*e?|sxm\d*|pcie|nvl|[^a-z0-9+]/g, '');
  const n = norm(name);
  if (!n) return null;
  return GPUS.find((g) => g[0] !== 'custom' && !g[0].startsWith('mac') && norm(g[1].split(',')[0]) === n && Math.abs(g[2] / 1024 - gib) < 0.5) || null;
}

/** Fills the form from the AI's JSON, or shows the checker's errors. All or nothing. */
function applySpec() {
  const box = $('vr-ai-result');
  const res = checkSpec($('vr-ai-json').value);
  box.hidden = false;
  if (!res.ok) {
    box.className = 'vr-ai-result bad';
    const head = el('p');
    head.append(el('b', "✕ Not filled in. "), 'Nothing was changed. Copy this back to the AI and it will fix the JSON.');
    const copy = el('button', 'Copy error for AI', 'secondary small');
    copy.type = 'button';
    copy.id = 'vr-ai-copy-error';
    copy.onclick = (e) => copyWithFeedback(e.currentTarget, res.report);
    box.replaceChildren(head, el('pre', res.report, 'vr-ai-report'), copy);
    return;
  }
  const v = res.value;
  const known = matchGpu(v.gpuName, v.gpuGiB);
  if (known) { $('vr-gpu').value = known[0]; customGpuName = ''; }
  else { $('vr-gpu').value = 'custom'; $('vr-custom-gb').value = String(v.gpuGiB); customGpuName = v.gpuName || ''; }
  if (![...$('vr-gpus').options].some((op) => op.value === String(v.count))) $('vr-gpus').append(option(String(v.count), String(v.count)));
  $('vr-gpus').value = String(v.count);
  $('vr-runtime').value = v.server;
  gridSet = null;
  $('vr-util').value = String(Math.round(v.util * 100));
  $('vr-ctx').value = String(v.ctx);
  $('vr-conc').value = String(v.concurrency);
  $('vr-kv').value = v.kv;
  arch = v.arch; archConfig = v.config; archSource = v.modelName;
  $('vr-preset').value = PRESETS.find((p) => p[1] === v.modelName)?.[0] || '';
  $('vr-params').value = String(v.params);
  if (v.quant) $('vr-quant').value = v.quant;
  $('vr-bits').value = v.bits === null ? '' : String(v.bits);
  render();

  box.className = 'vr-ai-result ok';
  const head = el('p');
  head.append(el('b', '✓ Filled in. '), `${v.count}× ${v.gpuName || v.gpuGiB + ' GiB GPU'} · ${v.modelName} · ${tokensFmt(v.ctx)} tokens × ${v.concurrency}.`);
  const parts = [head];
  if (res.notes.length) parts.push(el('p', 'Defaults used: ' + res.notes.join('; ') + '.', 'muted'));
  const links = v.sources.filter((u) => /^https?:\/\//i.test(u));
  if (links.length) {
    const p = el('p', 'Sources: ', 'muted');
    links.forEach((u, i) => {
      const a = el('a', new URL(u).hostname.replace(/^www\./, ''));
      a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer';
      p.append(i ? ', ' : '', a);
    });
    parts.push(p);
  }
  parts.push(el('p', 'Change anything in Quick settings or Advanced settings below.', 'muted'));
  box.replaceChildren(...parts);
}

export function init() {
  const preset = $('vr-preset');
  preset.append(option('', 'From JSON or config.json'));
  for (const [id, label] of PRESETS) preset.append(option(id, label));
  grouped($('vr-quant'), QUANTS, (q) => `${q[1]} · ${q[2]} bits`);
  grouped($('vr-kv'), KV_TYPES, (k) => k[1]);
  for (const [id, label] of GPUS) $('vr-gpu').append(option(id, label));
  for (const [id, rt] of Object.entries(RUNTIMES)) $('vr-runtime').append(option(id, rt.label));

  preset.value = 'llama-3.3-70b';
  loadPreset(preset.value);
  preset.addEventListener('change', () => { if (preset.value) loadPreset(preset.value); render(); });
  $('vr-runtime').addEventListener('change', () => { $('vr-util').value = RUNTIMES[$('vr-runtime').value].util; gridSet = null; render(); });
  $('vr-quant').addEventListener('change', () => { $('vr-bits').value = ''; render(); });
  for (const id of ['vr-params', 'vr-bits', 'vr-kv', 'vr-ctx', 'vr-conc', 'vr-gpu', 'vr-custom-gb', 'vr-gpus', 'vr-util']) {
    $(id).addEventListener('input', render);
  }
  document.querySelectorAll('[data-ctx]').forEach((b) => b.addEventListener('click', () => { $('vr-ctx').value = b.dataset.ctx; render(); }));
  $('vr-config-apply').onclick = applyConfig;
  $('vr-ai-copy').onclick = (e) => copyWithFeedback(e.currentTarget, buildPrompt());
  $('vr-ai-apply').onclick = applySpec;
  $('vr-ai-json').addEventListener('paste', () => setTimeout(applySpec, 0));
  $('vr-gpu').addEventListener('input', () => { if ($('vr-gpu').value !== 'custom') customGpuName = ''; });
  $('vr-copy').onclick = (e) => copyWithFeedback(e.currentTarget, lastSummary);
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (!$('vram').hidden) render(); }, 150);
  });
  render();
}
