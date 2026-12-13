---
slug: hardware-guide
name: 按硬件选型：Mac、NVIDIA、AMD 与纯 CPU
kicker: 技术方案
summary: 本地模型能不能装下取决于可用内存容量，生成快不快取决于内存带宽。本文按 Apple Silicon、NVIDIA、AMD、Intel、各家 NPU 与纯 CPU 六条硬件路线，梳理内存算法、软件后端与平台边界。
updatedAt: "2026-12-13"
---

## 这篇解决什么问题

“手头这台电脑能跑多大的模型？”“想在本地顺畅跑 AI，升级预算该花在哪？”

决定这两个问题答案的核心指标只有两项：**可用内存容量**与**内存带宽**。CPU 核心数或显卡峰值浮点算力（TFLOPS），往往都不是日常单机推理最先撞上的瓶颈。

本文按硬件平台逐一拆解 Apple Silicon、NVIDIA 独显、AMD 独显与大内存 APU、Intel 显卡、各家 NPU 以及纯 CPU：每类平台怎么核算真实可用内存、有哪些成熟推理后端、各自的硬性限制在哪里。具体显卡型号与驱动版本迭代较快，本文聚焦长期成立的判断方法。

## 先弄清几个概念

### 容量、带宽与算力的优先级

- **内存容量决定“装不装得下”**：模型权重连同上下文 KV Cache、运行时缓冲区，必须完整放入对应计算单元的内存池——独立显卡看显存（VRAM），Apple Silicon 看统一内存，纯 CPU 看系统内存。体积估算公式与 [[topic:quantization-formats]] 一致：`权重体积 ≈ 参数量 × 每参数字节数`，再预留上下文与运行时余量。
- **内存带宽决定“吐字快不快”**：逐 token 解码阶段每生成一个词，引擎都要把整份权重从内存完整读取一遍，属于内存带宽受限（memory-bound）操作。粗略估算理论上限：若权重占 4 GB、内存带宽为 100 GB/s，每秒最多完整读取 25 遍，生成速度上限就在 25 token/s 左右（实际速度还需扣除注意力与调度开销）；量化使权重减半，理论速度上限随之翻倍。
- **为什么显存比峰值算力更早见顶**：处理输入提示词（prefill）是矩阵乘矩阵，能充分吃满显卡计算核心；逐个吐字（decode）退化为矩阵乘向量，计算单元大量空闲等待数据搬运。一旦显存装不下，溢出层落回系统内存，每个 token 都要跨 PCIe 总线来回搬运，速度立刻断崖式下跌。

### 统一内存与底层软件栈

- **统一内存（Unified Memory）**：传统 PC 中 CPU 访问系统内存、独立显卡访问板载显存，跨设备需经总线拷贝；Apple Silicon 则让 CPU 与 GPU 直接共享同一物理内存池（`The CPU and GPU have direct access to the same memory pool`），无需重复拷贝权重。
- **硬件计算后端**：NVIDIA 对应 `CUDA`，AMD 对应 `ROCm` / `HIP`，Apple 对应 `Metal` 与 `MLX`，跨厂商通用图形计算可走 `Vulkan`。推理引擎能否跑满一块硬件，取决于它是否实现了对应后端。

## 方案对比

### 七类硬件平台总览

| 平台 | 可用内存形态 | 软件生态成熟度 | 常用推理引擎 | 选购与使用注意 |
| --- | --- | --- | --- | --- |
| Apple Silicon Mac | 统一内存（LM Studio 建议 16 GB 以上） | [[tool:llama-cpp]] 默认启用 Metal；MLX 原生适配 | [[tool:mlx]]、[[tool:llama-cpp]]、[[tool:lm-studio]]、[[tool:ollama]] | 系统对 GPU 可分配内存设有上限；LM Studio 不支持 Intel Mac |
| NVIDIA 独立显卡 | 板载显存（LM Studio 建议 Windows 至少 4 GB） | 最完善，桌面与并发服务引擎均优先适配 | `llama.cpp`（CUDA）、[[tool:vllm]]、[[tool:sglang]]、[[tool:tensorrt-llm]] | vLLM 与 TensorRT-LLM 要求 Linux 环境 |
| AMD 独立显卡 | 板载显存 | ROCm 官方支持部分 Radeon 型号；Windows 支持范围更窄 | `llama.cpp`（HIP / Vulkan）、Ollama、LM Studio | 购前务必核对 ROCm 或 Windows HIP SDK 官方兼容表 |
| 大内存 APU（如 Ryzen AI Max） | 共享系统内存（ROCm 文档标称最高 128 GB） | ROCm 官方已列入 Ryzen AI Max 300 系列 | `llama.cpp`、Ollama | 能装下大模型，但解码速度受系统内存带宽制约 |
| Intel 独立显卡与核显 | 独显看显存，核显共享系统内存 | `llama.cpp` 提供 SYCL 与 OpenVINO 后端；IPEX-LLM 已归档 | `llama.cpp`（SYCL、OpenVINO、Vulkan） | 轻薄本核显执行单元与带宽有限，仅适合小模型 |
| 各家 NPU | 共享系统内存 | 多经由 ONNX Runtime 执行提供方接入；`llama.cpp` 含部分后端 | [[tool:onnx-runtime]]、`llama.cpp`（OpenVINO / Hexagon） | 模型架构、量化位宽与上下文长度限制较多 |
| 纯 CPU | 系统内存 | 所有 GGUF 引擎均支持纯 CPU 推理 | `llama.cpp`、Ollama、LM Studio | 受系统内存带宽限制，适合小模型或非实时批处理 |

### 各平台软件栈与边界说明

- **Apple Silicon**：CPU 与 GPU 共用统一内存，选型只需看整机内存规格。`llama.cpp` 在 macOS 上默认开启 Metal 加速，[[tool:ollama]] 同样通过 Metal 调用 GPU，[[tool:lm-studio]] 则同时集成 `llama.cpp` 与 MLX 双引擎。需注意 GPU 并不能无上限吃满整机内存：Apple Metal 接口以 `recommendedMaxWorkingSetSize` 给出不影响系统性能的近似工作集上限（官方文档未规定固定比例）；MLX 文档说明可通过 `sudo sysctl iogpu.wired_limit_mb=<MB>` 调高允许锁定的内存上限（wired limit），但取值必须严格小于物理总内存。
- **NVIDIA**：消费级与工作站显卡的可用容量即板载显存，软件栈围绕 CUDA 构建。单人日常交互用 `llama.cpp` CUDA 后端、[[tool:ollama]] 或 [[tool:lm-studio]] 即可；多路并发服务则可切换至 [[tool:vllm]]、[[tool:sglang]] 或 [[tool:tensorrt-llm]]。
- **AMD 与大内存 APU**：官方加速栈为 ROCm。ROCm on Radeon 文档支持 Radeon RX 9000 系列、部分 7000 系列独显及 Ryzen AI Max 300 系列 APU；Windows 端虽提供独立 HIP SDK，但官方明确声明对兼容列表外的显卡不提供支持，且 Windows 下上层框架仅覆盖 PyTorch（Linux 另支持 TensorFlow、JAX 与 ONNX Runtime）。不在官方列表内的 AMD 显卡可回退至跨平台 Vulkan 后端。至于最高可分得 128 GB 共享内存的大内存 APU，优势在于单机能装下高参数量化模型，但出字速度仍按系统内存带宽折算，不能套用高端独显的吞吐预期。
- **Intel 显卡与各家 NPU**：Intel 侧可通过 `llama.cpp` 的 SYCL 后端（面向 Arc 独显与新款 Core 核显，支持 Linux 与 Windows 11）或 OpenVINO 后端（同一份 GGUF 可跑在 Intel CPU、GPU 与 NPU 上）运行；原 Intel 官方加速库 `IPEX-LLM` 已于 2026 年 1 月归档停更。NPU 生态目前碎片化较明显：
  - **ONNX Runtime 路线**：骁龙平台走 QNN 执行提供方（Execution Provider，仅支持已量化模型）；Intel 走 OpenVINO 执行提供方；AMD Ryzen AI 软件栈采用 ONNX Runtime 搭配 VitisAI 执行提供方（其文档注明 `llama.cpp` 路径仅调用核显）。
  - **Apple 神经网络引擎（ANE）**：不在 `llama.cpp` 与 MLX 的设备列表内（Mac 跑大模型主力仍是 GPU）；ONNX Runtime 的 CoreML 执行提供方虽可调度 ANE，但文档注明不保证整张计算图都在 ANE 上执行。
  - **llama.cpp 原生 NPU 后端**：Intel 走 OpenVINO（在 NPU 上存在不支持并行序列、不支持 embedding 等限制），骁龙走 Hexagon（仍标为实验性）。
- **纯 CPU 与浏览器端替代**：无显卡设备同样能跑模型（LM Studio 要求 x64 处理器支持 AVX2 指令集），`llama.cpp` 性能指南建议将推理线程数设为物理核心数而非超线程逻辑核心数。若不想在本地安装推理引擎，除运行 `GGUF` 小模型外，还可在支持 WebGPU 的现代浏览器中通过 [[tool:transformers-js]] 运行（底层基于 ONNX Runtime，默认以 WASM 跑在 CPU 上，传入 `device: 'webgpu'` 可启用 GPU 加速）。

## 怎么选

- **普通核显轻薄本，无独立显卡且不打算添置硬件**：走纯 CPU 或核显路线，选用 4-bit 量化的 GGUF 小模型并控制上下文长度，工具选 [[tool:ollama]] 或 [[tool:llama-cpp]]；仅做轻量尝鲜也可直接在支持 WebGPU 的浏览器里体验 [[tool:transformers-js]]。
- **Apple Silicon Mac（M 系列芯片）**：GGUF 与 MLX 两条路线均成熟，日常交互可用 [[tool:lm-studio]] 或 [[tool:ollama]]，核算可跑模型体积时按“整机内存减去系统与常驻应用占用”留足余量。
- **配备 NVIDIA 独显的台式机或工作站**：单人使用选 `llama.cpp`、[[tool:ollama]] 或 [[tool:lm-studio]] 加载 GGUF；需要对外提供高并发接口时准备 Linux 环境并切换至 [[tool:vllm]] 或 [[tool:sglang]]。采购显卡优先级依次是：**显存容量 > 显存带宽 > 峰值算力**。
- **AMD 显卡或大内存 APU 平台**：Linux 搭配受支持型号可启用 ROCm / HIP 后端；Windows 用户先查 HIP SDK 支持列表，未覆盖型号改走 Vulkan 后端。若为了装下大参数模型而选购 Ryzen AI Max 等大内存 APU，需接受其生成速度受系统内存带宽约束。
- **搭载 NPU 的新款笔记本（如骁龙 X 系列 Windows on ARM 机型）**：通用大语言模型优先跑在 GPU 或 CPU 后端上（如骁龙平台走 `llama.cpp` Adreno OpenCL 后端，Intel 平台走 SYCL / OpenVINO 后端）；确需调用 NPU 时，须先将模型转为符合目标执行提供方要求的量化 ONNX 格式。

各平台软件安装步骤见 [[topic:getting-started]]，不同推理引擎的职责对比见 [[topic:inference-engines]]。

## 常见误区

**以为 Mac 有多少统一内存，GPU 就能分满多少**：macOS 对 GPU 可分配工作集设有安全上限（Apple Metal 文档将 `recommendedMaxWorkingSetSize` 定义为不影响性能的近似值，未给出固定比例）。虽可通过 `sysctl` 调高 wired limit，但仍必须小于物理总内存；`mlx-lm` 与 LM Studio 文档均提醒，模型体积逼近内存上限时推理速度会明显下降，8 GB 机型只宜运行小模型并收紧上下文。

**看显卡参数只盯算力，以为算力越高出字越快**：逐 token 生成阶段受限于显存或内存带宽，算力单元大部分时间在等待权重读取，日常对话速度主要由带宽与模型量化体积决定。

**买到带 NPU 的电脑就想把主力大模型全丢给 NPU**：现阶段端侧 NPU 对大语言模型的算子与格式限制严格——例如高通 QNN 仅支持量化模型，`llama.cpp` 的 OpenVINO NPU 后端不支持并行序列且无法跑 embedding，骁龙 Hexagon 后端仍处于实验阶段。

**默认 Windows 与 Linux 拥有相同的推理生态**：vLLM 官方不支持 Windows 原生运行，TensorRT-LLM 支持矩阵仅限 Linux，AMD ROCm 在 Windows 上兼容的显卡型号与深度学习框架也少于 Linux（Windows 下需用 WSL2 或改选 `llama.cpp` 系工具）。

**担心换硬件后原有的模型文件全部作废**：只要使用的是 GGUF 格式，从纯 CPU 笔记本迁移到 Apple Silicon Mac 或 NVIDIA / AMD 独显主机时，同一份 `.gguf` 权重无需重新下载转换，变化的只是底层调用的硬件后端与运行速度。

## 延伸阅读

- [Apple Metal：recommendedMaxWorkingSetSize](https://developer.apple.com/documentation/metal/mtldevice/recommendedmaxworkingsetsize)：Apple 对 GPU 推荐最大工作集内存的官方定义。
- [MLX：Unified Memory](https://ml-explore.github.io/mlx/build/html/usage/unified_memory.html)：Apple Silicon 统一内存机制与零拷贝说明。
- [MLX：set_wired_limit](https://ml-explore.github.io/mlx/build/html/python/_autosummary/mlx.core.set_wired_limit.html)：wired limit 内存上限的含义与系统调整命令。
- [mlx-lm README](https://github.com/ml-explore/mlx-lm)：Large Models 小节说明大模型逼近内存上限时的性能表现。
- [llama.cpp 构建文档](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md)：CPU、CUDA、Metal、HIP、Vulkan、SYCL 等全部后端说明。
- [llama.cpp OpenVINO 后端](https://github.com/ggml-org/llama.cpp/blob/master/docs/backend/OPENVINO.md)：Intel CPU、GPU 与 NPU 的运行配置及已知限制。
- [llama.cpp 骁龙平台说明](https://github.com/ggml-org/llama.cpp/blob/master/docs/backend/snapdragon/README.md)：骁龙 CPU、Adreno GPU 与 Hexagon NPU 三个后端说明。
- [Ollama GPU 文档](https://docs.ollama.com/gpu)：分厂商列出的受支持显卡与系统环境要求。
- [LM Studio 系统要求](https://lmstudio.ai/docs/app/system-requirements)：各操作系统最低指令集、显存与推荐内存配置。
- [vLLM 安装要求](https://docs.vllm.ai/en/latest/getting_started/installation/gpu.html)：GPU 计算能力与 Linux 环境要求。
- [TensorRT-LLM 支持矩阵](https://nvidia.github.io/TensorRT-LLM/reference/support-matrix.html)：NVIDIA 各架构支持范围与操作系统限制。
- [SGLang 硬件平台](https://docs.sglang.io/docs/hardware-platforms/overview.md)：SGLang 官方支持的各类加速器平台总览。
- [ROCm on Radeon](https://rocm.docs.amd.com/projects/radeon/en/latest/index.html)：AMD 对消费级 Radeon 显卡与大内存 APU 的官方支持范围。
- [HIP SDK for Windows 系统要求](https://rocm.docs.amd.com/projects/install-on-windows/en/latest/reference/system-requirements.html)：Windows 端受官方支持的 AMD 显卡列表。
- [ONNX Runtime：QNN](https://onnxruntime.ai/docs/execution-providers/QNN-ExecutionProvider.html)、[CoreML](https://onnxruntime.ai/docs/execution-providers/CoreML-ExecutionProvider.html)、[OpenVINO](https://onnxruntime.ai/docs/execution-providers/OpenVINO-ExecutionProvider.html)：三类端侧 NPU 执行提供方文档。
- [AMD Ryzen AI 软件](https://ryzenai.docs.amd.com/)：AMD NPU 官方软件栈与 VitisAI 集成说明。
- [IPEX-LLM（已归档）](https://github.com/intel/ipex-llm)：原 Intel 大模型加速库，已于 2026 年 1 月归档停更。
- [Transformers.js 文档](https://huggingface.co/docs/transformers.js/index)：基于 WASM 与 WebGPU 在浏览器端运行本地模型的方法。
- [NVIDIA：Inference Optimization](https://developer.nvidia.com/blog/mastering-llm-techniques-inference-optimization/)：解析大模型解码阶段的内存带宽瓶颈。
