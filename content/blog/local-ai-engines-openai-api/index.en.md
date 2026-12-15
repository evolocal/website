---
title: "Local LLM Inference Engines & APIs: From llama.cpp and MLX to OpenAI-Compatible Endpoints"
description: "Continuing with Qwen3-30B-A3B, this guide maps how llama.cpp, Ollama, LM Studio, mlx-lm, vLLM, and SGLang divide the stack and how OpenAI-compatible APIs connect to apps."
summary: "Model weights downloaded—now should you run llama.cpp, Ollama, LM Studio, mlx-lm, vLLM, or SGLang? Learn the three engine tiers and how to plug them into apps and agents."
author: "guoxudong"
tags: ["Local AI", "LLM", "llama.cpp", "Ollama", "MLX", "vLLM", "OpenAI API"]
slug: "local-ai-engines-openai-api"
date: 2026-12-07T13:45:00+08:00
updatedAt: 2026-12-07T13:45:00+08:00
---

Across the first two posts, we used `Qwen3-30B-A3B` to calculate VRAM and memory bandwidth, and sorted out when to grab `Safetensors`, `GGUF`, or `MLX`.

Once the model lands on your drive, however, the tool names multiply faster than the model variants: `llama.cpp`, `Ollama`, `LM Studio`, `mlx-lm`, `vLLM`, `SGLang`… It is easy to lose track of which projects compete, which ones wrap another underneath, and why changing two lines of config lets existing chat clients and coding agents talk to a local model out of the box.

Zoom out and the entire ecosystem boils down to two layers: three distinct engine families under the hood (split by hardware and concurrency), decoupled from upper-layer apps by one shared HTTP contract—the OpenAI-compatible API. Let's walk through a few official docs to make the whole stack click.

## 01 Don't Let the Tool Names Intimidate You—There Are Only Three Engine Tiers

Put the six most common tools into a single landscape table and their roles separate cleanly:

| Engine Tier | Representative Tools | Native Format | Common Ports | Best-Fit Scenario |
| :--- | :--- | :--- | :--- | :--- |
| Cross-platform personal | [llama.cpp](/tools/llama-cpp) / [Ollama](/tools/ollama) / [LM Studio](/tools/lm-studio) | `GGUF` (Ollama & LM Studio also support MLX on Mac) | `llama-server` `8080`, Ollama `11434`, LM Studio `1234` | Single-user Windows, Linux, and Mac; supports GPU + RAM offloading when VRAM is tight |
| Apple Silicon native | [MLX](/tools/mlx) (via `mlx-lm`) | `MLX` shards | `8080` | Local development and testing on Apple Silicon Macs with Unified Memory |
| Linux GPU servers | [vLLM](/tools/vllm) / [SGLang](/tools/sglang) | `Safetensors` (original / `FP8`, etc.) | vLLM `8000`, SGLang `30000` | Dedicated Linux GPU servers handling multi-user traffic and high-concurrency APIs |

First, clear up the most common point of confusion: [Ollama](/tools/ollama) and [LM Studio](/tools/lm-studio) are not completely separate inference cores built from scratch. When they run `GGUF` models across desktop platforms, [llama.cpp](/tools/llama-cpp) [1] is doing the heavy lifting underneath.

What separates them is convenience versus control. `Ollama` wraps model pulls, tagging, and background serving into simple commands (`ollama pull`, `ollama run`) so you never hunt for files or craft flags. `LM Studio` puts that workflow inside a polished desktop GUI for folks who prefer clicking over terminal flags. Running `llama.cpp`'s own `llama-server` directly gives you raw, transparent control over context size, GPU layer offloading, and KV Cache compression.

Open the `tools/server` README inside the `llama.cpp` repository [1] to see just how capable a local server has become:

![Annotated llama.cpp HTTP Server README highlighting OpenAI/Anthropic API support, parallel decoding, JSON Schema and function calling, and built-in web UI](gh-llamacpp-server-annotated.png)

Check the four callouts: ① shows it exposes not only OpenAI chat, Responses, and embeddings endpoints, but also the Anthropic Messages API (`/v1/messages`), meaning Claude-first clients can point straight at it; ② highlights parallel multi-user decoding and continuous batching so one long request does not stall everyone else; ③ covers the two pillars agents depend on—JSON Schema constrained output and tool calling (function calling); ④ notes it ships with a built-in web UI so you can sanity-check a model right in your browser.

Next is Apple Silicon's `mlx-lm` [2]. `MLX` itself is Apple's open-source array framework; to load LLMs and expose a local HTTP endpoint, you use `mlx_lm.server` from the companion `mlx-lm` package. Open its official `SERVER.md` [2]:

![Annotated mlx-lm SERVER.md highlighting localhost development security boundary, mlx_lm.server CLI startup, and Hugging Face model loading](gh-mlxlm-server-annotated.png)

② and ③ keep startup dead simple: a single `mlx_lm.server --model` command starts listening on `localhost:8080`, accepting a Hugging Face repo ID directly and downloading it automatically if not cached. Pay close attention to the warning at ①: `mlx_lm.server` performs only minimal security checks and is intended for local development and debugging—do not expose it directly to the public internet as a production service.

Finally, tier three—[vLLM](/tools/vllm) [4] and [SGLang](/tools/sglang) [5]—targets Linux servers with discrete GPUs. For one developer chatting locally, `llama.cpp` and `mlx-lm` are already plenty fast. Once a dozen teammates hit the same endpoint concurrently, however, single-user setups start queuing up. `vLLM` pairs `PagedAttention` (allocating KV Cache in fixed blocks like OS virtual memory pages to cut waste) with continuous batching to push multi-user throughput sky-high. `SGLang`'s `RadixAttention` stores shared prompt prefixes in a radix tree so identical system prompts and histories are reused across requests—saving huge amounts of redundant compute under multi-turn agent workloads.

## 02 Starting a Local API Takes One Command

Sticking with `Qwen3-30B-A3B`, launching a local API server across all three formats takes just a single line each:

```bash
# 1. llama.cpp (cross-platform GGUF; pulls Q4_K_M from Hugging Face on port 8080)
llama-server -hf Qwen/Qwen3-30B-A3B-GGUF:Q4_K_M --port 8080

# 2. mlx-lm (Apple Silicon Mac; loads the 4-bit MLX build on port 8080)
mlx_lm.server --model Qwen/Qwen3-30B-A3B-MLX-4bit --port 8080

# 3. vLLM (Linux NVIDIA GPU server; serves official FP8 weights on port 8000)
vllm serve Qwen/Qwen3-30B-A3B-FP8 --port 8000
```

One quick port note: newer `llama-server` releases default to port `9931` when `--port` is omitted, so passing `--port 8080` explicitly avoids surprises if you are used to `8080`.

On `Ollama`, run `ollama pull qwen3:30b-a3b` once and its background daemon is already listening on port `11434`. In `LM Studio`, load your model in the app and toggle the local server switch—it serves on port `1234` by default [6].

What if your VRAM fits only one large model at a time, yet different apps need different models on demand? Instead of manually killing and restarting servers, put a lightweight proxy like [llama-swap](/tools/llama-swap) in front: it inspects the requested `model` field and automatically spins up or swaps the matching backend for you.

## 03 OpenAI-Compatible APIs: Why Three Config Lines Switch You to Local

Once the server is up, your chat client, coding assistant, or custom Python/Node script does not care whether `llama.cpp`, `mlx-lm`, or `vLLM` is running behind the scenes. The ecosystem converged on OpenAI's HTTP schema as its de facto standard, decoupling apps from runtimes like this:

```mermaid
flowchart LR
    App["Your App or Agent\n(OpenAI SDK / Coding Agent / curl)"] --> Request["1. Standard HTTP Request\nEndpoint: POST /v1/chat/completions\nKey config: base_url + api_key + model\nStreaming: stream: true for incremental output"]
    Request --> Engine["2. Local Inference Engine\nParses messages and applies the chat template\nEngines: llama-server / Ollama / mlx-lm / vLLM\nHardware: Local GPU VRAM or unified memory"]
    Engine --> Stream["Streams text or tool-call payloads"]
```

Look at Ollama's official OpenAI compatibility guide [3]. In the Python SDK snippet below, moving from cloud to local comes down to just four spots:

![Annotated Ollama OpenAI compatibility Python snippet highlighting /v1/chat/completions, base_url, placeholder api_key, and model ID](docs-ollama-openai-annotated.png)

① is the core route `/v1/chat/completions`. Alongside it, nearly every local server implements two other staples: `GET /v1/models` to list loaded model IDs, and `POST /v1/embeddings` to generate text vectors for RAG pipelines.

② is `base_url`. Point the SDK away from `https://api.openai.com/v1` to your local server: `http://localhost:11434/v1/` for Ollama, `http://localhost:8080/v1` for `llama-server` or `mlx-lm`, and `http://localhost:8000/v1` for `vLLM`.

③ is the gotcha that trips almost every newcomer: `api_key`. Local servers neither charge per token nor validate keys by default, yet the official OpenAI SDK checks that `api_key` is non-empty before sending a request. Pass any dummy string (`'ollama'` or `'local'`), or the client will throw an error before a packet ever leaves your machine.

④ is `model`. Naming conventions differ by engine: Ollama uses short local tags (`qwen3:30b-a3b`), `vLLM` and `mlx-lm` use full Hugging Face repo IDs, and `llama-server` uses the loaded filename or alias. Never guess—two quick `curl` commands verify the exact ID in seconds:

```bash
# 1. Inspect the exact model ID exposed by your local server
curl http://localhost:8080/v1/models

# 2. Send a standard chat completion request using that ID
curl http://localhost:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"Qwen/Qwen3-30B-A3B-GGUF:Q4_K_M","messages":[{"role":"user","content":"Explain KV Cache in one sentence."}]}'
```

That said, do not read "OpenAI-compatible" as 100% identical. When wiring local endpoints into real apps and agents, watch out for three common quirks:

First, most engines implement a **subset** of OpenAI's surface area. Ollama's docs explicitly note that its `/v1/chat/completions` endpoint does not support parameters like `n` (multiple candidates per request) or `logprobs` [3]. If your app relies on strict JSON Schema constraints or fuller parameter parity, `llama-server`, `vLLM`, or `SGLang` will save you friction.

Second, **reasoning fields are not yet uniform**. With thinking models like `Qwen3`, some engines split chain-of-thought text into a dedicated `reasoning_content` field, while others leave `<think>...</think>` tags inline inside `content`. Before writing parser code, run the `curl` check above to inspect the raw JSON payload.

Third, interactive clients almost always pass `stream: true` (pushing tokens incrementally via SSE) so users aren't left staring at a blank screen until the whole reply finishes. Meanwhile, `llama.cpp`, `vLLM`, `Ollama`, and `LM Studio` have also rolled out Anthropic Messages API support (`/v1/messages`) [1][3][4], so coding agents built around Claude's protocol can switch to local backends just as easily.

## 04 Bottom Line: Match the Engine to Your Machine and Workload

Put engines and endpoints into one decision table and pick the row that matches your setup:

| Your Scenario | Recommended Engine | Typical Local Base URL | Why It Fits |
| :--- | :--- | :--- | :--- |
| First time trying local LLMs; fastest setup | `Ollama` or `LM Studio` | `http://localhost:11434/v1` / `1234/v1` | Zero manual file hunting or flag wrestling |
| Fine-grained local tuning & connecting agents | `llama.cpp` (`llama-server`) | `http://localhost:8080/v1` | Full flag transparency plus solid OpenAI & Anthropic API support |
| Single-user Apple Silicon Mac | `mlx-lm` (or LM Studio on MLX backend) | `http://localhost:8080/v1` | Native Unified Memory efficiency, fast startup, compact footprint |
| Linux discrete GPU server for a team API | `vLLM` or `SGLang` | `http://localhost:8000/v1` / `30000/v1` | Paged KV Cache, prefix caching, and high-concurrency continuous batching |

You don't need to agonize over dozens of GitHub repos: start cross-platform desktop use with `Ollama` or `LM Studio`, step up to `llama-server` when you want direct control over flags, try `mlx-lm` on an all-Mac setup, and deploy `vLLM` or `SGLang` on Linux NVIDIA servers for shared traffic. Regardless of which engine sits underneath, your app only needs to query `/v1/models` and set `base_url`, `api_key`, and `model`.

Getting a model online over HTTP is a big milestone, but one final layer separates casual chat from reliable agent execution: how to size context windows, when to enable KV Cache quantization and Flash Attention, and why local models break when parsing tool calls. In the final post, we unpack the runtime parameters every agent builder needs.

---

References

[1] llama.cpp HTTP Server Docs: https://github.com/ggml-org/llama.cpp/tree/master/tools/server
[2] mlx-lm HTTP Model Server Docs: https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/SERVER.md
[3] Ollama OpenAI Compatibility Docs: https://docs.ollama.com/api/openai-compatibility
[4] vLLM OpenAI-Compatible Server Docs: https://docs.vllm.ai/en/stable/serving/openai_compatible_server/
[5] SGLang OpenAI Compatible API Docs: https://docs.sglang.io/docs/basic_usage/openai_api
[6] LM Studio OpenAI Compatibility Docs: https://lmstudio.ai/docs/developer/openai-compat
