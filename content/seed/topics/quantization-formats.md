---
slug: quantization-formats
name: 量化与模型格式入门：GGUF、GPTQ、FP8、MLX
kicker: 技术方案
summary: 模型装不装得下看内存容量，跑得快不快看内存带宽，两者都直接受权重位宽影响。本文讲清各精度位宽的内存算法、GGUF 与 GPTQ/AWQ/FP8/MLX 的引擎归属，以及按内存挑档位的方法。
updatedAt: "2026-12-13"
---

## 这篇解决什么问题

在 [[tool:hugging-face]] 搜索同一个开源模型，往往会跳出一串后缀各异的仓库：`-GGUF`、`-AWQ`、`GPTQ`、`FP8`，或是 `-4bit`、`-mlx`。

它们大多是同一份基座权重的不同量化与封装版本。下错格式，花半小时拉下来的权重在本地引擎里根本打不开；选对档位，一台常规笔记本也能流畅运行。

本文集中回答三个问题：

1. 为什么要做量化，参数位宽如何同时决定内存占用与生成速度？
2. `GGUF`、`GPTQ`、`AWQ`、`FP8`、`MLX` 分别归属哪个推理引擎生态？
3. 如何读懂 `Q4_K_M`、`IQ4_XS` 等命名后缀，并按可用内存挑出合适档位？

## 先弄清几个概念

### 位宽与内存的两道关卡

模型文件里占体积的主体是训练得到的参数权重（名称中的 `7B` 即约 70 亿个参数）。每个参数的**位宽（bit-width）**决定了它占用多少字节：

- **BF16 / FP16**：16 位浮点数，每参数占 2 字节。
- **FP8 / INT8**：8 位浮点数或 8 位整数，每参数名义占 1 字节。
- **INT4**：4 位整数，每参数名义占 0.5 字节。

其中整数权重需要搭配额外的缩放因子（scale）才能还原为近似浮点数，因此实际文件体积会略高于名义位宽。所谓**量化**，就是把 16 位高精度权重压缩为 8 位、4 位甚至更低位宽，以可控的精度折损换取两项收益：

- **跨过容量门槛**：模型权重需完整放入显存（独立显卡）或系统内存（Apple Silicon 与纯 CPU）。一旦溢出到磁盘交换空间（Swap），推理延迟会急剧恶化。
- **突破带宽上限**：逐 token 解码阶段每吐出一个词，引擎都要将全部激活权重从内存读取一遍，属于典型的内存带宽受限（memory-bound）操作。位宽减半后，相同内存带宽在单位时间内可搬运约两倍的参数，直接提升出字速度。

### 内存占用的估算方法

静态权重体积可按 `参数量 × 每参数字节数` 估算。以 7B 模型为例：

| 位宽 | 每参数名义字节数 | 7B 权重估算体积 |
| --- | --- | --- |
| BF16 / FP16 | 2 | 约 14 GB |
| FP8 / INT8 | 1 | 约 7 GB |
| INT4 | 0.5 | 约 3.5 GB |

实际推理时，除静态权重外还需额外计入两部分内存：

- **KV Cache**：缓存历史上下文中间键值状态的内存，随上下文窗口拉长而线性增长。
- **运行时开销**：推理引擎自身的计算缓冲区与临时张量空间。

因此，拿 8 GB 显存去装 7 GB 的权重并不宽裕，必须为上下文与运行时开销预留余量。

## 方案对比

### 主流格式与引擎生态对照

| 格式 | 主要归属引擎生态 | 典型位宽 | 硬件要求 | 适用人群 | 获取渠道 |
| --- | --- | --- | --- | --- | --- |
| GGUF | [[tool:llama-cpp]] 及其衍生工具（[[tool:ollama]]、[[tool:lm-studio]]、[[tool:koboldcpp]]） | F16、Q8_0、Q4_K 系、IQ 系、MXFP4 | CPU、Apple Silicon、NVIDIA、AMD、Intel 均有后端 | 单机交互、希望跨平台直接加载的用户 | Hugging Face 带 `GGUF` 标签的仓库 |
| GPTQ | [[tool:vllm]]、[[tool:sglang]] | 常见 4-bit | vLLM 兼容表：NVIDIA Volta 至 Hopper、Intel GPU、x86 CPU | 已部署 vLLM 或 SGLang 服务的用户 | Hugging Face 名称含 `GPTQ` 的仓库 |
| AWQ | [[tool:vllm]]、[[tool:sglang]] | 4-bit | vLLM 兼容表：NVIDIA Turing 至 Hopper、Intel GPU、x86 CPU | 同上 | Hugging Face 名称含 `AWQ` 的仓库 |
| FP8 / INT4 | [[tool:vllm]]、[[tool:tensorrt-llm]]、[[tool:sglang]] | 8 位浮点、4 位整数 | FP8 需 NVIDIA Ada / Hopper 或受支持的 AMD GPU | 拥有较新显卡、承担并发推理服务的场景 | Hugging Face 名称含 `FP8` 的仓库 |
| MLX | `mlx-lm`、[[tool:lm-studio]] 内置 MLX 引擎 | 常见 4-bit | Apple Silicon | Mac 本地运行与微调用户 | Hugging Face 上的 `mlx-community` 组织 |

### 各格式机制与兼容细节

- **GGUF（llama.cpp 生态格式）**：GGUF 是专为 GGML 及衍生执行器设计的单文件容器，将权重、分词器（Tokenizer）与模型元数据打包在同一文件中，支持通过 `mmap` 直接映射加载。原生支持它的包括 [[tool:llama-cpp]]、[[tool:ollama]]（支持通过 Modelfile 导入本地 GGUF）、[[tool:lm-studio]] 与 [[tool:koboldcpp]]；[[tool:vllm]] 虽提供独立插件加载 GGUF，但官方明确标注为“高度实验性、未经充分优化”。GGUF 内部的量化编码主要分三代：
  - **传统类型（Legacy）**：如 `Q4_0`、`Q5_1`、`Q8_0`。
  - **k-quant 系列**：`Q2_K` 至 `Q8_K`。以 `Q4_K` 为例，每 256 个权重组成一个超级块、内分 8 个带独立缩放参数的子块，实际平均位宽约为 4.5 bit/权重。
  - **i-quant 系列**：`IQ1_S` 至 `IQ4_XS`，采用非线性向量量化，专为 2–4 bit 低位宽区间设计（如 `IQ4_XS` 约为 4.25 bit/权重）。
- **重要性矩阵（imatrix）**：由 `llama-imatrix` 基于目标模型与一段校准文本生成的重要性统计文件，用于在量化时保护敏感权重、压低精度损失。`llama.cpp` 的量化与 `imatrix` 工具文档均未硬性规定哪些档位必须搭配它。
- **GPTQ 与 AWQ（服务端校准式低位宽格式）**：两者均属于基于校准样本（Calibration）的后训练权重量化——先喂入一批样本统计激活分布，再决定权重取整方式（AWQ 全称为 Activation-aware Weight Quantization）。主力加载引擎为 [[tool:vllm]] 与 [[tool:sglang]]。工具链方面，早期常用的 `AutoAWQ` 已于 2025 年 5 月归档停更；目前常用 `GPTQModel` 制作并导出兼容 vLLM 与 SGLang 的 GPTQ / AWQ 权重。
- **FP8（面向新一代显卡的 8 位浮点）**：依赖底层硬件原生指令支持。在 [[tool:tensorrt-llm]] 官方支持矩阵中，FP8 仅覆盖 Hopper 与 Ada 架构，不包含 Ampere；vLLM 兼容表则将 LLM Compressor 产出的 FP8 列在 NVIDIA Ada、Hopper 及部分 AMD GPU 上。
- **MLX（Apple Silicon 专用格式）**：[[tool:mlx]] 利用 Apple Silicon 的统一内存架构避免 CPU 与 GPU 间的数据拷贝。通过 `mlx_lm.convert -q` 可将 Hugging Face 原始权重转换为 4-bit MLX 格式（社区成品集中发布在 `mlx-community`），由 `mlx_lm.generate` / `mlx_lm.chat` 或 [[tool:lm-studio]] 的 MLX 引擎直接运行；Ollama 与 SGLang 文档也提及了在 Mac 端接入 MLX 的支持路径。

## 怎么选

### 读懂 Q4_K_M 等命名后缀

以最常见的 `Q4_K_M` 为例，可拆成四段理解：

- `Q`：表示已量化（Quantized）。
- `4`：名义位宽为 4-bit。
- `_K`：采用 k-quant 分块方案（前缀为 `IQ` 则代表 i-quant，无后缀如 `_0` 则代表早期传统方案）。
- `_M` / `_S` / `_L`：混合精度档位（Medium / Small / Large）。`llama-quantize` 默认会对关键张量混合更高位宽的 k-quant，只有显式传入 `--pure` 才会对全部张量强制使用同一种类型。以 Llama-3-8B 为例，`Q4_K_S` 体积为 4.37 GB，`Q4_K_M` 为 4.58 GB。

同理，`Q8_0` 代表传统方案的 8-bit 量化，`IQ4_XS` 代表 i-quant 体系下约 4.25 bit 的紧凑档位。查阅完整列表可对照 Hugging Face Hub 的 Quantization Types 文档或本地执行 `llama-quantize --help`（旧教程常引用的 `docs/quantization.md` 已从 `llama.cpp` 仓库移除）。

### 按内存容量挑档位的四步法

1. **核算可用内存**：独立显卡看空闲显存，Mac 与纯 CPU 机器看总内存扣除操作系统及常驻软件后的剩余空间。
2. **按真实位宽算权重**：使用 `参数量 × 实际位宽 ÷ 8`（例如 k-quant 的 4-bit 档按约 4.5 bit 计算，而非名义 4 bit）。
3. **预留上下文与运行时余量**：上下文窗口开得越长，KV Cache 占用越大，留给静态权重的上限就越紧。
4. **以仓库文件列表核验**：下载前直接查看 Hugging Face 仓库 Files 页标注的精确字节数。

### 分场景选型建议

- **单机桌面端日常使用（Mac、Windows 或 Linux）**：首选 GGUF 格式，从 `Q4_K_M` 起步，同一份文件可被 [[tool:llama-cpp]]、[[tool:ollama]] 与 [[tool:lm-studio]] 共用。内存吃紧时退至 `IQ4_XS` 或 `IQ3` 系列；内存充裕且追求质量可升至 `Q6_K` 或 `Q8_0`。
- **Apple Silicon Mac，追求原生效率**：可在 `mlx-community` 下载现成的 4-bit MLX 模型，用 `mlx_lm.chat` 或 [[tool:lm-studio]] 运行；也可与 GGUF 模型按需混用。
- **Linux 服务器配 NVIDIA 显卡，承担多路并发**：配合 [[tool:vllm]]、[[tool:sglang]] 或 [[tool:tensorrt-llm]]，选择 `FP8`、`AWQ` 或 `GPTQ` 权重；下载前先对照引擎的显卡架构兼容表。
- **可用内存不足 8 GB 的紧凑设备**：先核算下限——例如 7B 模型采用 `IQ4_XS` 仅权重就需约 3.7 GB（`70 亿 × 4.25 ÷ 8`），叠加上下文后若仍捉襟见肘，应直接换用 3B–4B 等更小参数量的模型，而非把 7B 强行压到极低位宽。

选定格式后，引擎安装与服务配置见 [[topic:inference-engines]]，各硬件平台的内存边界见 [[topic:hardware-guide]]。

## 常见误区

**以为 `Q4_K_M` 严格等于每参数 4 bit**：受分块缩放因子与关键层混合精度影响，`Q4_K_M` 实际平均约 4.5 bit/权重以上。按每参数 0.5 字节死算会低估体积，应以仓库标注的实际文件大小为准。

**觉得位宽压得越低越划算**：位宽越低，困惑度（Perplexity）劣化越明显。在 `llama-quantize` 给出的 Llama-3-8B 参考数据中，相对半精度的困惑度增量在 `Q8_0` 下仅约 `0.003`，`Q4_K_M` 约 `0.18`，而旧式 `Q4_0` 达到约 `0.47`。降到 4-bit 以下时，建议用自己的实际任务先测几题。

**把 GGUF 当成一种量化算法**：GGUF 是模型容器格式而非单一算法，内部既能封装未压缩的 `F16` 权重，也能封装 `Q8_0` 或 `IQ2_XS`。看到 `.gguf` 只能说明引擎打得开，具体精度与体积仍取决于文件名里的量化档位后缀。

**下载了 GPTQ 或 AWQ 模型想直接喂给 Ollama**：量化格式与推理引擎强绑定。`llama.cpp` 家族主要读取 GGUF；GPTQ 与 AWQ 则面向 vLLM、SGLang 等服务端引擎。下载前务必先确认引擎支持的格式清单。

**以为显存刚好等于权重文件大小就能跑满上下文**：除静态权重外，KV Cache 与运行时缓冲区同样消耗显存。若上下文较长导致显存吃紧，部分引擎支持对 KV Cache 本身做量化（例如 Ollama 文档说明将 KV Cache 量化为 `q8_0` 可省约一半内存、`q4_0` 可省约四分之三，但会伴随一定精度损失）。

## 延伸阅读

- [GGUF 文件格式说明](https://github.com/ggml-org/ggml/blob/master/docs/gguf.md)：`ggml` 官方规范，说明单文件结构、`mmap` 映射与元数据布局。
- [Hugging Face Hub：GGUF](https://huggingface.co/docs/hub/gguf)：Quantization Types 对照表，详解 `Q4_K`、`IQ4_XS` 等类型的分块结构与实际位宽。
- [llama-quantize 说明](https://github.com/ggml-org/llama.cpp/blob/master/tools/quantize/README.md)：量化命令行工具文档，包含 `--imatrix`、`--pure` 等参数说明。
- [llama-quantize 帮助文本源码](https://github.com/ggml-org/llama.cpp/blob/master/tools/quantize/quantize.cpp)：各量化档位体积与困惑度增量的参考数据出处。
- [llama-imatrix 说明](https://github.com/ggml-org/llama.cpp/blob/master/tools/imatrix/README.md)：重要性矩阵校准数据的生成方式。
- [llama.cpp 构建文档](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md)：GGUF 生态支持的完整硬件后端列表。
- [vLLM 量化概览](https://docs.vllm.ai/en/latest/usage/quantization/)：各量化方案与 GPU 架构世代的兼容性矩阵。
- [vLLM 加载 GGUF](https://docs.vllm.ai/en/latest/usage/quantization/gguf.html)：vLLM 对 GGUF 实验性支持状态的说明。
- [SGLang 量化文档](https://github.com/sgl-project/sglang/blob/main/docs/docs/advanced_features/quantization.mdx)：分硬件平台列出的受支持量化方法。
- [TensorRT-LLM 支持矩阵](https://nvidia.github.io/TensorRT-LLM/reference/support-matrix.html)：NVIDIA 各代架构支持的数值精度与系统要求。
- [mlx-lm](https://github.com/ml-explore/mlx-lm)：Apple Silicon 上 MLX 模型的转换、量化与推理工具。
- [GPTQModel](https://github.com/ModelCloud/GPTQModel)：当前主流的 GPTQ / AWQ 量化制作工具与部署说明。
- [AutoAWQ（已归档）](https://github.com/casper-hansen/AutoAWQ)：早期 AWQ 量化实现，仓库已于 2025 年 5 月停止维护。
- [NVIDIA：Inference Optimization](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)：解析大模型解码阶段为何受内存带宽限制。
