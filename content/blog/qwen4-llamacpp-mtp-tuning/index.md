---
title: "Qwen4-35B-A3B 跑 llama.cpp 实测：MTP 设 k=2 快了 32%，另外三个热门参数其实不用动"
description: "在 64 GiB Apple M5 Pro 上用 llama.cpp b13171 跑了 4 轮共 16 组对照测试：Qwen4-35B-A3B 挂 MTP 草稿模型并把步数设成 k=2 可提速 32%，而 -fa on、KV 量化和 -lzm 在 32K 下保持默认反而更好。"
summary: "拿 Qwen4-35B-A3B 在 64 GiB Mac 上对着 llama.cpp b13171 实测了一圈常见调优开关：挂 MTP 草稿模型设 k=2 能稳定提速 32%，设成 3 或 4 反而变慢；32K 下 Flash Attention、KV 量化和 -lzm 都不用改。"
author: "guoxudong"
tags: ["Local AI", "Qwen4", "llama.cpp", "MTP", "Speculative Decoding", "Benchmark"]
slug: "qwen4-llamacpp-mtp-tuning"
date: 2026-12-17T17:00:00+08:00
updatedAt: 2026-12-17T17:00:00+08:00
---

在 Mac 上用 [llama.cpp](/tools/llama-cpp) 跑 [Qwen4](/tools/qwen) 的 `Qwen4-35B-A3B` 时，翻一圈社区帖，出现频率最高的调优建议无非这四条：外挂 MTP 草稿模型做投机解码、手动加 `-fa on` 开 Flash Attention、用 `-ctk`/`-ctv` 压缩 KV Cache，以及改 `-lzm` 控制 PLE 权重怎么进内存。

这些经验放在不同模型、不同版本上，真假混在一起，光凭印象很难判断。我们干脆拿一台 64 GiB 的 Apple M5 Pro，装上 `llama.cpp b13171`，在 32K 上下文、开启思考模式的前提下，把这四组开关逐个拆开测了一遍，一共 4 轮、16 组对照，每次只改一个参数。

跑完看数据，结果挺反直觉：四个热门参数里，真正值得改的其实就一个（挂 MTP 草稿模型并把步数设成 `k=2`，吞吐能直接快出 32%），另外三个在 `b13171` 跑 32K 时全留默认就行，手动去调反而容易掉速或白占内存。

## 01 测试怎么搭的，以及一个容易看错的速度指标

整套测试固定在同一台机器、同一份权重上。主模型用的是 `AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF` 里的 `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M` [1]，配套的 MTP 草稿模型是 `mtp-Qwen4-35B-A3B-Q8_0.gguf`（在 `unsloth/Qwen4-35B-A3B-GGUF` 的 `MTP/` 目录 [2] 或 `ggml-org/Qwen4-35B-A3B-GGUF` [3] 都能下到），引擎是官方 `llama.cpp b13171` 的 `llama-server`（Metal 后端）[4]。

为了不被机器发热或后台波动带偏，每一轮我们都顺带重跑了一遍不加任何额外参数的 `baseline` 当参照，整套队列用 [InferYard](/tools/inferyard) 自动编排并核对启动日志 [5]。

| 测试项 | 实际配置 |
| :--- | :--- |
| 机器与系统 | Apple M5 Pro 64 GiB 统一内存（`Darwin/arm64`），`iogpu.wired_limit_mb=0`（系统默认） |
| 推理引擎 | `llama.cpp b13171`（`llama-server`，Metal 后端） |
| 主模型 | `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M`（`recompute-20261205/gguf/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`） |
| MTP 草稿模型 | `mtp-Qwen4-35B-A3B-Q8_0.gguf` |
| 上下文与模式 | `-c 32768`（32K），开启思考模式（`reasoning_mode=on`） |
| 评测题集 | `zh-core` v3.1.0（120 题，评分器 `phase2.v3`），每组先过 `zh-smoke`（≥90%） |
| 总规模 | 4 轮共 16 组，全部跑通（0 失败），每轮均带同场 `baseline` 对照 |

四轮按下面这个顺序一步步推进，上一轮确认稳赢的配置才带进下一轮：

```mermaid
flowchart LR
    Base["每轮先跑基线\n(不加调优参数 · 120/120 · 37.07 GiB)"] --> R1["1. R1 / R4 扫 MTP 步数\n对比 k=1 到 k=4\nk=2 最快 (+31.8% ~ +32.3%)\n内存多花 3.3 ~ 3.4 GiB"]
    R1 --> R2["2. R2 叠 FA 与 KV 量化\n在 k=2 上试 -fa on / q8_0 / q4_0\nFA 默认已开，速度持平\nKV 量化掉速 1.3% ~ 1.4%"]
    R2 --> R3["3. R3 测 PLE 延迟加载\n在 k=2 上试 -lzm auto / off / on\n默认已按需加载 (40.51 GiB)\n关掉后峰值多吃 4.41 GiB"]
    R3 --> Out["落地配置\n(只开 mtp-k2，其余全留默认)"]
```

看数字前先对齐一个小细节：在 `llama.cpp b13171` 里，只要打开 MTP 投机解码，服务就不会单独上报纯解码速度（`decode_tps` 返回 `null`）。所以后面所有跨组对比，我们统一用整条回复算下来的输出吞吐 `output_tps`（`output_tokens_per_second`），拿不到的 `decode_tps` 就老实写 `—`，不拿 `0` 凑数。

## 02 挂 MTP 草稿模型：`k=2` 快了 32%，为什么设成 `4` 反而慢了？

动手前先避个参数坑：新版 `llama.cpp`（包括这次用的 `b13171`）已经把旧的 `--draft-max` 换成了 `--spec-type draft-mtp --spec-draft-n-max <k>`。照搬老帖里的 `--draft-max`，启动就会报错。

我们在 R1 和 R4 把 `k = 0 / 1 / 2 / 3 / 4` 五档测全了，而且在 R1 到 R4 每一轮里都把 `baseline` 和 `mtp-k2` 反复跑了四遍：

| 方案（轮次） | 关键参数 | `zh-core` 得分 | `output_tps` | 相对同轮基线 | `decode_tps` | `p50` 延迟 | 峰值内存 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `baseline`（R1–R4） | `k=0`（默认） | `120/120` | `51.42 / 52.21 / 52.25 / 52.25` | 对照 | `55.18`（R4） | `2.54–2.58 s`（R4 `2.55 s`） | `37.06–37.07 GiB` |
| `mtp-k1`（R4） | `--spec-type draft-mtp --spec-draft-n-max 1` | `118/120` | `66.03` | `+26.4%`（较 R4） | `—` | `2.02 s` | `40.01 GiB` |
| `mtp-k2`（R1–R4） | `--spec-type draft-mtp --spec-draft-n-max 2` | `118/120` | `68.05 / 68.87 / 68.86 / 68.84` | `+31.8% ~ +32.3%` | `—` | `1.94–1.98 s`（`-23.5%`） | `40.40–40.51 GiB` |
| `mtp-k3`（R1） | `--spec-type draft-mtp --spec-draft-n-max 3` | `118/120` | `62.73` | `+22.0%`（较 R1） | `—` | `2.12 s` | `41.00 GiB` |
| `mtp-k4`（R1） | `--spec-type draft-mtp --spec-draft-n-max 4` | `118/120` | `55.64` | `+8.2%`（较 R1） | `—` | `2.43 s` | `41.50 GiB` |

数字画出来是一条很明显的倒 U 曲线，峰值就在 `k=2`。

四轮跑下来，`mtp-k2` 的吞吐咬得很死，分别是 `68.05`、`68.87`、`68.86` 和 `68.84 tok/s`，比同轮基线稳稳快出 `31.8%` 到 `32.3%`。中位响应时间 `p50` 压到 `1.94–1.98 s`（快了 `23.5%`），长思考题拖尾巴的 `p95` 也从 `42.1–42.7 s` 降到 `30.8–31.3 s`（快了 `26.8%`）。多出来的代价是 `3.3–3.4 GiB` 内存（从 `37.07 GiB` 涨到 `40.40–40.51 GiB`），对 64 GiB 机器完全不算压力。

很多人习惯把投机步数往大里调，结果这里刚好相反。步数拉到 `k=3` 就掉回 `62.73 tok/s`，拉到 `k=4` 只剩 `55.64 tok/s`（比不开只快 `8.2%`），内存还跟着涨到 `41.50 GiB`。原因不复杂：草稿模型往后多猜的字越来越容易猜错，但主模型每次前向都要把这几个候选一起算一遍，猜不中就白做功，步数一大反而把自己拖慢了。

那往小里调到 `k=1` 呢？R4 补测的结果是 `66.03 tok/s`，比基线快 `26.4%`，但还是比 `k=2` 慢了 `4.25%`。它唯一胜出的地方是打字节奏更均匀：`p95` 逐 token 间隔只有 `27.5 ms`，比 `k=2` 的 `34.3 ms` 更少出现小卡顿。平时看总耗时选 `k=2` 就行，如果你特别介意终端里蹦字一顿一顿的感觉，再退到 `k=1`。

## 03 少了的那 2 分从哪来？（`120/120` 变成 `118/120`）

按理说，投机解码只管加速，采样结果应该跟原模型一模一样。但实测下来，所有 9 组没开 KV 量化的 MTP 运行（覆盖 `k = 1, 2, 3, 4` 和四个轮次），得分清一色都是 `118/120`，比满分基线少了 2 分。

把 9 组的错题逐条拉出来一对比，发现不是随机波动，9 组掉的竟然是完全相同的两道题：

- `instruction-17`：基线跑这道题时，`<think>` 思考段本来就贴着 `4096` token 上限走。切到 MTP 后，输出长了那么一点点，刚好撞到上限被截断（`finish_reason: length`）。
- `qa-19`：基线原本选择了拒答，开 MTP 后改成了直接给猜测答案。

R4 补跑的 `mtp-k1` 直接帮我们锁死了原因：哪怕只让草稿模型猜 1 个字（主模型每次并行验 2 个 token，而不是基线的 1 个），掉的依然是 `instruction-17` 和 `qa-19`。这说明丢分跟 `k=2` 猜得远不远没关系，而是 GPU 算单 token 解码和算多 token 批量验证时，浮点累加顺序有细微差别，刚好把这两道踩在分界线上的题推过了线。

要不要开 MTP 也就很好决定了：`118/120` 离 `zh-smoke` 的 `90%` 门禁还远着，换回来的是实打实的 32% 提速；如果手头的任务非要跟基线输出逐字对齐，把 MTP 关掉就是。

## 04 `-fa on`、KV 量化和 `-lzm`：为什么 32K 下统统不用改？

在之前的[运行时参数指南](/blog/local-ai-agent-runtime-params)里，我们提过显存吃紧时 `-fa on` 和 `-ctk q8_0 -ctv q8_0` 很管用。但换到 64 GiB 统一内存、32K 上下文跑 `Qwen4-35B-A3B` 这组条件，账本就完全不一样了。

### 第二轮：叠 `-fa on` 和 KV 量化（基于 `mtp-k2`）

这一轮的同场基线是 `120/120`、`52.21 tok/s`、`37.07 GiB`。在 `mtp-k2` 上分别叠 `-fa on`、8 位和 4 位 KV 量化，结果如下：

| 方案 | 额外参数 | 精度类型 | `zh-core` 得分 | `output_tps` | 相对 `mtp-k2` | `p50` 延迟 | 峰值内存 | 省下内存 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `r1-mtp-k2` | 默认 FA（`auto`） | 无损 | `118/120` | `68.87` | 对照 | `1.95 s` | `40.51 GiB` | `0` |
| `fa-on` | `-fa on` | 无损 | `118/120` | `68.87` | `0.0%` | `1.95 s` | `40.51 GiB` | `0` |
| `lossy-fa-kv-q8` | `-fa on -ctk q8_0 -ctv q8_0` | 有损 | `119/120` | `67.91` | `-1.4%` | `1.95 s` | `40.10 GiB` | `0.41 GiB` |
| `lossy-fa-kv-q4` | `-fa on -ctk q4_0 -ctv q4_0` | 有损 | `118/120` | `68.00` | `-1.3%` | `2.01 s` | `39.86 GiB` | `0.65 GiB` |

两件事一眼看穿：

第一，加 `-fa on` 后的速度和内存跟默认一模一样（都是 `68.87 tok/s`、`40.51 GiB`）。`llama.cpp b13171` 在 Metal 上默认已经打开了 Flash Attention，再手动传一遍等于白写。

第二，KV 量化在 32K 下划不来。`q8_0` 折腾一圈只省出 `0.41 GiB`，吞吐反倒慢了 `1.4%`；`q4_0` 也只省出 `0.65 GiB`，不仅掉速 `1.3%`、`p50` 延迟从 `1.95 s` 涨到 `2.01 s`，错题还跟原来不一样了（虽然总分凑巧还是 `118/120`，但引入了新错题）。内存本来就够用的情况下，没必要为了几百兆去碰有损压缩。

### 第三轮：PLE 权重延迟加载 `-lzm`（基于 `mtp-k2`）

这一轮的同场基线是 `120/120`、`52.25 tok/s`、`37.07 GiB`。我们在 `mtp-k2` 上把 `-lzm` 的三档都试了一遍：

| 方案 | 额外参数 | `zh-core` 得分 | `output_tps` | 相对 `mtp-k2` | 峰值内存 | 内存表现 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `r1-mtp-k2` | 默认 `-lzm auto` | `118/120` | `68.86` | 对照 | `40.51 GiB` | 自动按需加载约 `13.1 GiB` PLE 表 |
| `lzm-off` | `-lzm off`（强制常驻） | `118/120` | `68.89` | `+0.05%`（噪声内） | `44.92 GiB` | 峰值多占 `+4.41 GiB`，启动尖峰 `+10.55 GiB` |
| `lzm-on` | `-lzm on` | `118/120` | `68.86` | `+0.01%`（噪声内） | `40.47 GiB` | 跟默认基本一致 |

很多人觉得，把大约 `13.1 GiB` 的 PLE 表一次性全塞进内存常驻（`-lzm off`），总归能跑快点吧？实测正好打脸：吞吐差值只有 `+0.05%`（纯属测量抖动），换来的却是启动瞬间内存飙高 `+10.55 GiB`、整轮峰值多占 `+4.41 GiB`。默认的 `-lzm auto` 本来就选对了策略，真不用手痒去关它。

## 05 拿走就能用的两套命令，以及这次没测到的地方

把四轮结果收成两套可直接复制的 `llama-server` 启动命令，把 `<path/to>/` 换成你本地 GGUF 的路径就能跑：

```bash
# 1. 日常首选：开 MTP k=2（68.84–68.87 tok/s，峰值约 40.5 GiB，118/120）
llama-server \
  -m <path/to>/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -md <path/to>/mtp-Qwen4-35B-A3B-Q8_0.gguf \
  --spec-type draft-mtp --spec-draft-n-max 2 \
  -ngl 99 -c 32768 -np 1 --no-context-shift

# 2. 要 120/120 严格对齐基线或内存更紧时，去掉 MTP 参数即可（52.25 tok/s，峰值约 37.1 GiB）
llama-server \
  -m <path/to>/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -ngl 99 -c 32768 -np 1 --no-context-shift
```

怎么选很简单：

| 你的需求 | 建议配置 | 实测表现 |
| :--- | :--- | :--- |
| 日常聊天、代码和长思考提速 | `mtp-k2` | `68.05–68.87 tok/s`（`+31.8% ~ +32.3%`），`p50` 缩 `23.5%`，`p95` 缩 `26.8%`，`118/120`；更在意流式吐字平顺可以把 `--spec-draft-n-max` 改成 `1`（逐字 `p95` 间隔 `27.5 ms` vs `34.3 ms`，吞吐少 `4.25%`） |
| 要求和基线输出逐题一致，或想省 `3.4 GiB` 内存 | `baseline` | `51.42–52.25 tok/s`（R4 `52.25`，`decode_tps 55.18`），峰值 `37.06–37.07 GiB`，`120/120` |

最后如实交代两件事，免得把这次结论用超界：

先说启动日志的核对情况。每次跑完我们都对着 `llama-server` 的启动日志做了自动检查，其中 `draft_model`、`context_size=32768`、`gpu_layers=42/42` 和 `flash_attention` 都在日志里直接验到了（无损组零冲突）；但 `draft_max`、`spec_type` 和 `-lzm` 这三项，`llama-server` 启动时本身不打印字面回显，所以我们按规矩标成日志未直接证实，它们确实起了作用的证据来自实测曲线本身：`k=1..4` 的倒 U 速度变化、内存随 `k` 递增，以及 `-lzm off` 那一下 `+10.55 GiB` 的加载尖峰。

再说这次没测到的三块场景，别直接套上面的结论：

1. `64K` / `128K` 超长上下文的 prefill 和 decode（`context-speed`）。上下文翻倍以后 KV Cache 会跟着变大，到那时候 `q8_0` 量化划不划算得重测。
2. `-b` / `-ub` 批处理大小对长文本预填充速度的影响。
3. Windows / Linux 独立显卡平台。独显的显存上限和带宽结构跟 Apple Silicon 统一内存不是一回事，MTP 和 `-lzm` 的内存账要单独算。

总之，在 64 GiB Mac 上拿 `llama.cpp b13171` 跑 `Qwen4-35B-A3B` 32K，把 `mtp-Qwen4-35B-A3B-Q8_0.gguf` 挂上、步数设成 `2` 就拿到了绝大部分收益，剩下那堆参数放心交给默认值就好。

---

参考链接

[1] AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF: https://huggingface.co/AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF
[2] unsloth/Qwen4-35B-A3B-GGUF（含 MTP/ 草稿权重）: https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF
[3] ggml-org/Qwen4-35B-A3B-GGUF: https://huggingface.co/ggml-org/Qwen4-35B-A3B-GGUF
[4] llama.cpp 官方仓库: https://github.com/ggml-org/llama.cpp
[5] InferYard 评测工具: https://github.com/evolocal/inferyard
