---
title: "Qwen4-35B-A3B llama.cpp 实测：MTP k=2 提速 32%，为什么 KV 量化与 -lzm 不必改"
description: "在 Apple M5 Pro 64 GiB 与 llama.cpp b13171 上完成 4 轮 16 组单变量实测：Qwen4-35B-A3B 开启 MTP k=2 将端到端吞吐从 52.25 提到 68.84 tok/s（+31.8%），并核实 FA、KV 量化与 PLE 延迟加载的收益边界。"
summary: "Apple M5 Pro 64 GiB 上实测 Qwen4-35B-A3B（llama.cpp b13171）：MTP k=2 带来 +31.8%~+32.3% 提速且 4 轮复现，k=3/4 反而回落；32K 下 FA、KV 量化与 -lzm 保持默认即可。"
author: "guoxudong"
tags: ["Local AI", "Qwen4", "llama.cpp", "MTP", "Speculative Decoding", "Benchmark"]
slug: "qwen4-llamacpp-mtp-tuning"
date: 2026-12-17T17:00:00+08:00
updatedAt: 2026-12-17T17:00:00+08:00
---

在本地部署 [Qwen4](/tools/qwen) 的混合专家模型 `Qwen4-35B-A3B` 时，社区里流传最广的四类调优参数是：挂上 MTP（Multi-Token Prediction）草稿模型做投机解码、显式开 Flash Attention（`-fa on`）、压缩 KV Cache（`-ctk`/`-ctv`），以及调整 PLE 权重延迟加载（`-lzm`）。

我们在 Apple M5 Pro 64 GiB 与 [llama.cpp](/tools/llama-cpp) `b13171` 上做了 4 轮、共 16 组单变量递进实测（32K 上下文、`reasoning_mode=on`、0 失败）。实测结论只有一条需要改，其余三条全部保持默认：

- 开启 MTP 投机解码并设 `--spec-draft-n-max 2`（`mtp-k2`），端到端输出速度 `output_tps` 从 `51.42–52.25 tok/s` 升至 `68.05–68.87 tok/s`（相对同轮基线 `+31.8% ~ +32.3%`），`p50` 延迟下降 `23.5%`，`p95` 延迟下降 `26.8%`，峰值内存增加 `3.3 ~ 3.4 GiB`。
- `k=3` 与 `k=4` 速度一路回落且内存继续上涨；`k=1` 吞吐低于 `k=2` 达 `4.25%`，仅流式出字节奏略平稳。
- `llama.cpp b13171` 默认已开启 Flash Attention 与 PLE 延迟加载；32K 场景下再叠 `-fa on`、`q8_0`/`q4_0` KV 量化或改 `-lzm`，要么毫无变化，要么掉速 `1.3%–1.4%`，要么白白多占 `4.41 GiB` 峰值内存。
- 质量层面，`baseline` 拿到 `120/120`，所有非 KV 量化的 MTP 组（涵盖 `k=1..4`）统一为 `118/120`，且固定落在同一对边界题上。

下面按实验口径、各轮实测数据、失分拆解与未测边界逐项展开。

## 01 测试环境、实验设计与指标口径

本次测试全部固定在同一台机器和同一份权重文件上：主模型为 `AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF` 仓库里的 `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M` [1]，MTP 草稿模型为 `mtp-Qwen4-35B-A3B-Q8_0.gguf`（可从 `unsloth/Qwen4-35B-A3B-GGUF` 的 `MTP/` 目录 [2] 或 `ggml-org/Qwen4-35B-A3B-GGUF` [3] 获取），引擎为 `llama.cpp b13171`（`llama-server`，Metal 后端）[4]。每轮只改动一个变量，并在每一轮内重跑 `baseline`（无附加调优参数 `args: []`）作为同会话锚点，排除后台温升或系统波动干扰。实验通过 [InferYard](/tools/inferyard) 的矩阵测试与启动参数核验流程执行 [5]。

| 项目 | 实测配置 |
| :--- | :--- |
| 硬件与系统 | Apple M5 Pro 64 GiB 统一内存（`Darwin/arm64`），`iogpu.wired_limit_mb=0`（默认） |
| 推理引擎 | `llama.cpp b13171`（`llama-server`，Metal 后端） |
| 主模型 | `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M`（`recompute-20261205/gguf/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`） |
| MTP 草稿模型 | `mtp-Qwen4-35B-A3B-Q8_0.gguf` |
| 上下文与模式 | `-c 32768`（32K），`reasoning_mode=on` |
| 评测集与门禁 | `zh-core` v3.1.0（120 题，评分器 `phase2.v3`）+ `zh-smoke`（≥90% 门禁） |
| 试验规模 | 4 轮共 16 组试验，0 失败，每轮均含同会话 `baseline` 锚点 |

四轮推进顺序如下：

```mermaid
flowchart LR
    Base["每轮基线锚点\n(baseline 无附加参数 · 120/120 · 37.07 GiB)"] --> R1["1. R1 与 R4 · MTP 步数\n测 k=1..4 与跨轮复现\n最优: k=2 (+31.8%~32.3%)\n代价: +3.3~3.4 GiB"]
    R1 --> R2["2. R2 · 注意力与 KV 量化\n在 k=2 上叠 -fa 与 q8_0 / q4_0\nFA 默认开: 持平 (68.87)\nKV 量化: 掉速 1.3%~1.4%"]
    R2 --> R3["3. R3 · PLE 延迟加载\n在 k=2 上测 -lzm auto / off / on\n默认已开: 40.51 GiB\n强制常驻: 峰值 +4.41 GiB"]
    R3 --> Out["最终结论\n(日用选 mtp-k2 · 其余开关保持默认)"]
```

开始看数据前，先对齐一个口径细节：在 `llama.cpp b13171` 中，只要开启 MTP 投机解码，服务端返回的 `decode_tps` 字段为 `null`（不会单独上报纯解码速度）。为了避免口径错位，下文所有跨组对比统一采用端到端 `output_tps`（`output_tokens_per_second`），缺失的 `decode_tps` 保持 `—`（`null`），不做填零处理。

## 02 MTP 步数曲线：为什么 `k=2` 是唯一甜点

新版本 `llama.cpp`（包括本次使用的 `b13171`）已用 `--spec-type draft-mtp --spec-draft-n-max <k>` 取代旧的 `--draft-max` 参数。如果直接沿用旧教程里的 `--draft-max`，参数校验阶段就会踩坑。

我们在 R1 与 R4 完整扫出了 `k = 0 / 1 / 2 / 3 / 4` 五档曲线，并在 R1、R2、R3、R4 四轮中反复复现了 `baseline` 与 `mtp-k2`：

| 方案（轮次） | 关键参数 | `zh-core` 得分 | `output_tps` | 相对同轮基线 | `decode_tps` | `p50` 延迟 | 峰值内存 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `baseline`（R1–R4 锚点） | `k=0`（无附加参数） | `120/120` | `51.42 / 52.21 / 52.25 / 52.25` | 锚点 | `55.18`（R4） | `2.54–2.58 s`（R4 `2.55 s`） | `37.06–37.07 GiB` |
| `mtp-k1`（R4） | `--spec-type draft-mtp --spec-draft-n-max 1` | `118/120` | `66.03` | `+26.4%`（vs R4） | `—` | `2.02 s` | `40.01 GiB` |
| `mtp-k2`（R1–R4 复现） | `--spec-type draft-mtp --spec-draft-n-max 2` | `118/120` | `68.05 / 68.87 / 68.86 / 68.84` | `+31.8% ~ +32.3%` | `—` | `1.94–1.98 s`（`-23.5%`） | `40.40–40.51 GiB` |
| `mtp-k3`（R1） | `--spec-type draft-mtp --spec-draft-n-max 3` | `118/120` | `62.73` | `+22.0%`（vs R1） | `—` | `2.12 s` | `41.00 GiB` |
| `mtp-k4`（R1） | `--spec-type draft-mtp --spec-draft-n-max 4` | `118/120` | `55.64` | `+8.2%`（vs R1） | `—` | `2.43 s` | `41.50 GiB` |

整条曲线呈清晰的单峰结构：

1. `k=2` 站在峰值且高度可复现。四轮独立会话测得的 `output_tps` 分别为 `68.05`、`68.87`、`68.86`、`68.84 tok/s`，相对各自同轮基线稳定给出 `+31.8% ~ +32.3%` 的端到端提速，中位响应时间 `p50` 缩到 `1.94–1.98 s`（`-23.5%`），长思考题的 `p95` 从 `42.1–42.7 s` 缩到 `30.8–31.3 s`（`-26.8%`）。多出来的内存开销是 `3.3 ~ 3.4 GiB`（从 `37.06–37.07 GiB` 升到 `40.40–40.51 GiB`），在 64 GiB 机器上完全宽裕。
2. `k=1` 跑出 `66.03 tok/s`（较 R4 基线 `+26.4%`），比 `k=2` 慢 `4.25%`。它唯一的优势在流式吐字节奏：`p95` 逐 token 间隔为 `27.5 ms`，低于 `k=2` 的 `34.3 ms`。如果不追求极限总时长、对终端流式停顿更敏感，可以退到 `k=1`。
3. `k=3` 和 `k=4` 是典型的过犹不及。`k=3` 掉回 `62.73 tok/s`（`+22.0%`），`k=4` 只剩 `55.64 tok/s`（`+8.2%`），峰值内存还继续涨到 `41.00 GiB` 与 `41.50 GiB`。多猜的步数不仅接受率走低，还把主模型单次前向验证的批量开销推高，净收益迅速被吃掉。

## 03 为什么从 `120/120` 变成 `118/120`？

按理论，投机解码只加速采样而不改目标分布，但实测里所有 9 组未做 KV 量化的 MTP 运行（覆盖 `k = 1, 2, 3, 4` 与 R1–R4）都拿到 `118/120`，比基线少 2 分。我们把错题逐题拉出来核对，结果非常收敛——9 组全部栽在同一对题目上：

- `instruction-17`：基线运行下，该题的 `<think>` 思考过程已经贴近 `4096` token 上限；进入 MTP 批量验证后，极小的浮点数值漂移导致思考段略微拉长，撞到上限并以 `finish_reason: length` 截断。
- `qa-19`：原本选择拒答的问题，在批量验证路径下转向给出了具体猜测。

关键证据来自 R4 的 `mtp-k1`：即便把草稿步数压到最低的 `k=1`（主模型每次只并行验证 2 个 token，而不是基线的 1 个），丢掉的依然是完全相同的 `instruction-17` 和 `qa-19`。这说明 2 分差值并非来自 `k=2` 猜太远，而是主模型从单 token 解码切到多 token 批量验证时的浮点运算顺序差异，在刚好压线的边界题上触发了路径分叉。

放到实际决策里很好取舍：`118/120` 远高于 `zh-smoke` 的 `≥90%` 质量门禁，换来 `32%` 的端到端提速；如果业务场景要求与基线逐题对齐 `120/120`，关闭 MTP 即可。

## 04 Round 2 与 Round 3：Flash Attention、KV 量化与 `-lzm` 别乱动

前一篇[本地大模型运行时参数指南](/blog/local-ai-agent-runtime-params)讲过，在显存紧绷的长上下文场景里，`-fa on` 与 `-ctk q8_0 -ctv q8_0` 往往是救命开关。但到了 64 GiB 统一内存、32K 上下文的 `Qwen4-35B-A3B` 组合，实测数据给出了截然不同的账本。

### Round 2：叠加 Flash Attention 与有损 KV 量化（基于 `mtp-k2`）

R2 同轮基线锚点为 `120/120`、`52.21 tok/s`、`37.07 GiB`。在 `mtp-k2` 上分别叠加 `-fa on` 以及两条有损 KV 量化轨道：

| 方案 | 附加参数 | 轨道 | `zh-core` 得分 | `output_tps` | 相对 `mtp-k2` | `p50` 延迟 | 峰值内存 | 相对 `mtp-k2` 省内存 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `r1-mtp-k2` | 默认 FA（`auto`） | 无损 | `118/120` | `68.87` | 基准 | `1.95 s` | `40.51 GiB` | `0` |
| `fa-on` | `-fa on` | 无损 | `118/120` | `68.87` | `0.0%` | `1.95 s` | `40.51 GiB` | `0` |
| `lossy-fa-kv-q8` | `-fa on -ctk q8_0 -ctv q8_0` | 有损 | `119/120` | `67.91` | `-1.4%` | `1.95 s` | `40.10 GiB` | `0.41 GiB` |
| `lossy-fa-kv-q4` | `-fa on -ctk q4_0 -ctv q4_0` | 有损 | `118/120` | `68.00` | `-1.3%` | `2.01 s` | `39.86 GiB` | `0.65 GiB` |

结论非常干脆：

- `fa-on` 与默认 `auto` 的吞吐和内存完全重合（`68.87 tok/s`、`40.51 GiB`）。`llama.cpp b13171` 在 Metal 上默认就已经启用了 Flash Attention，手动补 `-fa on` 属于空操作。
- `q8_0` 与 `q4_0` KV 量化均属于有损轨道。在 32K 上下文下，`q8_0` 仅省下 `0.41 GiB` 内存却掉速 `1.4%`（`67.91 tok/s`）；`q4_0` 仅省下 `0.65 GiB`、掉速 `1.3%`（`68.00 tok/s`），`p50` 延迟从 `1.95 s` 抬到 `2.01 s`，还引入了新的错题（尽管总分同为 `118/120`，错题集合已经变化）。对 64 GiB 机器跑 32K 而言，这两项有损开关不划算。

### Round 3：PLE 权重延迟加载 `-lzm`（基于 `mtp-k2`）

R3 同轮基线锚点为 `120/120`、`52.25 tok/s`、`37.07 GiB`。我们在 `mtp-k2` 上测试了 `-lzm` 的三档状态：

| 方案 | 附加参数 | `zh-core` 得分 | `output_tps` | 相对 `mtp-k2` | 峰值内存 | 内存变化 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `r1-mtp-k2` | 默认 `-lzm auto` | `118/120` | `68.86` | 基准 | `40.51 GiB` | 默认已延迟加载约 `13.1 GiB` PLE 表 |
| `lzm-off` | `-lzm off`（强制常驻） | `118/120` | `68.89` | `+0.05%`（噪声内） | `44.92 GiB` | 峰值多占 `+4.41 GiB`（初始加载尖峰 `+10.55 GiB`） |
| `lzm-on` | `-lzm on` | `118/120` | `68.86` | `+0.01%`（噪声内） | `40.47 GiB` | 与默认一致 |

有人直觉以为把 PLE（约 `13.1 GiB`）全部常驻内存会换来更高解码速度，实测结果正好相反：`-lzm off` 的吞吐只差 `+0.05%`（纯测量噪声），却让初始加载内存尖峰暴涨 `+10.55 GiB`、整轮峰值多占 `+4.41 GiB`（推至 `44.92 GiB`）。默认 `-lzm auto` 已经自动开启了延迟加载，维持默认即可。

## 05 参数核验透明度与未测边界

做本地基准测试，比“跑出好看数字”更重要的是说明哪些参数被日志直接证明生效、哪些没有，以及结论的适用半径到哪里为止。

### 启动参数核验状态

在本次密封启动参数核验中，不同字段的可观测性并不相同：

- 日志直接核实（`verified`，无损轨道 `mismatch=0`）：`draft_model`、`context_size=32768`、`gpu_layers=42/42`、`flash_attention`。
- 启动日志未原样打印（显式标记为 `unverified`）：`draft_max`、`spec_type`、`-lzm`。由于 `llama-server` 启动输出里不包含这三项的字面回显，记录中不强行标成已核实；它们实际生效的旁证来自实测行为本身——`k=1..4` 的单峰吞吐曲线与单调递增的内存曲线，以及 `-lzm off` 触发的 `+4.41 GiB` 峰值 / `+10.55 GiB` 初始加载内存跳变。

### 本次未覆盖的边界

以下三类场景不在本轮 16 组数据范围内，切勿把本文结论直接外推过去：

1. 64K / 128K 长上下文的 prefill 与 decode（`context-speed`）：上下文拉到 64K 以上后 KV Cache 随长度线性放大，届时 `-ctk q8_0 -ctv q8_0` 的内存收益需要重测。
2. `-b` / `-ub` 批处理参数对长输入 prefill 的影响。
3. Windows / Linux 独立显卡平台：独立显存容量与显存带宽结构不同于 Apple Silicon 统一内存，`-lzm` 与 MTP 的显存预算需要单独实测。

## 06 可直接复制的 `llama-server` 启动命令

把上述四轮结果收束成两套可直接照用的命令。将 `<path/to>/` 替换为你的本地 GGUF 文件路径即可：

```bash
# 1. 日用速度推荐（mtp-k2：68.84–68.87 tok/s，峰值约 40.5 GiB，118/120）
llama-server \
  -m <path/to>/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -md <path/to>/mtp-Qwen4-35B-A3B-Q8_0.gguf \
  --spec-type draft-mtp --spec-draft-n-max 2 \
  -ngl 99 -c 32768 -np 1 --no-context-shift

# 2. 严格基线对齐（baseline：52.25 tok/s，峰值约 37.1 GiB，120/120）
llama-server \
  -m <path/to>/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -ngl 99 -c 32768 -np 1 --no-context-shift
```

按使用偏好二选一即可：

| 使用场景 | 推荐配置 | 核心表现 |
| :--- | :--- | :--- |
| 日常交互、长思考加速（多数场景） | `mtp-k2` | `output_tps` `68.05–68.87 tok/s`（`+31.8% ~ +32.3%`），`p50` `-23.5%`，`p95` `-26.8%`，`118/120`；若极度在意流式平滑度，可将 `--spec-draft-n-max` 改为 `1`（`p95` 逐 token 间隔 `27.5 ms` vs `34.3 ms`，吞吐少 `4.25%`） |
| 严格对齐基线输出、内存预算更紧 | `baseline` | `output_tps` `51.42–52.25 tok/s`（R4 `52.25`，`decode_tps 55.18`），峰值 `37.06–37.07 GiB`，`120/120` |

在 `llama.cpp b13171` 跑 `Qwen4-35B-A3B` 32K 时，把精力花在配对 `mtp-Qwen4-35B-A3B-Q8_0.gguf` 与 `--spec-draft-n-max 2` 上，剩下的 Flash Attention、KV 缓存与 `-lzm` 交给引擎默认即可。

---

参考链接

[1] AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF: https://huggingface.co/AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF
[2] unsloth/Qwen4-35B-A3B-GGUF（含 MTP/ 草稿权重）: https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF
[3] ggml-org/Qwen4-35B-A3B-GGUF: https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF
[4] llama.cpp 官方仓库: https://github.com/ggml-org/llama.cpp
[5] InferYard 评测工具: https://github.com/evolocal/inferyard
