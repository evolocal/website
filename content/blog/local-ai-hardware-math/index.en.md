---
title: "Local LLM Hardware Guide: Reading VRAM, KV Cache, and Bandwidth on Hugging Face"
description: "Using Qwen/Qwen3-30B-A3B on Hugging Face as a live sample, this guide decodes naming, quantized sizes, and config.json to map VRAM, KV Cache, bandwidth, and TTFT."
summary: "Picking your first local model and overwhelmed by Hugging Face specs? Walk through Qwen3-30B-A3B to calculate VRAM limits, KV Cache growth, bandwidth, and first-token latency."
author: "guoxudong"
tags: ["Local AI", "LLM", "Hugging Face", "VRAM", "MoE", "KV Cache"]
slug: "local-ai-hardware-math"
date: 2026-11-30T15:12:00+08:00
updatedAt: 2026-12-01T17:36:00+08:00
---

Almost everyone who tries running local LLMs for the first time pays tuition on Hugging Face.

You see a new model trending, eagerly click through, and wait half an hour to pull down a dozen-plus gigabytes of weights. You launch it—and the terminal either crashes straight into `OOM` (Out of Memory) or drips out two or three tokens per second like squeezing an empty tube of toothpaste.

Running models comfortably on your own machine does not require reading Transformer papers first. Picking a local model is a lot like speccing a PC: you only need to know three physical limits of your hardware—whether VRAM can hold it, whether memory bandwidth can stream it fast enough, and whether GPU compute stalls when reading long inputs.

Abstract theory only clouds the picture. Let's open two popular Hugging Face repositories—`Qwen/Qwen3-30B-A3B` [1] and its quantized counterpart `Qwen/Qwen3-30B-A3B-GGUF` [2]—and walk through the exact numbers highlighted on the page to do the hardware math cleanly.

## 01 Translating a Hugging Face Page into Plain English

Open the file listing of `Qwen/Qwen3-30B-A3B-GGUF`. You can ignore most of the badges and metadata; only the four highlighted regions below actually determine whether a model runs well on your machine:

![Annotated Hugging Face files view of Qwen3-30B-A3B-GGUF highlighting repo name, Files and versions tab, Q4_K_M, and Q8_0](hf-gguf-files-annotated.png)

Start at the top left with ① `Qwen3-30B-A3B-GGUF`. Open-source model names are refreshingly honest—they put the whole spec sheet right in the title.

Here, `30B` is the parameter count (`B` = billion), which you can think of as the model's total capacity. Common local tiers sit around `8B`, `14B`, `30B`, and `70B`. Higher numbers generally raise the ceiling for world knowledge and complex reasoning, while demanding more hardware.

Right after it, `A3B` is the highest-signal part of the entire name: Active 3B (only 3 billion parameters are activated per token). That brings us to the core architectural divide in local models: `Dense` vs. `MoE` (Mixture of Experts).

Models like `Qwen3-8B` [3] and `Qwen3-14B` [5] from the same family are `Dense`. They work straightforwardly: whether you say "hi" or ask them to refactor concurrent code, every single parameter participates in generating every single token. Both memory footprint and compute cost scale directly with total parameters.

`MoE` models are far more selective. They split the network into over a hundred specialized sub-networks ("experts"). All experts stay loaded in memory on standby, but for each token the router wakes up only a handful to run the math. `30B-A3B` means "30B total parameters on the bench, 3B doing the work on every step"—giving you mid-to-large model breadth with small-model speed.

At the end, `GGUF` is the single-file packaging format shared by `llama.cpp`, `Ollama`, `LM Studio`, and most desktop runtimes. Upstream models ship in 16-bit precision (`BF16` or `FP16`) split across bulky `.safetensors` shards. Quantization compresses those 16-bit weights down into 4-bit or 8-bit approximations packed inside one `.gguf` file—slashing the footprint by more than half with remarkably little loss in quality.

Click into ② `Files and versions` to inspect the actual sizes of each quantization level. ③ highlights `Q4_K_M` (18.6 GB), the 4-bit sweet spot that saves massive space with minimal degradation and serves as the go-to default. ④ highlights `Q8_0` (32.5 GB), an 8-bit build that is nearly indistinguishable from the original weights when you have plenty of memory to spare.

One quick unit gotcha: Hugging Face displays sizes in decimal `GB` (base 1000), while operating systems and GPU monitors report binary `GiB` (base 1024). A file listed as `18.6 GB` on the web page takes about `17.28 GiB` in VRAM—roughly a 7% unit difference, not a broken download.

## 02 Why VRAM Is a Hard Cliff

Once the file size makes sense, beginners still ask a fair question: my machine has a 1 TB SSD and 32 GB of system RAM—why can't it run a 17 GB model smoothly?

It comes down to physical distance and lane width. LLM inference is an endless stream of matrix multiplications where GPU cores read tens or hundreds of gigabytes of weights over and over every second. Discrete GPU memory (`VRAM`) sits right beside the compute dies on a wide, high-speed bus. System `RAM`, by contrast, has to cross the narrow PCIe bottleneck, and SSDs are orders of magnitude slower still.

In practice, the model's entire runtime footprint needs to fit cleanly inside VRAM. Spill over by even 1 GiB—forcing the engine to offload a few layers to system RAM or disk swap—and the GPU spends one millisecond computing and nine milliseconds waiting for data. Generation speed falls off a cliff by 10x or more.

This is why Apple Silicon Macs punch so far above their weight for local AI. M-series chips use Unified Memory: CPU and GPU share the same high-bandwidth memory pool with zero PCIe tollbooth between them. macOS lets the GPU allocate roughly 75% of total memory by default, making a 32 GB or 64 GB Mac a natural fit for mid-sized local models.

Still, never assume that fitting the `.gguf` weight file into VRAM means you are safe. At runtime, three tenants share your VRAM: the fixed model weights, the `KV Cache` that grows with conversation length, and `1 ~ 2 GiB` of fixed engine overhead.

Weight memory is easy to estimate in your head: original `BF16` is roughly `parameters × 2` GiB, `Q8_0` is `parameters × 1` GiB, and `Q4_K_M` is `parameters × 0.6` GiB. Checked against three real Qwen3 repositories, that rule of thumb is uncannily accurate:

| HF Model Repo | Architecture | Original BF16 Total | `Q8_0` (`.gguf`) | `Q4_K_M` (`.gguf`) |
| :--- | :--- | :---: | :---: | :---: |
| `Qwen/Qwen3-8B` | Dense small (8B) | 15.26 GiB | 8.11 GiB | 4.68 GiB |
| `Qwen/Qwen3-14B` | Dense medium (14B) | 27.50 GiB | 14.62 GiB | 8.38 GiB |
| `Qwen/Qwen3-30B-A3B` | MoE sparse (30B total / 3B active) | 56.90 GiB | 30.25 GiB | 17.28 GiB |

The second tenant is the one that catches people off guard: `KV Cache`.

Models do not read whole sentences—they slice text into `Tokens` (roughly three-quarters of an English word, or one to two Chinese characters, per token). In a multi-turn conversation, recomputing thousands of prior tokens from scratch for every single new output token would bring any GPU to its knees. Instead, engines trade memory for speed by caching each token's intermediate Key and Value vectors in VRAM—the `KV Cache`. The longer the context you feed in, the bigger that cache grows.

You do not have to guess its size. Switch back to the base repository `Qwen/Qwen3-30B-A3B` and open `config.json`. The whole answer lives in the five highlighted fields below:

![Annotated config.json of Qwen3-30B-A3B highlighting architecture, head_dim, max_position_embeddings, MoE expert counts, and layer/KV head counts](hf-config-json-annotated.png)

Follow the callouts: ① `Qwen3MoeForCausalLM` confirms its MoE architecture; ② `head_dim: 128` gives the dimension per attention head; ③ `max_position_embeddings: 40960` shows it natively supports over 40K tokens of context; ④ `num_experts: 128` paired with `num_experts_per_tok: 8` confirms the sparse routing ("8 active experts out of 128 per token").

The KV Cache size comes straight from ⑤: `48` layers (`num_hidden_layers`) and just `4` KV heads per layer (`num_key_value_heads`). At default 16-bit precision, multiply layers × KV heads × head dimension × 4 (two tensors—K and V—at 2 bytes each): every single token costs 96 KiB.

Run that same formula across all three models and you hit a surprisingly counterintuitive result:

| Model | Layers | KV Heads | Head Dim | Cache / Token | 8K Context (Default) | 32K Context (Default) | 32K Context (Q8 Quant) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `Qwen3-8B` | 36 | 8 | 128 | 144 KiB | 1.12 GiB | 4.50 GiB | 2.25 GiB |
| `Qwen3-14B` | 40 | 8 | 128 | 160 KiB | 1.25 GiB | 5.00 GiB | 2.50 GiB |
| `Qwen3-30B-A3B` | 48 | 4 | 128 | 96 KiB | 0.75 GiB | 3.00 GiB | 1.50 GiB |

Spot the twist? Even though `Qwen3-30B-A3B` is a 30B model overall, slimming its KV heads down to 4 per layer means a full 32K context costs only `3.00 GiB`—less than both the 8B (`4.50 GiB`) and 14B (`5.00 GiB`) dense models. Turn on 8-bit KV Cache quantization (`Q8_0`) in your inference engine, and that drops in half again to `1.50 GiB`.

Now the full memory bill is crystal clear. Running `Qwen3-30B-A3B` at `Q4_K_M` with a 32K context takes `17.28 GiB` for weights + `3.00 GiB` for KV Cache + ~`1.5 GiB` runtime headroom—just under `22 GiB` total. A 24 GB discrete GPU or a 32 GB Mac absorbs that comfortably. On a 16 GB card, don't force it—stepping down to `Qwen3-14B` is the smart move.

## 03 Bandwidth Sets Generation Speed; Compute Sets First-Token Latency

Once a model fits cleanly inside VRAM, responsiveness comes down to two numbers: generation speed in `tokens/s` (`TPS`, how fast tokens stream out) and `TTFT` (Time To First Token, how long you stare at a blank cursor after hitting Enter).

For generation speed, `5 ~ 8 tokens/s` lags behind silent reading speed and quickly feels frustrating. At `15 ~ 25 tokens/s`, text keeps pace with your eyes and feels comfortable for chat and summarization. Push past `30 tokens/s`, and coding workflows or multi-turn agents start to feel genuinely snappy.

Many people assume raw GPU compute (`TFLOPS`) dictates token generation speed. In single-user local inference, decoding is actually a memory-hauling job. For every new token, the GPU must stream every active weight out of VRAM and through its cores. Modern GPUs finish the arithmetic effortlessly; the real bottleneck is how wide the memory pipe is—memory bandwidth in GB/s.

A reliable back-of-the-envelope estimate for real-world generation speed is: divide your machine's memory bandwidth by the active weight size, then multiply by roughly 0.7 for real-world efficiency.

Take `Qwen3-14B` at `Q4_K_M` (~9 GB). On an entry laptop with 100 GB/s bandwidth, you get a sluggish `7 ~ 8 tokens/s`. Move to a mid-to-high desktop GPU or an Apple Max chip at 400 GB/s, and speed jumps past `30 tokens/s`. Put it on an 800 GB/s flagship card, and it flies at `60+ tokens/s`.

Look back at `Qwen3-30B-A3B` now and you immediately see why local enthusiasts love MoE. It occupies nearly 18 GiB of VRAM, yet only 3B parameters fire per token—meaning the GPU reads barely over 2 GB of weights per step. On that same 400 GB/s machine, it routinely rockets past `80 ~ 100 tokens/s`, leaving a 14B dense model half its disk size in the dust.

So if decoding is that fast, why does the screen sometimes freeze for seven or eight seconds after you submit a prompt before the first character appears? That hits the other half of the inference pipeline:

```mermaid
flowchart LR
    Input["Long Prompt Input\n(System prompt + tool schemas + code)"] --> Prefill["1. Prefill\nProcesses all input tokens in parallel\nBottleneck: GPU compute (TFLOPS)\nUser metric: TTFT (time to first token)"]
    Prefill --> Decode["2. Decode\nGenerates output one token at a time\nBottleneck: Memory bandwidth (GB/s)\nUser metric: tokens/s (generation speed)"]
    Decode --> Output["Streamed response"]
```

Under the hood, every turn splits into two distinct phases. The second phase—emitting tokens one by one—is `Decode`, bounded by memory bandwidth. The first phase—digesting your entire input prompt at once—is `Prefill`. Because thousands of prompt tokens are processed in parallel matrix multiplications, `Prefill` hammers raw GPU compute (`TFLOPS`).

For a ten-word chat message, `Prefill` finishes in the blink of an eye. Plug that same local model into a coding agent, however, and a single request packs a system prompt, dozens of JSON tool definitions, and multiple source files—10K to 20K tokens right out of the gate. Chips with modest compute (older integrated GPUs or entry-level silicon) grind through that step, producing painful first-token delays.

You don't have to brute-force your way past this—make sure your inference server has `Prompt Caching` enabled. Across multi-turn conversations, the bulky system prompt and earlier message history never change. With prefix caching on, the engine reuses the previously computed `KV Cache` and runs `Prefill` only on the few dozen tokens you just sent, slashing a 10-second wait back under a second.

## 04 Bottom Line

Tie those scattered Hugging Face specs together and you can size a model for your hardware at a glance:

| Available VRAM / Unified Memory | Comfortable Sweet Spot (Mainly Q4) | HF Reference Sample | Best-Fit Workload |
| :--- | :--- | :--- | :--- |
| 8 ~ 12 GB | 7B ~ 9B Dense | `Qwen3-8B-Q4_K_M` (4.68 GiB) | Quick Q&A, translation polish, short summaries |
| 16 ~ 24 GB | 14B Dense (long context) | `Qwen3-14B-Q4_K_M` (8.38 GiB) | Daily driver, lightweight tool calling |
| 32 ~ 48 GB | 30B-class MoE or 32B Dense | `Qwen3-30B-A3B-Q4_K_M` (17.28 GiB) | Local coding, multi-turn agent sweet spot |
| 64 GB+ | Large MoE or 70B Dense | 70B Q4 or larger sparse models | Complex reasoning, approaching mid-tier cloud models |

Picking local models on Hugging Face does not require guesswork or trial-and-error downloads: check `Q4_K_M` file size under `Files` to protect your VRAM floor, glance at layers, KV heads, and experts in `config.json` to budget long-context memory, and divide memory bandwidth by active weight size to estimate speed.

Once that quick arithmetic becomes muscle memory, the rest of the stack—quantization tradeoffs, inference engines, and agent runtime flags—stops looking like cryptic jargon and turns into a straightforward resource-budgeting problem.

---

References

[1] Qwen/Qwen3-30B-A3B: https://huggingface.co/Qwen/Qwen3-30B-A3B
[2] Qwen/Qwen3-30B-A3B-GGUF: https://huggingface.co/Qwen/Qwen3-30B-A3B-GGUF
[3] Qwen/Qwen3-8B: https://huggingface.co/Qwen/Qwen3-8B
[4] Qwen/Qwen3-8B-GGUF: https://huggingface.co/Qwen/Qwen3-8B-GGUF
[5] Qwen/Qwen3-14B: https://huggingface.co/Qwen/Qwen3-14B
[6] Qwen/Qwen3-14B-GGUF: https://huggingface.co/Qwen/Qwen3-14B-GGUF
