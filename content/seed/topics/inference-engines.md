---
slug: inference-engines
name: 本地大模型推理方案怎么选
kicker: 技术方案
summary: llama.cpp、Ollama、LM Studio、vLLM、SGLang 与 MLX 并不在同一抽象层。本文拆解推理引擎的核心职责，按单机交互与并发服务、硬件后端与模型格式梳理各自定位，并给出分场景选型建议。
updatedAt: "2026-12-13"
---

## 这篇解决什么问题

搜索“本地跑大模型用什么工具”，常见答案往往把 `llama.cpp`、Ollama、LM Studio、vLLM、SGLang、MLX、TensorRT-LLM、ONNX Runtime 和 ExecuTorch 混在同一张清单里。它们都被称为“推理方案”，但所处层级、目标硬件与服务形态并不相同，不能直接互相替代。

本文厘清四件事：推理引擎到底承担哪些工作，单人本机交互与多客户端并发服务有何本质差异，各方案分别面向哪类硬件、读取哪种模型格式。读完后，你可以根据手头设备与用途排除大部分无关选项，把候选收敛到两三个工具。

尚未在本机跑过任何模型的读者，建议先读 [[topic:getting-started]]。

## 先弄清几个概念

### 推理引擎负责什么

静态模型文件只包含训练好的参数权重。推理引擎要把它变成可交互的生成服务，核心承担四项工作：

- **加载权重**：解析模型文件结构，将权重解包并载入系统内存或显卡显存。
- **硬件算子实现**：针对 CPU 指令集、NVIDIA CUDA、Apple Metal 等具体硬件编写矩阵乘法与注意力算子。同一模型在不同设备上的速度差异，很大程度取决于算子后端成熟度。
- **管理 KV Cache**：缓存已处理 token 的中间键值状态，避免每生成一个新 token 都重算整段输入。KV Cache 随上下文增长而扩张，是显存管理的核心对象（例如 vLLM 采用 PagedAttention 分块管理）。
- **批处理调度（Batching）**：将多个并发请求合并为同一批次并行计算，提高硬件利用率。

一次文本生成分为两个阶段：**prefill（预填充）**一次性并行处理输入提示词，决定首字延迟（TTFT）；**decode（解码）**逐个生成后续 token，决定出字速度。decode 阶段属于典型的内存带宽受限（memory-bound）操作，权重搬运速率直接主导生成延迟。

### 单机交互与并发服务

本地推理存在两种截然不同的负载形态：一种是**单人本机交互**，同一时刻通常只有一个请求，核心关注首字响应与单路出字速度；另一种是**多路并发服务**，多个客户端同时请求，核心关注单位时间的总吞吐量。

服务端引擎围绕高并发吞吐设计了三类核心机制：

- **连续批处理（Continuous Batching）**：单个请求生成完毕即刻移出当前批次，新请求随时插入，无需等待整批对齐结束。
- **前缀缓存（Prefix Caching）**：多个请求共享相同前缀（如长系统提示词）时，直接复用已计算的 KV Cache。
- **分页显存管理**：以 vLLM 的 PagedAttention 为代表，按页动态分配 KV Cache，减少显存碎片。

在单用户桌面场景下，没有并发批次可拼，也很少跨请求复用公共前缀，上述机制几乎不产生收益。相反，服务端引擎往往附带更严苛的环境要求（如 vLLM 不原生支持 Windows，TensorRT-LLM 仅支持 Linux）。因此，服务器高吞吐引擎搬到个人电脑上未必更合适。

### 硬件范围、封装层级与聊天界面

硬件平台直接决定可选引擎范围（具体硬件采购与内存估算见 [[topic:hardware-guide]]）：

- **CPU 与 Apple Silicon**：Mac 的 CPU 与 GPU 共享统一内存，MLX 数组直接驻留在共享内存池中，跨处理器运算无需拷贝数据；主力方案是 `llama.cpp` 系（CPU、Metal）与 MLX。
- **NVIDIA CUDA**：生态支持最完整，`llama.cpp`、vLLM、SGLang、TensorRT-LLM 均提供成熟后端。
- **其他 GPU 与 NPU**：`llama.cpp` 提供 Vulkan、HIP（AMD）、SYCL（Intel）、CANN（昇腾 NPU）、OpenVINO（Intel）等后端；SGLang 与 vLLM 各自支持部分 AMD、Intel 与 TPU 平台；ONNX Runtime 与 ExecuTorch 则分别通过执行提供方（Execution Provider）和 delegate 机制覆盖移动端与端侧芯片。

按封装层级，常见方案可分为三类：

- **桌面端一体工具**：[[tool:ollama]] 与 [[tool:lm-studio]]，内置引擎、模型下载与默认参数配置，安装后即可使用。
- **底层库与服务框架**：[[tool:llama-cpp]]、[[tool:mlx]]、[[tool:vllm]]、[[tool:sglang]]、[[tool:tensorrt-llm]]，需自行准备编译或 Python 环境，换取细粒度性能调优与并发服务能力。
- **端侧与跨平台运行时**：[[tool:onnx-runtime]] 与 [[tool:executetorch]]，要求先将模型转换或导出为专用格式，换取手机、嵌入式开发板与跨系统部署能力。

此外，**聊天界面与推理引擎属于上下游两层**。[[tool:open-webui]] 等前端自身不执行模型推理，而是通过 HTTP 接口调用后端引擎（最常见的是 OpenAI 兼容接口，如 LM Studio 默认 `http://localhost:1234/v1`，Ollama 默认 `http://localhost:11434/v1`）。Open WebUI 可自动发现本机 Ollama，接入其他引擎只需填入接口地址与密钥。

## 方案对比

### 九种推理方案总览

下表仅收录官方文档已核实的信息，官方资料未明确说明的项目标为“未核实”。

| 方案 | 定位 | 主要目标硬件 | 支持的模型格式 | 适用负载 | 上手门槛 | 许可证 |
|---|---|---|---|---|---|---|
| [[tool:llama-cpp]] | C/C++ 推理库，自带服务端 | CPU、Apple Metal、NVIDIA CUDA、AMD HIP、Vulkan 等 | GGUF | 单机为主，服务端支持多槽并行 | 需编译或下载预编译包 | MIT |
| [[tool:ollama]] | 基于 `llama.cpp` 的本地运行环境，含模型库与 API | CPU、Apple Metal、NVIDIA、AMD（ROCm）、Vulkan | GGUF；支持从 safetensors 导入 | 单机交互与本机接口 | 低，单条命令启动 | MIT |
| [[tool:lm-studio]] | 桌面应用，集成模型检索、对话与本地接口 | macOS、Windows、Linux；Apple Silicon 另配 MLX 引擎 | GGUF；Apple Silicon 另支持 MLX | 单机交互，可开启 OpenAI 兼容接口 | 低，纯图形界面 | 桌面端专有；`lms` CLI 为 MIT |
| [[tool:mlx]] | Apple 数组计算框架，由 MLX LM 提供文本生成与微调 | Apple Silicon | Hugging Face safetensors，可转 4-bit | 单机交互；自带轻量服务（官方不建议用于生产） | 需 Python 环境 | MIT |
| [[tool:vllm]] | 高吞吐并发推理与服务引擎 | NVIDIA、AMD、Intel GPU，x86 / ARM / PowerPC CPU | Hugging Face 权重、GPTQ、AWQ、FP8 等；GGUF 为实验性 | 并发服务 | 需 Linux 与 Python 环境 | Apache-2.0 |
| [[tool:sglang]] | 高吞吐大模型与多模态服务框架 | NVIDIA、AMD、Intel Xeon、TPU、昇腾 NPU 等 | FP8、AWQ、GPTQ、GGUF 等 | 并发服务 | 需 Python 环境，常以 Docker 部署 | Apache-2.0 |
| [[tool:tensorrt-llm]] | NVIDIA 推理优化库，自带 `trtllm-serve` | NVIDIA GPU（Ampere 及更新架构） | FP8、FP4、GPTQ、AWQ | 并发服务与低延迟推理 | 需 Linux，模型须按指定格式准备 | Apache-2.0 |
| [[tool:onnx-runtime]] | 跨平台推理运行时，GenAI 接口负责文本生成 | CPU、CUDA、DirectML、CoreML、QNN、XNNPACK 等 | ONNX | 视上层宿主应用而定 | 需先将模型转换为 ONNX | MIT |
| [[tool:executetorch]] | PyTorch 官方端侧推理栈 | 手机与嵌入式芯片（XNNPACK、Core ML、Qualcomm 等） | 导出的 `.pte` 文件 | 设备端本地调用 | 需执行 PyTorch 导出流程 | BSD |

### 模型格式支持矩阵

模型格式是选型的前置硬约束：引擎必须支持手头的权重封装格式才能加载。`GGUF` 属于 `llama.cpp` 生态格式；`GPTQ`、`AWQ`、`FP8` 的原理与差异见 [[topic:quantization-formats]]。各方案对主流格式的官方支持状态如下：

| 方案 | GGUF | GPTQ | AWQ | FP8 |
|---|---|---|---|---|
| llama.cpp | 原生格式，其他格式需先转换 | 未核实 | 未核实 | 未核实 |
| Ollama | 支持，可直接导入 | 未核实 | 未核实 | 未核实 |
| LM Studio | 支持 | 未核实 | 未核实 | 未核实 |
| MLX LM | README 未提及 | 未核实 | 未核实 | 未核实 |
| vLLM | 实验性支持，需另装插件 | 支持 | 支持 | 支持 |
| SGLang | 支持（限 NVIDIA、昇腾；AMD 不支持） | 支持（NVIDIA 上走 `gptq_marlin`） | 支持 | 支持 |
| TensorRT-LLM | 量化文档未提及 | 支持（W4A16、W4A8） | 支持（W4A16、W4A8） | 支持 |

注：ONNX Runtime 与 ExecuTorch 分别使用独立的 `.onnx` 与 `.pte` 格式，均需提前转换导出，故未列入上表。

## 怎么选

- **单人在个人电脑上交互使用**：单请求场景优先看首字响应与易用性。希望图形化管理选 [[tool:lm-studio]]；习惯终端或需给外部插件提供本地接口选 [[tool:ollama]]（两者底层均基于 `llama.cpp`）。若使用 Apple Silicon 且希望在 Python 脚本中直接调用或微调，可选 MLX LM。
- **Linux 服务器配 NVIDIA 显卡，向多人或多程序提供并发接口**：选择 [[tool:vllm]] 或 [[tool:sglang]]。两者均提供 OpenAI 兼容接口与前缀缓存；其中 vLLM 要求 NVIDIA 显卡计算能力（Compute Capability）在 7.5 及以上，若部署在昇腾等非 NVIDIA 平台，建议先核对 SGLang 量化文档中的硬件支持矩阵。
- **NVIDIA 显卡上追求更低单次延迟，且有工程维护能力**：选择 [[tool:tensorrt-llm]]，通过 `trtllm-serve` 暴露 OpenAI 兼容接口。前置条件是 Linux 系统与 Ampere 及更新架构显卡，并提前将模型准备为 W4A16 AWQ 或 FP8 等受支持格式（注意官方支持矩阵中 Ampere 架构不支持 FP8）。
- **将模型嵌入手机 App 或端侧设备**：PyTorch 原生模型优先选 [[tool:executetorch]]，用 `torch.export` 导出为 `.pte` 文件后交给 XNNPACK、Core ML 或 Qualcomm delegate 执行；已有现成 ONNX 模型且需跨系统复用则选 [[tool:onnx-runtime]]（Windows 可走 DirectML，骁龙平台可走 QNN，注意其 `generate()` 接口在文档中仍标为 preview）。
- **无独立显卡，或使用非 NVIDIA 显卡**：优先留在 [[tool:llama-cpp]] 生态。其后端覆盖 CPU、Vulkan、AMD 与 Intel，并提供预编译二进制包；vLLM 虽有 CPU 构建分支，但官方定位为基础推理与服务，且在 x86 平台上推荐使用具备 AVX-512 指令集的处理器。

## 常见误区

**以为 vLLM、SGLang 更高级，在个人电脑上跑一定更快**：这两者专为高并发吞吐设计，主要面向 Linux 与服务器显卡（vLLM 不原生支持 Windows），且 vLLM 对 GGUF 的支持仍标为“高度实验性、尚未充分优化”。单人单请求交互没有批次可排，用 Ollama、LM Studio 或 `llama.cpp` 反而更直接高效。

**以为同一份模型文件放到任何引擎都能直接打开**：模型格式决定引擎边界。GGUF 对应 `llama.cpp` 家族；vLLM、SGLang 与 TensorRT-LLM 主要读取 Hugging Face 原始权重及 GPTQ、AWQ、FP8 量化版本；ONNX Runtime 与 ExecuTorch 各有独立格式。下载权重前应先确认目标引擎支持的格式清单。

**把 Ollama、LM Studio 与 llama.cpp 当成三种并列的底层引擎**：Ollama 与 LM Studio 都是建立在 `llama.cpp` 之上的产品化封装（LM Studio 在 Apple Silicon 上额外集成了 MLX 引擎），核心推理算子仍由底层引擎提供。

**以为装了聊天前端就自带推理能力**：前端界面与推理引擎相互独立。除捆绑 Ollama 的 `:ollama` 容器镜像外，Open WebUI 本身不包含模型运行时，必须先在本机或内网启动 Ollama、LM Studio 本地服务或 `llama serve`。

**想用 CPU 版 vLLM 直接替代 llama.cpp**：vLLM 的 CPU 后端仅提供基础推理支持，x86 下还依赖 AVX-512 指令集；而 `llama.cpp` 将 CPU 视为基线目标，针对 ARM、AMD 与 Intel 提供了完备的指令集加速选项，在个人电脑上跑纯 CPU 小模型链路更短。

## 延伸阅读

- [llama.cpp 仓库](https://github.com/ggml-org/llama.cpp)：项目定位、快速上手命令及提供 OpenAI 兼容接口的 `llama serve` 说明。
- [llama.cpp 构建文档](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md)：完整硬件加速后端与编译选项清单。
- [vLLM 仓库](https://github.com/vllm-project/vllm)：核心特性与受支持硬件平台总览。
- [vLLM 安装：GPU](https://docs.vllm.ai/en/latest/getting_started/installation/gpu.html)：GPU 计算能力门槛及不原生支持 Windows 的说明。
- [vLLM：GGUF 支持](https://docs.vllm.ai/en/latest/features/quantization/gguf.html)：GGUF 实验性支持状态与插件安装方式。
- [SGLang 文档](https://docs.sglang.io/)：框架定位、快速上手与各硬件平台部署指南。
- [SGLang：量化](https://docs.sglang.io/docs/advanced_features/quantization.md)：分硬件平台列出的量化方法支持表。
- [MLX 仓库](https://github.com/ml-explore/mlx) 与 [MLX LM 仓库](https://github.com/ml-explore/mlx-lm)：Apple Silicon 共享内存数组设计与文本生成、微调工具。
- [MLX LM 服务端说明](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/SERVER.md)：内置轻量 HTTP 接口形态及非生产用途提示。
- [TensorRT-LLM 支持矩阵](https://nvidia.github.io/TensorRT-LLM/reference/support-matrix.html)：受支持的 GPU 架构、操作系统与各架构可用精度。
- [trtllm-serve 命令](https://nvidia.github.io/TensorRT-LLM/commands/trtllm-serve/trtllm-serve.html)：OpenAI 兼容服务端启动参数与端点说明。
- [ONNX Runtime：执行提供方](https://onnxruntime.ai/docs/execution-providers/)：全部硬件执行提供方（Execution Provider）清单。
- [ONNX Runtime generate() API](https://onnxruntime.ai/docs/genai/)：GenAI 接口的 preview 状态与支持范围。
- [ExecuTorch 文档](https://docs.pytorch.org/executorch/)：端侧导出流程与硬件 delegate 架构。
- [ExecuTorch：LLM 入门](https://docs.pytorch.org/executorch/main/llm/getting-started.html)：将大语言模型导出为 `.pte` 的两条路径。
- [NVIDIA：LLM 推理优化基础](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)：prefill、decode 与动态批处理机制详解。
