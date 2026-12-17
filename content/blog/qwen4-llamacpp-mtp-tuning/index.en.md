---
title: "Tuning Qwen4-35B-A3B on llama.cpp: +32% with MTP k=2, and Three Flags You Can Skip"
description: "Four rounds and 16 single-variable runs of Qwen4-35B-A3B on a 64 GiB Apple M5 Pro with llama.cpp b13171: MTP k=2 speeds up generation by 32%, while -fa on, KV quantization, and -lzm are best left alone at 32K."
summary: "Benchmarked four popular llama.cpp flags on Qwen4-35B-A3B (64 GiB M5 Pro, b13171, 32K): pairing the MTP draft model at k=2 adds ~32% throughput, k=3/4 slows back down, and FA, KV quant, and -lzm should stay at defaults."
author: "guoxudong"
tags: ["Local AI", "Qwen4", "llama.cpp", "MTP", "Speculative Decoding", "Benchmark"]
slug: "qwen4-llamacpp-mtp-tuning"
date: 2026-12-17T17:00:00+08:00
updatedAt: 2026-12-17T17:00:00+08:00
---

Whenever a new [Qwen4](/tools/qwen) MoE weight drops, the same four [llama.cpp](/tools/llama-cpp) tuning tips make the rounds: attach the MTP draft model for speculative decoding, pass `-fa on` for Flash Attention, quantize the KV cache with `-ctk`/`-ctv`, and tweak `-lzm` to control how PLE weights load into memory.

Half of that advice comes from older builds or much tighter VRAM setups, so it is hard to tell what still helps on a current release. To find out, we ran 4 rounds (16 trials total, one switch changed at a time) on a 64 GiB Apple M5 Pro using `llama.cpp b13171` at 32K context with reasoning turned on.

Only one flag actually paid off: enabling MTP speculative decoding at `k=2` boosted throughput by roughly 32%. Touching the other three at 32K either did nothing, shaved off speed, or burned extra gigabytes of RAM for no gain.

## 01 Setup and One Speed Metric to Watch

Every run used the same machine and model files: `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M` from `AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF` [1], paired with `mtp-Qwen4-35B-A3B-Q8_0.gguf` (hosted in Qwen4 GGUF repos like `unsloth/Qwen4-35B-A3B-GGUF` under `MTP/` [2] or `ggml-org/Qwen4-35B-A3B-GGUF` [3]) on `llama.cpp b13171` (`llama-server`, Metal) [4].

To rule out thermal throttling or background noise, every round included a fresh `baseline` run with zero extra tuning flags. The full matrix and startup-log checks ran through [InferYard](/tools/inferyard) [5].

| Item | Configuration |
| :--- | :--- |
| Hardware & OS | Apple M5 Pro 64 GiB Unified Memory (`Darwin/arm64`), `iogpu.wired_limit_mb=0` (default) |
| Engine | `llama.cpp b13171` (`llama-server`, Metal backend) |
| Main Model | `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M` (`recompute-20261205/gguf/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`) |
| MTP Draft Model | `mtp-Qwen4-35B-A3B-Q8_0.gguf` |
| Context & Mode | `-c 32768` (32K), `reasoning_mode=on` |
| Benchmark | `zh-core` v3.1.0 (120 questions, scorer `phase2.v3`) + `zh-smoke` gate (`≥90%`) |
| Scope | 4 rounds, 16 trials, 0 failures, in-session `baseline` anchor per round |

Each round carried forward only the winner from the step before:

```mermaid
flowchart LR
    Base["Baseline Each Round\n(default flags · 120/120 · 37.07 GiB)"] --> R1["1. R1 / R4: Sweep MTP k=1..4\nPeak at k=2 (+31.8% to +32.3%)\nCosts +3.3 to +3.4 GiB RAM"]
    R1 --> R2["2. R2: Stack FA & KV Quant\nTest -fa on / q8_0 / q4_0 on k=2\nFA default: identical (68.87)\nKV quant: -1.3% to -1.4% slower"]
    R2 --> R3["3. R3: Test PLE -lzm\nCompare auto / off / on on k=2\nDefault lazy-loads (40.51 GiB)\n-lzm off: +4.41 GiB peak RAM"]
    R3 --> Out["Takeaway\n(Use mtp-k2 · leave the rest default)"]
```

One quick note on the speed column before reading the tables: in `llama.cpp b13171`, `llama-server` leaves `decode_tps` as `null` whenever MTP speculative decoding is active. Rather than mixing metrics or filling blanks with zeros, every cross-variant comparison below uses end-to-end `output_tps` (`output_tokens_per_second`), with missing `decode_tps` values shown as `—`.

## 02 MTP Draft Length: Why `k=2` Beats `k=4` by a Wide Margin

First, watch out for stale CLI flags. Newer `llama.cpp` builds (including `b13171`) replaced `--draft-max` with `--spec-type draft-mtp --spec-draft-n-max <k>`, so copying old snippets with `--draft-max` will fail at launch.

Across R1 and R4 we swept `k = 0 / 1 / 2 / 3 / 4`, and reproduced both `baseline` and `mtp-k2` in all four rounds:

| Variant (Round) | Key Flags | `zh-core` Score | `output_tps` | vs Same-Round Baseline | `decode_tps` | `p50` Latency | Peak Memory |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `baseline` (R1–R4) | `k=0` (default) | `120/120` | `51.42 / 52.21 / 52.25 / 52.25` | Baseline | `55.18` (R4) | `2.54–2.58 s` (R4 `2.55 s`) | `37.06–37.07 GiB` |
| `mtp-k1` (R4) | `--spec-type draft-mtp --spec-draft-n-max 1` | `118/120` | `66.03` | `+26.4%` (vs R4) | `—` | `2.02 s` | `40.01 GiB` |
| `mtp-k2` (R1–R4) | `--spec-type draft-mtp --spec-draft-n-max 2` | `118/120` | `68.05 / 68.87 / 68.86 / 68.84` | `+31.8%` to `+32.3%` | `—` | `1.94–1.98 s` (`-23.5%`) | `40.40–40.51 GiB` |
| `mtp-k3` (R1) | `--spec-type draft-mtp --spec-draft-n-max 3` | `118/120` | `62.73` | `+22.0%` (vs R1) | `—` | `2.12 s` | `41.00 GiB` |
| `mtp-k4` (R1) | `--spec-type draft-mtp --spec-draft-n-max 4` | `118/120` | `55.64` | `+8.2%` (vs R1) | `—` | `2.43 s` | `41.50 GiB` |

The curve peaks sharply at `k=2` and holds rock-steady across sessions. Independent runs in R1–R4 landed at `68.05`, `68.87`, `68.86`, and `68.84 tok/s`, giving a reliable `+31.8%` to `+32.3%` lift over each round's baseline. Median latency (`p50`) drops to `1.94–1.98 s` (`-23.5%`), and long reasoning responses (`p95`) drop from `42.1–42.7 s` down to `30.8–31.3 s` (`-26.8%`). Peak memory rises by `3.3` to `3.4 GiB` (`40.40–40.51 GiB` vs `37.06–37.07 GiB`), which leaves plenty of headroom on 64 GiB.

Pushing the draft window wider backfires quickly. At `k=3`, throughput falls to `62.73 tok/s`; at `k=4`, you are down to `55.64 tok/s` (barely `+8.2%` over baseline) while RAM keeps climbing to `41.50 GiB`. Deeper draft tokens have a lower acceptance rate, yet the main model still pays to verify the larger batch on every step.

Going shorter to `k=1` in R4 yielded `66.03 tok/s` (`+26.4%` over baseline), trailing `k=2` by `4.25%`. Its only edge is slightly steadier token pacing: `p95` inter-token delay came in at `27.5 ms` compared to `34.3 ms` on `k=2`. Stick with `k=2` for total response time; try `k=1` only if micro-stutters while streaming bother you.

## 03 Where Did the 2 Missing Points Go? (`120/120` to `118/120`)

In exact math, speculative decoding preserves the target distribution, so seeing every non-KV-quantized MTP run land at `118/120` instead of `120/120` immediately caught our attention. Checking all nine runs (`k = 1, 2, 3, 4` across R1–R4) cleared up the mystery: none of the misses were random. Every single run failed the exact same two items:

- `instruction-17`: On the baseline run, `<think>` already sat right next to the `4096`-token limit. Under MTP, tiny numerical drift nudged the reasoning trace slightly longer until it hit the cap (`finish_reason: length`).
- `qa-19`: The model shifted from abstaining to offering a specific guess.

Round 4's `mtp-k1` run nailed down the cause. Even at the smallest possible draft step (`k=1`, where the main model verifies a 2-token batch instead of decoding 1 token at a time), the exact same two questions flipped. The gap is not caused by guessing too far ahead at `k=2`, just floating-point accumulation differences between single-token decode and batched verification tipping two already-borderline prompts.

That makes the choice easy: `118/120` sits comfortably above the `90%` `zh-smoke` bar and buys roughly 32% faster generation. If you need strict `120/120` parity with standard decoding, simply leave MTP off.

## 04 `-fa on`, KV Quantization, and `-lzm`: Why Defaults Win at 32K

In our earlier [local LLM runtime tuning guide](/blog/local-ai-agent-runtime-params), `-fa on` and `-ctk q8_0 -ctv q8_0` were lifesavers on tighter VRAM budgets. On a 64 GiB Mac running `Qwen4-35B-A3B` at 32K, the math flips.

### Round 2: Flash Attention and Lossy KV Quantization (on Top of `mtp-k2`)

Round 2's in-session baseline hit `120/120`, `52.21 tok/s`, and `37.07 GiB`. Layering `-fa on` and two lossy KV cache settings onto `mtp-k2` produced:

| Variant | Extra Flags | Track | `zh-core` Score | `output_tps` | vs `mtp-k2` | `p50` Latency | Peak Memory | Memory Saved |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `r1-mtp-k2` | default FA (`auto`) | Lossless | `118/120` | `68.87` | Base | `1.95 s` | `40.51 GiB` | `0` |
| `fa-on` | `-fa on` | Lossless | `118/120` | `68.87` | `0.0%` | `1.95 s` | `40.51 GiB` | `0` |
| `lossy-fa-kv-q8` | `-fa on -ctk q8_0 -ctv q8_0` | Lossy | `119/120` | `67.91` | `-1.4%` | `1.95 s` | `40.10 GiB` | `0.41 GiB` |
| `lossy-fa-kv-q4` | `-fa on -ctk q4_0 -ctv q4_0` | Lossy | `118/120` | `68.00` | `-1.3%` | `2.01 s` | `39.86 GiB` | `0.65 GiB` |

Passing `-fa on` changed nothing (`68.87 tok/s`, `40.51 GiB`) because `llama.cpp b13171` already enables Flash Attention by default on Metal.

KV quantization is a poor trade here too. At 32K context, `q8_0` saves only `0.41 GiB` while costing `1.4%` throughput (`67.91 tok/s`). Dropping to `q4_0` saves just `0.65 GiB`, costs `1.3%` throughput (`68.00 tok/s`), bumps `p50` from `1.95 s` to `2.01 s`, and introduces new errors even though the raw count happens to stay at `118/120`. When RAM is not tight, keep lossless default KV cache.

### Round 3: PLE Lazy Loading `-lzm` (on Top of `mtp-k2`)

Round 3's in-session baseline hit `120/120`, `52.25 tok/s`, and `37.07 GiB`. Testing all three `-lzm` settings on `mtp-k2`:

| Variant | Extra Flags | `zh-core` Score | `output_tps` | vs `mtp-k2` | Peak Memory | Memory Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `r1-mtp-k2` | default `-lzm auto` | `118/120` | `68.86` | Base | `40.51 GiB` | Automatically lazy-loads the ~`13.1 GiB` PLE table |
| `lzm-off` | `-lzm off` (force resident) | `118/120` | `68.89` | `+0.05%` (noise) | `44.92 GiB` | `+4.41 GiB` peak RAM (`+10.55 GiB` initial load spike) |
| `lzm-on` | `-lzm on` | `118/120` | `68.86` | `+0.01%` (noise) | `40.47 GiB` | Matches default `auto` |

It is tempting to assume preloading the entire ~`13.1 GiB` PLE table with `-lzm off` will speed up decode. In practice it buys `+0.05%` (pure noise) while adding a `+10.55 GiB` spike on startup and `+4.41 GiB` to peak memory (`44.92 GiB`). Default `-lzm auto` already picks the right behavior.

## 05 Two Copy-Ready Commands, Plus What We Did Not Test

Everything above boils down to two `llama-server` commands. Swap `<path/to>/` for your local GGUF paths:

```bash
# 1. Daily default: MTP k=2 (68.84–68.87 tok/s, ~40.5 GiB peak, 118/120)
llama-server \
  -m <path/to>/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -md <path/to>/mtp-Qwen4-35B-A3B-Q8_0.gguf \
  --spec-type draft-mtp --spec-draft-n-max 2 \
  -ngl 99 -c 32768 -np 1 --no-context-shift

# 2. Strict 120/120 baseline or tighter RAM: drop the MTP flags (52.25 tok/s, ~37.1 GiB peak)
llama-server \
  -m <path/to>/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -ngl 99 -c 32768 -np 1 --no-context-shift
```

Pick whichever fits your workload:

| What You Care About | Config | Measured Result |
| :--- | :--- | :--- |
| Fast interactive chat and long reasoning turns | `mtp-k2` | `68.05–68.87 tok/s` (`+31.8%` to `+32.3%`), `p50` `-23.5%`, `p95` `-26.8%`, `118/120`. Switch `--spec-draft-n-max` to `1` if smoother streaming matters more than peak speed (`27.5 ms` vs `34.3 ms` `p95` inter-token gap, `-4.25%` throughput). |
| Exact `120/120` baseline parity or saving `3.4 GiB` RAM | `baseline` | `51.42–52.25 tok/s` (R4 `52.25`, `decode_tps 55.18`), `37.06–37.07 GiB` peak, `120/120`. |

Before reusing these numbers elsewhere, keep two caveats in mind.

First, on startup-log checks: `draft_model`, `context_size=32768`, `gpu_layers=42/42`, and `flash_attention` were directly confirmed in `llama-server` startup logs (`mismatch=0` across lossless runs). Three other flags (`draft_max`, `spec_type`, and `-lzm`) are not printed verbatim by `llama-server`, so our audit marks them as `unverified` in the log check; their effect is backed empirically by the `k=1..4` curve, monotonic RAM growth, and the `+10.55 GiB` load spike under `-lzm off`.

Second, three regimes were outside this 16-trial run and should not be assumed to behave the same way:

1. `64K` and `128K` long-context prefill and decode (`context-speed`), where KV cache grows large enough that `q8_0` needs to be re-measured.
2. `-b` / `-ub` prefill batch size tuning on long prompts.
3. Windows and Linux discrete GPUs, where VRAM caps and memory bandwidth behave differently from Apple Silicon unified memory.

On a 64 GiB Mac running `llama.cpp b13171` at 32K, pairing `Qwen4-35B-A3B` with `mtp-Qwen4-35B-A3B-Q8_0.gguf` at `--spec-draft-n-max 2` gets you almost all of the practical gain. Leave Flash Attention, KV precision, and `-lzm` at their defaults.

---

References

[1] AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF: https://huggingface.co/AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF
[2] unsloth/Qwen4-35B-A3B-GGUF (MTP draft weights under MTP/): https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF
[3] ggml-org/Qwen4-35B-A3B-GGUF: https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF
[4] llama.cpp Repository: https://github.com/ggml-org/llama.cpp
[5] InferYard Benchmark Harness: https://github.com/evolocal/inferyard
