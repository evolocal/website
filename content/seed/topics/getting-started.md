---
slug: getting-started
name: 新手入门：从零跑通第一个本地模型
kicker: 入门路线
summary: 围绕“电脑能不能跑、先装哪个软件、第一个模型怎么选”三个问题，讲清参数量、量化与上下文等核心概念，对比 LM Studio 与 Ollama 的上手流程，并按硬件配置给出选型起点。
updatedAt: "2026-12-13"
---

## 这篇解决什么问题

第一次在个人电脑上运行本地大模型，最容易被一串术语拦在门外：`llama.cpp`、`GGUF`、`7B`、`Q4`、`KV Cache`。这些概念各自对应一个具体环节，但上手阶段不必一次全部吃透。

本文只解决三个起步问题：

- 手头的电脑能不能跑，大概能装下多大的模型？
- 第一个软件装什么、怎么跑起来？
- 第一个模型该选哪个？

服务端部署、模型微调与本地知识库不在本文展开，文末列出了后续进阶路线。

先看跑通后的实际形态：在一台 16 GB 内存的笔记本上安装一个桌面软件、下载一个几 GB 的模型文件，断网状态下就能直接与模型对话，全程无需编写代码。硬件配置决定响应快慢，但操作流程一致。

## 先弄清几个概念

- **参数量（B）**：`B` 代表十亿（billion），`7B` 即约 70 亿个训练参数。通常同代模型参数越多，处理复杂任务的能力越强，占用的内存也越大。
- **模型体积估算**：可用 `模型文件大小 ≈ 参数量 × 每参数字节数` 粗略估算。16 位浮点数（FP16 / BF16）每参数占 2 字节，4-bit 量化约占 0.5 字节；因此一个 8B 模型的 16-bit 版本约 16 GB，4-bit 版本约 4 GB。该算式只计入模型权重，未包含运行时缓冲区与 KV Cache，选型时需预留内存余量。
- **量化**：将参数精度从 16 位压缩到更低位宽（如文件名常见的 `Q4`、`Q8`），以少量质量折损换取更小的文件体积与内存占用。不同量化格式的差异见 [[topic:quantization-formats]]。
- **上下文窗口**：模型单次在内存中可读取与关联的最大文本长度，按 token 计数（英文中一个 token 大致对应一个词或词根）。
- **生成速度（token/s）**：每秒输出的 token 数量，直接决定回答是逐字慢速蹦出还是流畅生成。
- **统一内存**：Apple Silicon 芯片的 Mac 让 CPU 与 GPU 共享同一块物理内存，因此 Mac 主要看总内存容量；配备独立显卡的 Windows 或 Linux 主机则主要看显卡显存（VRAM）容量。
- **推理引擎**：负责加载模型权重并计算下一个 token 的底层程序。[[tool:lm-studio]] 与 [[tool:ollama]] 都在底层引擎之上封装了模型下载与交互入口；各引擎的边界与取舍见 [[topic:inference-engines]]。

## 方案对比

首次上手，[[tool:lm-studio]] 和 [[tool:ollama]] 是路径最短的两款工具：

| 维度 | LM Studio | Ollama |
|---|---|---|
| 上手方式 | 打开桌面应用，在图形界面内搜索、下载并对话 | 终端执行 `ollama run <模型名>`，本地无该模型时自动下载 |
| 图形界面 | 内置完整聊天界面与模型管理页 | 以命令行为主；托盘应用提供基础设置，完整聊天界面需另配 |
| 支持系统 | macOS 14 及以上（仅 Apple Silicon）、Windows（x64 / ARM）、Linux | macOS、Windows 10 22H2 及以上、Linux，另提供 Docker 镜像 |
| 适用人群 | 希望全程用鼠标完成下载、配置与对话的用户 | 习惯终端操作，或需要供编辑器、知识库等外部软件调用的用户 |

### LM Studio 上手步骤

1. 前往官网下载对应系统的安装包（macOS 要求 Apple Silicon 芯片与 macOS 14 及以上版本，不支持 Intel 芯片 Mac）。
2. 启动应用，切换到 **Discover** 标签页（快捷键 `⌘+2` 或 `Ctrl+2`）。
3. 输入模型关键词、`用户名/模型名`，或直接粘贴 Hugging Face 模型链接进行检索。
4. 同一模型通常提供 `Q3`、`Q4`、`Q8` 等多个量化档位；硬件容量允许时，优先选择 4-bit 或更高位宽版本。
5. 切回 **Chat** 标签页，在顶部加载器中选中刚下载的模型即可开始对话。

### Ollama 上手步骤

1. 前往 `ollama.com/download` 下载安装包；macOS 与 Linux 也可在终端执行 `curl -fsSL https://ollama.com/install.sh | sh`。
2. 运行 `ollama run <模型名>`，本地尚未缓存该模型时会自动拉取并进入交互对话。
3. 输入 `/bye` 退出当前对话。
4. 日常管理常用三条命令：`ollama pull <模型名>` 仅下载模型，`ollama ls` 查看本地已下载模型，`ollama ps` 查看运行中的模型及其在 GPU / CPU 上的分配比例。

### 第一次用选哪个

不想接触命令行，直接选 LM Studio，搜索、下载、调参与对话都在同一窗口完成。后续打算把本地模型接入代码编辑器或本地知识库，优先选 Ollama，安装后即在本机暴露标准 HTTP 接口。拿不准时，可先用 LM Studio 跑通完整体验，有接口调用需求时再装 Ollama。

## 怎么选

### 按电脑配置定模型量级

- **Apple Silicon Mac**：以总内存为准。LM Studio 建议配备 16 GB 以上内存；8 GB 机型仅适合运行数 B 规模的小模型，且需调小上下文长度。按经验量级参考：8 GB 内存跑 1–4B 模型；16 GB 可将 7–8B 的 4-bit 模型（权重约 4 GB）作为日常主力；32 GB 及以上可尝试 14B 至 30B 级别的 4-bit 模型。实际能否流畅运行以具体文件体积为准。
- **配备独立显卡的 Windows / Linux 主机**：以独立显存为准（LM Studio 建议至少 4 GB 独显）。模型能完整装入显存时推理速度最佳，`ollama ps` 会显示 `100% GPU`；超出显存后部分网络层会回退到系统内存与 CPU 运算，生成速度随之下降。量级参考：4 GB 显存选 1–4B 小模型，8–12 GB 显存选 7–8B 的 4-bit 模型，16 GB 以上可运行 14B 等中型模型。硬件支持上，Ollama 原生支持 NVIDIA，通过 ROCm 支持部分 AMD 显卡，其余显卡走 Vulkan 后端。
- **仅核显或纯 CPU 机器**：可以运行，但宜控制在 1–4B 的 4-bit 小模型（例如 [[tool:phi]] 家族 3.8B 的 `phi-4-mini-instruct`）。逐 token 生成（decode）阶段受内存带宽限制，系统内存的数据搬运速率决定了出字上限；若追求 7–8B 及以上模型的交互体验，通常需要升级硬件。

### 第一个模型选哪个

先按上述硬件档位锁定参数量级，再按用途挑选模型家族（此处仅区分方向，不做排名）：

- **通用对话**：优先选择名称带 `Instruct` 的指令微调版。[[tool:gemma]] 提供面向端侧设备的轻量版（如 E2B、E4B）；[[tool:qwen]] 覆盖从端侧小模型到大型 MoE 的多档尺寸；[[tool:phi]] 主打小参数高密度路线。
- **代码辅助**：选择带 `Coder` 标识的编程专用模型，例如 [[tool:qwen]] 家族的 `Qwen3-Coder`。需要注意的是，Ollama 文档建议编程工具场景将上下文窗口设至至少 64000 token，这会增加内存占用。
- **中文任务**：先核对模型卡（Model Card）中的语种说明。例如 Qwen3 发布说明明确列出支持包括简体中文、繁体中文和粤语在内的 119 种语言与方言。

查询模型规格有两个常用入口：[[tool:hugging-face]] 模型页顶部元数据标明了开源许可证、任务类型及部分模型的参数量与上下文上限；Ollama 官方模型库则直接标注能力标签（如 `tools`、`vision`）、参数规模与更新时间。

### 跑通之后往哪走

已经能稳定完成本地对话后，可按目标场景继续深入：

- 评估换机或添置显卡：读 [[topic:hardware-guide]]。
- 让模型基于本地私有文档回答问题：读 [[topic:local-rag]]。
- 将模型接入编辑器或终端辅助写代码：读 [[topic:local-coding-agents]]。
- 在本机做文生图或局部重绘：读 [[topic:local-image-generation]]。
- 在本机做语音转写或配音合成：读 [[topic:local-speech]]。

## 常见误区

**参数量越大越好，直接下载最大版本**：模型一旦超出可用内存或显存，要么直接加载失败，要么将部分计算挤到 CPU 上导致速度骤降。应先按内存容量锁定参数量级，再在同档位内挑选量化版本与模型家族。

**模型文件多大，就只需要多少内存**：模型文件体积只代表静态权重，运行期间还需为 KV Cache 与引擎缓冲区分配内存，且调大上下文长度会直接增加内存消耗。选型时应为模型体积留出余量，或优先使用 4-bit 量化版本。

**Base 与 Instruct 版本随便选**：名称带 `Instruct` 或 `Chat` 的版本经过指令与对话对齐，会按提问作答；带 `Base` 的基座模型仅完成预训练，主要用于继续预训练或微调，直接对话往往只会续写文本。日常使用应选 `Instruct` 版本。

**以为对话窗口能记住整本长资料**：模型单次只能读取上下文窗口以内的内容。例如 Ollama 在显存小于 24 GiB 时默认上下文长度仅为 4k token；处理长文本前需手动调大上下文上限，并承担更高的内存开销。

**一看到生成慢，就断定电脑跑不动本地模型**：先用 `ollama ps` 或客户端状态栏检查模型是否完全驻留在 GPU 上。如果部分层落到了 CPU，换用参数更小或量化位宽更低的版本，使权重完整装入显存后，生成速度通常会明显恢复。

## 延伸阅读

- [LM Studio 系统要求](https://lmstudio.ai/docs/app/system-requirements)：macOS、Windows 与 Linux 的最低配置及推荐内存规格。
- [LM Studio：下载模型](https://lmstudio.ai/docs/app/basics/download-model)：Discover 标签页用法及 4-bit 量化档位选择建议。
- [Ollama Quickstart](https://docs.ollama.com/quickstart)：安装流程与 `ollama run` 快速上手命令。
- [Ollama GPU 文档](https://docs.ollama.com/gpu)：各厂商显卡支持范围与驱动要求。
- [Ollama 上下文长度](https://docs.ollama.com/context-length)：默认上下文窗口规则及调大后的内存影响。
- [Hugging Face：模型卡说明](https://huggingface.co/docs/hub/model-cards)：模型页面各元数据字段的含义。
- [Qwen3 发布说明](https://qwenlm.github.io/blog/qwen3/)：支持语种范围与各参数尺寸说明。
- [NVIDIA：LLM 推理优化基础](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)：解析 prefill 与 decode 两阶段机制及内存带宽瓶颈。
