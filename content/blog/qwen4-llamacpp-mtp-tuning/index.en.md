---
title: "Tuning Qwen4-35B-A3B on llama.cpp: +32% with MTP k=2, and What to Leave Default"
description: "Four rounds and 16 single-variable trials of Qwen4-35B-A3B-Uncensored-AD-Q4_K_M on Apple M5 Pro 64 GiB (llama.cpp b13171): MTP k=0..4 curve, Flash Attention, KV cache quantization, and PLE lazy loading."
summary: "Benchmarked Qwen4-35B-A3B on Apple M5 Pro 64 GiB with llama.cpp b13171: MTP k=2 raises output_tps by +31.8% to +32.3% across 4 rounds, while k=3/4 drops speed and FA, KV quant, and -lzm are best left default at 32K."
author: "guoxudong"
tags: ["Local AI", "Qwen4", "llama.cpp", "MTP", "Speculative Decoding", "Benchmark"]
slug: "qwen4-llamacpp-mtp-tuning"
date: 2026-12-17T17:00:00+08:00
updatedAt: 2026-12-17T17:00:00+08:00
---

When tuning [Qwen4](/tools/qwen) MoE models such as `Qwen4-35B-A3B` on [llama.cpp](/tools/llama-cpp), four flags dominate community configs: attaching the Multi-Token Prediction (MTP) draft model, forcing Flash Attention (`-fa on`), quantizing the KV cache (`-ctk`/`-ctv`), and toggling PLE lazy loading (`-lzm`).

We ran four single-variable rounds (16 trials total, 0 failures) on an Apple M5 Pro 64 GiB running `llama.cpp b13171` at 32K context with `reasoning_mode=on`. Only one knob delivered a real win; the other three are best left at engine defaults:

- Enabling MTP speculative decoding with `--spec-draft-n-max 2` (`mtp-k2`) raises end-to-end `output_tps` from `51.42–52.25 tok/s` to `68.05–68.87 tok/s` (`+31.8%` to `+32.3%` over same-round baselines), cuts `p50` latency by `23.5%` and `p95` latency by `26.8%`, and adds `3.3` to `3.4 GiB` of peak memory.
- Pushing draft length to `k=3` or `k=4` steadily loses throughput while consuming more RAM. Dropping to `k=1` trails `k=2` by `4.25%` in throughput, with slightly smoother token cadence.
- In `llama.cpp b13171`, Flash Attention and PLE lazy loading are already enabled by default. Explicitly adding `-fa on`, `q8_0`/`q4_0` KV quantization, or changing `-lzm` at 32K either changes nothing, drops speed by `1.3%–1.4%`, or wastes `4.41 GiB` of peak memory.
- On `zh-core` (120 questions), `baseline` scores `120/120`, while all nine non-KV-quantized MTP runs (`k=1..4`) score `118/120` on the exact same two boundary items.

## 01 Testbed, Protocol, and Metric Alignment

Every run used the same machine, model file, and 32K context window, changing one variable per step. The target model is `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M` from `AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF` [1], paired with `mtp-Qwen4-35B-A3B-Q8_0.gguf` (available in Qwen4-35B-A3B GGUF repositories such as `unsloth/Qwen4-35B-A3B-GGUF` under `MTP/` [2] or `ggml-org/Qwen4-35B-A3B-GGUF` [3]) on `llama.cpp b13171` (`llama-server`, Metal backend) [4]. Each round included a fresh in-session `baseline` anchor (`args: []`) to isolate thermal or OS drift, executed through [InferYard](/tools/inferyard)'s matrix harness with sealed startup-parameter verification [5].

| Item | Verified Configuration |
| :--- | :--- |
| Hardware & OS | Apple M5 Pro 64 GiB Unified Memory (`Darwin/arm64`), `iogpu.wired_limit_mb=0` (default) |
| Inference Engine | `llama.cpp b13171` (`llama-server`, Metal backend) |
| Target Model | `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M` (`recompute-20261205/gguf/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`) |
| MTP Draft Model | `mtp-Qwen4-35B-A3B-Q8_0.gguf` |
| Context & Reasoning | `-c 32768` (32K), `reasoning_mode=on` |
| Benchmark Suite | `zh-core` v3.1.0 (120 questions, scorer `phase2.v3`) + `zh-smoke` gate (`≥90%`) |
| Experiment Scope | 4 rounds, 16 trials total, 0 failures, in-session `baseline` anchor per round |

Here is the progression across the four rounds:

```mermaid
flowchart LR
    Base["Per-Round Anchor\n(baseline no extra flags · 120/120 · 37.07 GiB)"] --> R1["1. R1 / R4: MTP Draft Length\nSweep k=1..4 + 4-round repro\nPeak: k=2 (+31.8% to +32.3%)\nRAM delta: +3.3 to +3.4 GiB"]
    R1 --> R2["2. R2: FA & KV Quant\nStack -fa / q8_0 / q4_0 on k=2\nFA auto: flat at 68.87 tok/s\nKV quant: -1.3% to -1.4% speed"]
    R2 --> R3["3. R3: PLE Lazy Load (-lzm)\nCompare auto / off / on on k=2\nDefault: 40.51 GiB peak\n-lzm off: +4.41 GiB peak RAM"]
    R3 --> Out["Production Recommendation\n(mtp-k2 at 68.84–68.87 tok/s · keep defaults)"]
```

One metric rule matters before reading the tables: in `llama.cpp b13171`, enabling MTP speculative decoding causes `llama-server` to leave `decode_tps` as `null` (not reported separately). All cross-variant speed comparisons below therefore use end-to-end `output_tps` (`output_tokens_per_second`), keeping missing `decode_tps` values as `—` (`null`) rather than filling them with zero.

## 02 MTP Draft Length Curve: Why `k=2` Peaks

Recent `llama.cpp` builds (`b13171` included) replaced the legacy `--draft-max` flag with `--spec-type draft-mtp --spec-draft-n-max <k>`. Old snippets using `--draft-max` will not match current `llama-server` CLI syntax.

Sweeping `k = 0 / 1 / 2 / 3 / 4` across R1 and R4—and reproducing both `baseline` and `mtp-k2` in all four rounds—produces a sharp inverted-U curve:

| Variant (Round) | Key Flags | `zh-core` Score | `output_tps` | vs Same-Round Baseline | `decode_tps` | `p50` Latency | Peak Memory |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `baseline` (R1–R4 anchors) | `k=0` (none) | `120/120` | `51.42 / 52.21 / 52.25 / 52.25` | Anchor | `55.18` (R4) | `2.54–2.58 s` (R4 `2.55 s`) | `37.06–37.07 GiB` |
| `mtp-k1` (R4) | `--spec-type draft-mtp --spec-draft-n-max 1` | `118/120` | `66.03` | `+26.4%` (vs R4) | `—` | `2.02 s` | `40.01 GiB` |
| `mtp-k2` (R1–R4 repro) | `--spec-type draft-mtp --spec-draft-n-max 2` | `118/120` | `68.05 / 68.87 / 68.86 / 68.84` | `+31.8%` to `+32.3%` | `—` | `1.94–1.98 s` (`-23.5%`) | `40.40–40.51 GiB` |
| `mtp-k3` (R1) | `--spec-type draft-mtp --spec-draft-n-max 3` | `118/120` | `62.73` | `+22.0%` (vs R1) | `—` | `2.12 s` | `41.00 GiB` |
| `mtp-k4` (R1) | `--spec-type draft-mtp --spec-draft-n-max 4` | `118/120` | `55.64` | `+8.2%` (vs R1) | `—` | `2.43 s` | `41.50 GiB` |

Three concrete takeaways stand out:

1. `k=2` is the clear peak and repeats tightly across sessions. Independent runs across R1–R4 landed at `68.05`, `68.87`, `68.86`, and `68.84 tok/s` (`+31.8%` to `+32.3%` over same-round baselines). Median latency (`p50`) falls to `1.94–1.98 s` (`-23.5%`), and long-reasoning tail latency (`p95`) falls from `42.1–42.7 s` to `30.8–31.3 s` (`-26.8%`). Peak memory climbs by `3.3` to `3.4 GiB` (`40.40–40.51 GiB` vs `37.06–37.07 GiB`).
2. `k=1` hits `66.03 tok/s` (`+26.4%` vs R4 baseline), which is `4.25%` slower than `k=2`. Its sole advantage is slightly smoother token streaming (`p95` inter-token interval of `27.5 ms` vs `34.3 ms` for `k=2`).
3. `k=3` and `k=4` regress monotonically while consuming more memory: `k=3` drops to `62.73 tok/s` (`+22.0%`, `41.00 GiB`) and `k=4` falls to `55.64 tok/s` (`+8.2%`, `41.50 GiB`). Extra speculative tokens add verification batch work faster than accepted tokens pay it back.

## 03 Inside the `120 → 118` Delta: Batched Verification Drift

Speculative decoding is mathematically distribution-preserving in exact arithmetic, yet all nine non-KV-quantized MTP trials across `k = 1, 2, 3, 4` scored `118/120` instead of the baseline's `120/120`. Inspecting the failures shows zero random scatter—every single one of those nine runs missed the exact same two questions:

- `instruction-17`: Under baseline decoding, `<think>` was already close to the `4096`-token budget. Slight numerical drift during batched token verification stretched the reasoning trace just past the cap, terminating with `finish_reason: length`.
- `qa-19`: The response shifted from an abstention to a named guess.

Round 4's `mtp-k1` run isolates the mechanism: even drafting a single token (`k=1`, where the target model verifies a 2-token batch rather than 1 token) produced the exact same two misses. That rules out over-aggressive draft length and points directly to floating-point order-of-operations drift between single-token decode and batched verification on borderline prompts.

The operational trade-off is straightforward: `118/120` sits well above the `≥90%` `zh-smoke` gate and buys a ~32% end-to-end speedup. If your workflow demands strict `120/120` parity with single-token decoding, disable MTP.

## 04 Rounds 2 & 3: Why FA, KV Quant, and `-lzm` Should Stay Default

In our earlier [local LLM runtime tuning guide](/blog/local-ai-agent-runtime-params), `-fa on` and `-ctk q8_0 -ctv q8_0` were essential on tighter VRAM budgets. On a 64 GiB unified-memory Mac running `Qwen4-35B-A3B` at 32K context, the measured numbers tell a different story.

### Round 2: Flash Attention and Lossy KV Quantization (Stacked on `mtp-k2`)

Round 2's in-session baseline measured `120/120`, `52.21 tok/s`, and `37.07 GiB`. Stacking `-fa on` and the two lossy KV quantization settings onto `mtp-k2` gave:

| Variant | Extra Flags | Track | `zh-core` Score | `output_tps` | vs `mtp-k2` | `p50` Latency | Peak Memory | Memory Saved vs `mtp-k2` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `r1-mtp-k2` | default FA (`auto`) | Lossless | `118/120` | `68.87` | Base | `1.95 s` | `40.51 GiB` | `0` |
| `fa-on` | `-fa on` | Lossless | `118/120` | `68.87` | `0.0%` | `1.95 s` | `40.51 GiB` | `0` |
| `lossy-fa-kv-q8` | `-fa on -ctk q8_0 -ctv q8_0` | Lossy | `119/120` | `67.91` | `-1.4%` | `1.95 s` | `40.10 GiB` | `0.41 GiB` |
| `lossy-fa-kv-q4` | `-fa on -ctk q4_0 -ctv q4_0` | Lossy | `118/120` | `68.00` | `-1.3%` | `2.01 s` | `39.86 GiB` | `0.65 GiB` |

The numbers leave no ambiguity:

- `fa-on` is identical to `auto` (`68.87 tok/s`, `40.51 GiB`). `llama.cpp b13171` already enables Flash Attention automatically on Metal; passing `-fa on` is a no-op.
- Both KV quantization runs sit on a lossy track. At 32K context, `q8_0` saves only `0.41 GiB` while costing `1.4%` throughput (`67.91 tok/s`). `q4_0` saves only `0.65 GiB`, costs `1.3%` throughput (`68.00 tok/s`), nudges `p50` from `1.95 s` to `2.01 s`, and introduces new errors even though the raw total lands at `118/120`. At 32K on 64 GiB RAM, keep lossless default KV cache.

### Round 3: PLE Lazy Loading `-lzm` (Stacked on `mtp-k2`)

Round 3's in-session baseline measured `120/120`, `52.25 tok/s`, and `37.07 GiB`. Comparing all three `-lzm` modes on top of `mtp-k2`:

| Variant | Extra Flags | `zh-core` Score | `output_tps` | vs `mtp-k2` | Peak Memory | Memory Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `r1-mtp-k2` | default `-lzm auto` | `118/120` | `68.86` | Base | `40.51 GiB` | Already lazy-loads the ~`13.1 GiB` PLE table |
| `lzm-off` | `-lzm off` (force resident) | `118/120` | `68.89` | `+0.05%` (noise) | `44.92 GiB` | `+4.41 GiB` wasted peak RAM (`+10.55 GiB` initial load spike) |
| `lzm-on` | `-lzm on` | `118/120` | `68.86` | `+0.01%` (noise) | `40.47 GiB` | Matches default `auto` |

Forcing the ~`13.1 GiB` PLE table resident with `-lzm off` produces zero meaningful speedup (`+0.05%`, within noise) while spiking initial load memory by `+10.55 GiB` and raising peak memory by `+4.41 GiB` to `44.92 GiB`. Default `-lzm auto` already handles lazy loading correctly; leave it untouched.

## 05 Verification Honesty and Untested Boundaries

Reporting which flags were directly confirmed by server logs—and which were not—matters as much as the throughput table.

### Sealed Startup-Parameter Audit

- Directly `verified` from `llama-server` startup logs (`mismatch=0` across lossless runs): `draft_model`, `context_size=32768`, `gpu_layers=42/42`, and `flash_attention`.
- Explicitly kept as `unverified` in startup logs: `draft_max`, `spec_type`, and `-lzm`. `llama-server` does not print these three fields verbatim at startup, so our audit does not pretend they were log-verified. Their execution is corroborated empirically by the inverted-U `k=1..4` throughput curve (with monotonic memory growth) and the `+4.41 GiB` peak (`+10.55 GiB` initial load) memory jump under `-lzm off`.

### Explicitly Untested Boundaries

Do not extrapolate these 32K Apple Silicon results to three untested regimes:

1. 64K / 128K long-context prefill and decode (`context-speed`), where KV cache footprint grows large enough to re-open the `q8_0` trade-off.
2. `-b` / `-ub` prefill batch size tuning.
3. Windows / Linux discrete GPUs, whose VRAM limits and memory bandwidth hierarchy differ from Apple Silicon unified memory.

## 06 Copy-Ready `llama-server` Commands

Two verified profiles cover almost every local workflow. Replace `<path/to>/` with your local GGUF paths:

```bash
# 1. Daily speed winner (mtp-k2: 68.84–68.87 tok/s, ~40.5 GiB peak, 118/120)
llama-server \
  -m <path/to>/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -md <path/to>/mtp-Qwen4-35B-A3B-Q8_0.gguf \
  --spec-type draft-mtp --spec-draft-n-max 2 \
  -ngl 99 -c 32768 -np 1 --no-context-shift

# 2. Strict 120/120 baseline (baseline: 52.25 tok/s, ~37.1 GiB peak, 120/120)
llama-server \
  -m <path/to>/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -ngl 99 -c 32768 -np 1 --no-context-shift
```

Quick selection guide:

| Priority | Profile | Measured Behavior |
| :--- | :--- | :--- |
| Daily interactive speed and long reasoning turns | `mtp-k2` | `68.05–68.87 tok/s` (`+31.8%` to `+32.3%`), `p50` `-23.5%`, `p95` `-26.8%`, `118/120`. If streaming smoothness matters more than peak throughput, switch `--spec-draft-n-max` to `1` (`27.5 ms` vs `34.3 ms` `p95` inter-token gap, `-4.25%` speed). |
| Strict `120/120` baseline parity or tighter RAM | `baseline` | `51.42–52.25 tok/s` (R4 `52.25`, `decode_tps 55.18`), `37.06–37.07 GiB` peak, `120/120`. |

On `llama.cpp b13171` at 32K, pairing `Qwen4-35B-A3B` with `mtp-Qwen4-35B-A3B-Q8_0.gguf` at `--spec-draft-n-max 2` captures the full practical gain—keep Flash Attention, KV cache precision, and `-lzm` at their defaults.

---

References

[1] AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF: https://huggingface.co/AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF
[2] unsloth/Qwen4-35B-A3B-GGUF (MTP draft weights under MTP/): https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF
[3] ggml-org/Qwen4-35B-A3B-GGUF: https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF
[4] llama.cpp Repository: https://github.com/ggml-org/llama.cpp
[5] InferYard Benchmark Harness: https://github.com/evolocal/inferyard
