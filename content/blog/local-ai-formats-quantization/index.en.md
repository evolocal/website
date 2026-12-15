---
title: "Local LLM Formats & Quantization: Choosing Safetensors, GGUF, and MLX on Hugging Face"
description: "Using real Qwen3-30B-A3B Hugging Face repos, this guide compares Safetensors, GGUF, and MLX formats and explains Q4_K_M, IQ4_XS, UD dynamic quants, and group_size."
summary: "Once you know your VRAM budget, Hugging Face still throws Safetensors, GGUF, MLX, and suffixes like Q4_K_M, IQ4_XS, and UD at you. Here is how to pick the right file."
author: "guoxudong"
tags: ["Local AI", "LLM", "Hugging Face", "GGUF", "MLX", "Safetensors", "Quantization"]
slug: "local-ai-formats-quantization"
date: 2026-12-07T11:00:00+08:00
updatedAt: 2026-12-07T11:30:00+08:00
---

In the previous post, we used `Qwen/Qwen3-30B-A3B` to work out VRAM and memory bandwidth so you know roughly how large a model your machine can handle.

Yet the moment you search Hugging Face to download it, the file lists can still make your eyes glaze over. One model turns up in an upstream repo plus `FP8`, `GGUF`, and `MLX-4bit` variants. Open a community GGUF repo and you face twenty-plus files stamped with alphabet soup like `Q4_0`, `Q4_K_M`, `IQ4_XS`, and `UD-Q4_K_XL`.

Strip away the noise and all those suffixes answer just two questions: which hardware and runtime can load the file (**format**), and how aggressively the weights were compressed (**quantization**). Let's stick with the exact same `Qwen3-30B-A3B` [1] and lay its real Hugging Face repos side by side to make both crystal clear.

## 01 Why Does One Model Ship in Three Formats?

Start with a quick map. On Hugging Face, `Qwen3-30B-A3B` shows up in three primary formats depending on where and how you plan to run it:

| Format | Real HF Repo Sample | File Layout & Size | Target Runtimes & Hardware |
| :--- | :--- | :--- | :--- |
| `Safetensors` (Original BF16) | `Qwen/Qwen3-30B-A3B` | 16 shards, 56.87 GiB | Master weights for fine-tuning or Linux GPU serving (`vLLM` / `SGLang`) |
| `Safetensors` (FP8) | `Qwen/Qwen3-30B-A3B-FP8` | 7 shards, 30.22 GiB | High-concurrency serving on newer Linux NVIDIA GPUs (RTX 40/50 series, H100, etc.) |
| `GGUF` (4-bit) | `Qwen/Qwen3-30B-A3B-GGUF` | Single `.gguf` file, 17.28 GiB (`Q4_K_M`) | `llama.cpp` / `Ollama` / `LM Studio`; cross-platform with GPU+RAM offloading |
| `MLX` (4-bit) | `Qwen/Qwen3-30B-A3B-MLX-4bit` | 4 shards, 15.11 GiB | `mlx-lm`; built specifically for Apple Silicon Unified Memory |

Start upstream with `Safetensors` [1]. It is the standard source format on Hugging Face, designed to replace legacy PyTorch `.bin` pickles that could execute arbitrary code on load. Because full-precision weights routinely hit 50–60 GB, repositories split them into ~4 GB shards indexed by `model.safetensors.index.json`. Most individual developers rarely download a 56.87 GiB master checkpoint for daily desktop use, but if you run `vLLM` or `SGLang` on a Linux NVIDIA server, the official pre-quantized `FP8` build [2] drops straight into production.

Next is the universal workhorse: `GGUF` [3]. Its appeal is self-contained simplicity—weights, architecture metadata, tokenizer, and chat template all live inside a single `.gguf` file. You never have to chase missing JSON files in a folder, and it runs anywhere: Windows GPUs, Linux workstations, MacBooks, or even pure CPU via `llama.cpp`, `Ollama`, or `LM Studio`.

The format that trips people up most often is Apple Silicon's `MLX`. Open `Qwen/Qwen3-30B-A3B-MLX-4bit` [5] and the mystery clears up immediately:

![Annotated Hugging Face files view of Qwen3-30B-A3B-MLX-4bit showing MLX and Safetensors tags, config.json, sharded weights, and external tokenizer JSON files](hf-mlx-files-annotated.png)

Seeing the four `.safetensors` shards marked at ③ makes many first-time visitors think they clicked the original BF16 repo by mistake. MLX does not invent a brand-new file extension: it stores quantized weights inside `Safetensors` shards, keeps the tokenizer and chat template in the external JSON files at ④, and records the quantization layout in ② `config.json`. That is why the top tags at ① list both `MLX` and `Safetensors`.

When loaded through `mlx-lm` on Apple Silicon, this unified-memory-native layout avoids extra conversion overhead, keeps memory tighter, and usually runs faster than a comparable GGUF build. The tradeoff is portability: move those files to Windows or Linux and they will not run.

## 02 What Does Quantization Actually Compress?

In an unquantized checkpoint, every parameter is stored as a 16-bit floating-point number (`BF16` or `FP16`)—like ledger entries kept to several decimal places. Quantization approximates those 16-bit numbers using 8-bit, 4-bit, or even narrower integers on disk, then scales them back up on the fly when the runtime loads them for math.

If you naively rounded tens of billions of weights with one coarse global ruler, output quality would collapse almost immediately. Modern 4-bit quantization trims file sizes by ~70% while keeping models sharp thanks to two techniques: **group-wise scaling** and **protecting sensitive layers**.

Look at group-wise scaling first by opening `config.json` inside `Qwen/Qwen3-30B-A3B-MLX-4bit`:

![Annotated config.json of Qwen3-30B-A3B-MLX-4bit highlighting MoE routing config, quantization group_size 128 and 4 bits, and float16 torch_dtype](hf-mlx-config-annotated.png)

Follow the numbers: ① confirms it is still the 8-of-128 MoE model; ③ shows unquantized tensors stay in `float16`; and ② holds the key setting: `"quantization": { "group_size": 128, "bits": 4 }`.

`group_size: 128` means weights are bundled into groups of 128, each with its own scaling factor. Think of estimating students' heights using only four buckets: applying one coarse scale across an entire school produces big errors, but assigning separate four-bucket scales per grade makes the estimates far more accurate.

This single field explains a common puzzle. Both are 4-bit MLX builds of `Qwen3-30B-A3B`, yet the official repo [5] takes `15.11 GiB` (`16.2 GB` on the web page) while `mlx-community/Qwen3-30B-A3B-4bit` [6] takes `16.00 GiB` (`17.2 GB`). That extra ~`0.9 GiB` is not bloat—open the `mlx-community` `config.json` and you will see `group_size: 64`. Halving the group size doubles the scaling metadata, trading under 1 GiB of RAM for higher numerical fidelity.

The second pillar is sparing sensitive layers. Not every tensor tolerates compression equally. Layers such as `lm_head` (which picks the final output token), `layernorm` (which stabilizes activation magnitudes), and an MoE model's router gates (`mlp.gate`, which decide which 8 experts handle each token) are brittle—if routing error sends a token to the wrong experts, the answer goes off the rails.

Check `config.json` in the official `Qwen/Qwen3-30B-A3B-FP8` [2] repo and you can see this policy spelled out in `modules_to_not_convert`: all 48 layers of `mlp.gate`, `layernorm`, and `lm_head` are explicitly excluded from quantization, even at a relatively gentle 8-bit FP8 target.

Put both mechanisms together and turning upstream weights into a local build follows this pipeline:

```mermaid
flowchart LR
    Master["Original Safetensors\n(BF16 16-bit · 56.87 GiB)"] --> Calib["1. Grouping & Calibration\nSamples text to spot compression-sensitive layers\nGrouping: 64 or 128 weights per group\nGoal: Protect critical weights before shrinking"]
    Calib --> Pack["2. Mixed-Precision Packing\nCompresses most weights to 4-bit, keeps routers & output high-bit\nFormat: Single-file GGUF or sharded MLX\nFinal size: ~15 to 18 GiB"]
    Pack --> Run["Loaded directly by local runtimes"]
```

## 03 Decoding GGUF Suffixes: `Q4_K_M` vs. `IQ4_XS` vs. `UD`

Once grouping and mixed precision click, opening a comprehensive repo like `unsloth/Qwen3-30B-A3B-GGUF` [4] stops looking like random hex codes:

![Annotated Hugging Face files view of unsloth/Qwen3-30B-A3B-GGUF comparing IQ4_XS, low-bit tiers, Q4_0/Q4_K_M, Q5-Q8 tiers, and UD dynamic quants](hf-unsloth-gguf-annotated.png)

Start with the standard 4-bit block at ③.

`Q4` means the bulk of the weights sit at 4 bits. The legacy `_0` suffix (like `Q4_0`, 17.4 GB) quantizes everything uniformly with a simpler scheme and loses noticeably more accuracy; outside very old hardware, there is little reason to pick it today.

What you actually want are the `_K` quants (K-quants). They implement mixed precision: most tensors drop to 4-bit, while semantically sensitive layers stay at 6-bit or higher. The trailing `_S` (Small) and `_M` (Medium) set how much high-precision budget gets reserved. That is why `Q4_K_M` (18.6 GB) adds only 1.2 GB over `Q4_0` yet delivers far steadier answers—making it the universal default.

Look up at ① for `IQ4_XS` (16.4 GB), an even leaner 4-bit option.

Quants prefixed with `I` (`IQ4_XS`, `IQ4_NL`, etc.) rely on importance-weighted compression. Before quantizing, the builder runs calibration text through the full-precision model to measure which weights matter most and saves those scores into an `imatrix` (importance matrix) file—at the root of the `unsloth` repo, you can literally see the `116 MiB` `imatrix_unsloth.dat`. By concentrating precision on high-impact weights, `IQ4_XS` trims the file down to `15.25 GiB` (16.4 GB)—saving `2.2 GB` over `Q4_K_M` with nearly matching quality. The only catch is slightly heavier dequantization math, which can slow down older CPUs, though modern GPUs and Apple Silicon barely notice.

Now check the `UD-` files highlighted at ⑤.

Scroll down the repo and you will find a whole family starting with `UD-`: `UD-Q4_K_XL` (17.7 GB), `UD-Q5_K_XL` (21.7 GB), and more. `UD` stands for **Unsloth Dynamic**, a finer-grained dynamic quantization scheme that selectively bumps precision on MoE routers, early/late layers, and other fragile tensors. At 4-bit, `UD-Q4_K_XL` weighs in at `16.50 GiB`—slightly smaller than standard `Q4_K_M` while holding up especially well on MoE models.

Finally, put the 5–8 bit high-precision tiers (④) and the extreme 2–3 bit tiers (②) into one reference table:

| Quant Tier | `unsloth` File Size | Actual VRAM (GiB) | Characteristics & Best Fit |
| :--- | :---: | :---: | :--- |
| `Q8_0` | 32.5 GB | 30.25 GiB | Virtually indistinguishable from upstream; carefree choice with ample RAM |
| `Q6_K` | 25.1 GB | 23.37 GiB | Near-lossless in daily use while saving almost 7 GiB vs. `Q8_0` |
| `Q5_K_M` | 21.7 GB | 20.23 GiB | Balanced middle ground between 4-bit and 6-bit |
| `Q4_K_M` | 18.6 GB | 17.28 GiB | Cross-platform default; best balance of size and quality |
| `UD-Q4_K_XL` | 17.7 GB | 16.50 GiB | MoE-tuned dynamic quant; slightly leaner than `Q4_K_M` |
| `IQ4_XS` | 16.4 GB | 15.25 GiB | `imatrix`-guided slim build; great when VRAM is tight |
| `Q3_K_M` / `Q2_K` | 14.7 / 11.3 GB | 13.70 / 10.49 GiB | Below the 4-bit floor; coding and tool calling degrade first |

Above `Q6_K`, human reviewers can rarely tell the output apart from the `56.87 GiB` original on everyday tasks. Below 4-bit (`Q3_K_M`, `Q2_K`, or `UD-IQ1_S`), the first things to crack are not casual greetings, but high-precision tasks: code drops closing brackets or invents nonexistent functions, agent tool calls emit malformed JSON, or responses fall into repetition loops. Treat sub-4-bit builds as novelties rather than daily drivers.

## 04 Bottom Line: Prefer a Larger Model at Q4 Over a Smaller Model at Q8

That leaves the classic dilemma: with ~16 GB of usable VRAM, should you run a smaller model at high precision (like `Qwen3-14B` `Q8_0` at `14.62 GiB`) or step up to a larger model at 4-bit (like `Qwen3-30B-A3B` `IQ4_XS` at `15.25 GiB` or `Q4_K_M` at `17.28 GiB`)?

Across real-world benchmarks, the verdict is consistent: **as long as you stay at or above 4-bit, a larger model at Q4 almost always beats a smaller model at Q8 or even full 16-bit.**

The reason is straightforward. Moving up a parameter class buys far more knowledge, reasoning depth, and instruction-following reliability than you lose going from 8-bit down to 4-bit. The rule only flips once you cannot fit 4-bit and get squeezed down to 3-bit or 2-bit—at that point, dropping down a model tier to keep a clean `Q4_K_M` is the far safer bet.

Match your machine directly against this cheat sheet:

| Your Machine & Use Case | Preferred Format | Recommended Quant | Alternatives |
| :--- | :--- | :--- | :--- |
| Apple Silicon Mac (local single-user) | `MLX` | 4-bit (prefer `group_size: 64`) | 6-bit / 8-bit with ample RAM; `GGUF` if sharing files across tools |
| Windows / Linux discrete GPU (personal dev) | `GGUF` | `Q4_K_M` or `UD-Q4_K_XL` | `IQ4_XS` when VRAM is tight; `Q6_K` / `Q8_0` with headroom |
| Tight VRAM needing GPU + system RAM split | `GGUF` | `Q4_K_M` / `IQ4_XS` | `llama.cpp` supports partial layer offloading across VRAM and RAM |
| Linux NVIDIA server (concurrent API) | `Safetensors` | Official `FP8` (RTX 40/50, H100, etc.) | `BF16` or server-friendly `AWQ` / `GPTQ` on older GPUs |

You don't need to memorize every suffix on Hugging Face: pick format by hardware first (`MLX` on Mac, `GGUF` for cross-platform and hybrid offloading, `Safetensors FP8` on Linux NVIDIA servers), then stay in the 4-bit zone (`Q4_K_M` or `UD-Q4_K_XL` by default, `IQ4_XS` when tight, `Q6_K` / `Q8_0` when flush, and avoid dipping under 4-bit).

With the right weights downloaded, the next decision is which inference engine should run them and how to wire them into your apps and agents. Next up: inference engines and OpenAI-compatible APIs.

---

References

[1] Qwen/Qwen3-30B-A3B: https://huggingface.co/Qwen/Qwen3-30B-A3B
[2] Qwen/Qwen3-30B-A3B-FP8: https://huggingface.co/Qwen/Qwen3-30B-A3B-FP8
[3] Qwen/Qwen3-30B-A3B-GGUF: https://huggingface.co/Qwen/Qwen3-30B-A3B-GGUF
[4] unsloth/Qwen3-30B-A3B-GGUF: https://huggingface.co/unsloth/Qwen3-30B-A3B-GGUF
[5] Qwen/Qwen3-30B-A3B-MLX-4bit: https://huggingface.co/Qwen/Qwen3-30B-A3B-MLX-4bit
[6] mlx-community/Qwen3-30B-A3B-4bit: https://huggingface.co/mlx-community/Qwen3-30B-A3B-4bit
