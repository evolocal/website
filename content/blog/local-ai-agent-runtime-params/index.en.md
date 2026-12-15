---
title: "Local LLM Runtime Tuning: Mastering Context, KV Cache, Chat Templates, and Tool Calling"
description: "Wrapping up with Qwen3-30B-A3B, this guide covers context length, Flash Attention, KV Cache quantization, sampling, Jinja chat templates, and tool-call parsing for agents."
summary: "Your local model chats fine, but connecting a coding agent triggers OOMs, broken tool calls, or endless loops? Tune these four runtime knobs with copy-ready agent configs."
author: "guoxudong"
tags: ["Local AI", "LLM", "Agent", "KV Cache", "Tool Calling", "Chat Template"]
slug: "local-ai-agent-runtime-params"
date: 2026-12-07T15:40:00+08:00
updatedAt: 2026-12-07T15:40:00+08:00
---

Across the first three posts, we followed `Qwen3-30B-A3B` through [VRAM and bandwidth math](/blog/local-ai-hardware-math), [formats and quantization tradeoffs](/blog/local-ai-formats-quantization), and [local inference engines with OpenAI-compatible APIs](/blog/local-ai-engines-openai-api).

At that point, chatting casually in a terminal works smoothly. Hook that exact same local server into a coding agent or automated workflow, though, and failures pile up fast: VRAM blows up after two turns of code, the model suddenly forgets the tools you gave it, or it gets stuck repeating the same paragraph forever.

Most of the time, the model isn't broken—a handful of runtime switches were simply left at chat defaults. This closing guide unpacks the four runtime controls that make or break local agents: context & cache, sampling parameters, chat templates, and tool-call parsing.

## 01 Context & Cache: `-c`, Flash Attention, and KV Cache Quantization

Ordinary chat turns pass a few hundred tokens back and forth. A coding agent packs a system prompt, JSON schemas for a dozen tools, a directory tree, and several source files into a single turn—starting at `16K` to `32K` tokens right away.

To keep beginners from hitting OOM on first launch, many local tools default to a tiny context window (`4K` or `8K`). When a request overflows that ceiling, some runtimes do not fail loudly—they silently truncate from the front. What sits at the very front of the prompt? Your system instructions and tool definitions. The model keeps answering politely while completely forgetting which tools exist.

Step one for any local agent setup is setting an explicit, generous context window—such as `32K` (`32768`).

Wider context pushes VRAM usage back up. Remember the math from Part 1? At default 16-bit precision, `Qwen3-30B-A3B` spends `3.00 GiB` on KV Cache alone at `32K`. Two switches keep that bill under control:

First, turn on `Flash Attention` (`-fa on` in `llama-server`). It tiles long-context attention math inside fast on-chip SRAM, shaving off temporary VRAM spikes on long inputs while speeding up `Prefill`.

Second, enable KV Cache quantization (`-ctk q8_0 -ctv q8_0` in `llama-server`). Compressing both K and V caches from 16-bit to 8-bit has virtually no visible quality impact yet cuts that `32K` cache in half to `1.50 GiB`. Keep two rules in mind: in `llama.cpp`, quantizing the V cache requires Flash Attention to be enabled; and while `q4_0` cache saves even more memory, it loses precision on long-file code references—for agents, stick to `q8_0`.

Here is how the four major engines expose context and cache controls:

| Inference Engine | Set 32K Context | Cache & Attention Flags | Practical Note |
| :--- | :--- | :--- | :--- |
| [llama.cpp](/tools/llama-cpp) (`llama-server`) | `-c 32768` | `-fa on -ctk q8_0 -ctv q8_0` | Quantizing V cache requires Flash Attention enabled |
| [Ollama](/tools/ollama) | Request param `num_ctx: 32768` or env config | Env vars `OLLAMA_FLASH_ATTENTION` and `OLLAMA_KV_CACHE_TYPE=q8_0` | Long agent prompts silently truncate if context is not raised explicitly |
| [MLX](/tools/mlx) (`mlx_lm.server`) | Grows dynamically up to model limit | `--kv-bits 8` (optional) | Official docs note `--kv-bits` disables batching and may not save memory on short contexts [5] |
| [vLLM](/tools/vllm) | `--max-model-len 32768` | `--kv-cache-dtype fp8` (supported GPUs) | Pair with `--gpu-memory-utilization` to cap VRAM allocation |

## 02 Sampling Parameters: Why Agents Shouldn't Use `temperature=0`

Developers carry a strong reflex: if a model needs to emit valid code and strict JSON, set `temperature` to `0` (greedy decoding—always pick the single highest-probability token) so outputs stay deterministic and disciplined.

That trick worked fine on older models, but on reasoning models like `Qwen3` it frequently backfires. Open `generation_config.json` in `Qwen/Qwen3-30B-A3B` on Hugging Face [1]:

![Annotated generation_config.json of Qwen3-30B-A3B highlighting do_sample true, eos_token_id stop tokens, and default sampling values](hf-qwen3-generation-config-annotated.png)

Read the callouts: ① `do_sample: true` confirms the model expects stochastic sampling rather than deterministic greedy decoding; ② `eos_token_id` lists the stop token IDs that signal end-of-turn (if your chat template is mismatched, the model misses these tokens and rambles forever); ③ gives the official thinking-mode defaults: `temperature: 0.6`, `top_k: 20`, and `top_p: 0.95`.

Each knob is simple: `temperature` controls how conservative token selection is (lower = sharper); `top_k: 20` limits choices to the top 20 candidate tokens at each step; `top_p: 0.95` trims the long tail beyond 95% cumulative probability to filter out absurd tokens.

Scroll down to the `Best Practices` section on the `Qwen/Qwen3-30B-A3B` model card [2], where the authors put the sampling warning in bold:

![Annotated Qwen3-30B-A3B Best Practices model card highlighting warning against greedy decoding in thinking mode and non-thinking sampling presets](hf-qwen3-best-practices-annotated.png)

Callout ① explicitly warns against `temperature=0` greedy decoding in thinking mode because it triggers quality degradation and endless repetition loops. Callout ② provides the separate preset for non-thinking mode (`temperature: 0.7`, `top_p: 0.8`, `top_k: 20`).

Whenever you adopt a new model, spend ten seconds checking its `generation_config.json` and model card before touching sliders—you will dodge most mysterious loops and garbled output before they happen.

## 03 Chat Templates & Tool Calling: How Plain Text Turns into Function Calls

Nothing frustrates local agent builders faster than sending a valid `tools` array only to watch the model print raw JSON as normal chat text—or ignore the tools altogether and hallucinate results.

Debugging this gets much easier once you keep one ground truth in mind: an LLM only reads text and outputs text; it has no native concept of an HTTP `tools` array. Turning tool schemas into prompt text—and turning the model's generated markup back into structured calls—is handled entirely by the engine's **Chat Template** and **tool-call parser**:

```mermaid
flowchart LR
    Agent["Agent Request\n(messages + tools schema list)"] --> Template["1. Jinja Chat Template\nInjects tool signatures into the system prompt\nMarker: <tools> JSON schema </tools>\nKey flag: --jinja / custom template file"]
    Template --> Parse["2. Generation & Parsing\nModel emits a <tool_call> text block\nEngine job: Extracts function name & args JSON\nMulti-turn: Strips prior <think> blocks automatically"]
    Parse --> Result["Returns standard OpenAI tool_calls field"]
```

Inspect `tokenizer_config.json` in `Qwen/Qwen3-30B-A3B` [3] and you can see the machinery directly: its Jinja2 `chat_template` automatically injects a `<tools>...</tools>` block at the top of `<|im_start|>system` whenever `tools` are present, and instructs the model to wrap every call inside `<tool_call>{"name": ..., "arguments": ...}</tool_call>`. The server intercepts that tag block and repackages it into a standard OpenAI `tool_calls` array for your agent.

That official template also prevents a subtle performance trap: across multi-turn sessions, it automatically strips `<think>...</think>` blocks from previous assistant turns, keeping only the final answers and tool results [2]. If a client bypasses the template and feeds thousands of tokens of stale chain-of-thought back into every subsequent turn, your context window fills up rapidly and TTFT climbs turn after turn.

Now check `llama.cpp`'s official `function-calling.md` guide [4] for the three engine-side checkpoints that matter most:

![Annotated llama.cpp function-calling.md highlighting --jinja flag, native model tool parsers, and --chat-template-file override](gh-llamacpp-fc-annotated.png)

① confirms `llama-server` relies on the `--jinja` template engine to enable OpenAI- and Anthropic-style tool-call parsing (enabled by default in recent builds, required explicitly on older ones); ② lists built-in native parsers tailored to each model family's trained tag format; ③ gives you the escape hatch: if a community GGUF ships with a broken embedded template—causing startup logs to fall back to `Chat format: Generic` or tool calls to fail parsing—override it cleanly with `--chat-template-file` pointing at the official `.jinja` file.

Server-grade engines follow the same rule. Running `Qwen3-30B-A3B` for agents on `vLLM` requires `--enable-auto-tool-choice` plus `--tool-call-parser hermes` [6] (and `--reasoning-parser` for thinking mode); without them, `vLLM` leaves `<tool_call>` blocks untouched as plain assistant text.

## 04 Closing Checklist: Copy-Ready Agent Launch Configs

Combine all four parameter groups and you get reliable, agent-ready launch commands for `Qwen3-30B-A3B` on both personal workstations and Linux GPU servers:

```bash
# 1. llama-server (32K context + Flash Attention + 8-bit KV Cache + Jinja tool parsing + official sampling)
llama-server -hf Qwen/Qwen3-30B-A3B-GGUF:Q4_K_M \
  --port 8080 \
  -c 32768 \
  -fa on \
  -ctk q8_0 -ctv q8_0 \
  --jinja \
  --temp 0.6 --top-p 0.95 --top-k 20 --min-p 0

# 2. vLLM (Linux NVIDIA GPU, official FP8 + 32K context + auto tool calling & reasoning parser)
vllm serve Qwen/Qwen3-30B-A3B-FP8 \
  --port 8000 \
  --max-model-len 32768 \
  --enable-auto-tool-choice \
  --tool-call-parser hermes \
  --reasoning-parser qwen3
```

When an agent run goes sideways, this troubleshooting matrix points to the culprit in under a minute:

| Symptom | Most Likely Cause | Fix |
| :--- | :--- | :--- |
| Agent forgets tools or system rules after two turns | Context window too small; leading system prompt silently truncated | Explicitly raise `-c 32768` or `num_ctx`, and turn on `q8_0` KV Cache compression |
| Model prints `<tool_call>` tags as plain text | Jinja template or tool-call parser not enabled | Confirm `--jinja` on `llama-server`, or `--enable-auto-tool-choice` + `--tool-call-parser` on `vLLM` |
| Thinking model repeats the same paragraph endlessly | `temperature=0` set, or stop tokens / chat template mismatched | Switch to official `generation_config.json` sampling values and verify template parity |
| Multi-turn sessions slow down with rising TTFT | Prefix caching off, or stale `<think>` blocks bloating history | Enable Prompt Caching and use an official Jinja template that strips prior thinking blocks |

That completes our four-part Local AI engineering series: Part 1 decoded [VRAM and bandwidth math](/blog/local-ai-hardware-math) straight from Hugging Face, Part 2 broke down [model formats and quantization tradeoffs](/blog/local-ai-formats-quantization), Part 3 mapped [inference engines and OpenAI-compatible APIs](/blog/local-ai-engines-openai-api), and this finale locked down the context, cache, sampling, and tool-calling knobs required for real agents.

Whenever the next open-weight model drops, you can run the exact same four-step playbook: size VRAM and pick a quant, choose the engine for your hardware, smoke-test the endpoint via `/v1/models`, and verify `generation_config.json` plus the chat template. Once those four steps are routine, local LLMs stop being a fragile experiment and become predictable engineering components in your stack.

---

References

[1] Qwen/Qwen3-30B-A3B generation_config.json: https://huggingface.co/Qwen/Qwen3-30B-A3B/blob/main/generation_config.json
[2] Qwen/Qwen3-30B-A3B Model Card (Best Practices): https://huggingface.co/Qwen/Qwen3-30B-A3B
[3] Qwen/Qwen3-30B-A3B tokenizer_config.json: https://huggingface.co/Qwen/Qwen3-30B-A3B/blob/main/tokenizer_config.json
[4] llama.cpp Function Calling Docs: https://github.com/ggml-org/llama.cpp/blob/master/docs/function-calling.md
[5] mlx-lm HTTP Model Server Docs: https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/SERVER.md
[6] vLLM Tool Calling Docs: https://docs.vllm.ai/en/stable/features/tool_calling/
