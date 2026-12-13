---
slug: local-image-generation
name: 本地图像生成：工具链与模型选择
kicker: 技术方案
summary: 讲清本地文生图的三大核心部件与显存开销来源，梳理 SDXL、FLUX 与 Qwen-Image 各版本的商用许可边界，对比 ComfyUI、Invoke、Draw Things 等工具并给出选型起点。
updatedAt: "2026-12-13"
---

## 这篇解决什么问题

初次接触本地生图，最容易被互相冲突的经验贴绕晕：有人说 8 GB 显存足够，有人说至少 24 GB；有人推荐连线式节点工作台，有人推荐填词即出的单窗口应用；同样挂着 FLUX 名字的模型，有的允许直接商用，有的严禁商业用途。

本文集中回答三个问题：

- 一张图在本机是怎样算出来的，显存主要消耗在哪些部件上？
- 主流开放权重模型家族各自的许可证怎么规定，哪些允许商用？
- 节点工作台、画布应用、开发库与绘画插件分别适合谁，手头硬件该从哪款起步？

注：文中显存数字均为带前提的量级参考——同一模型更换数值精度或推理工具后，实际显存占用可能相差一倍以上。

## 先弄清几个概念

### 出图要经过三个部件

当前主流文生图模型大多采用**潜空间扩散（Latent Diffusion）**架构，单次生成依次经过三个部件：

1. **文本编码器（Text Encoder）**：将提示词编码为语义向量，常见组件包括 CLIP、T5 或多模态语言模型。
2. **去噪网络（U-Net / DiT）**：从随机噪声出发逐步去噪，生成压缩后的“潜空间特征图（Latent）”。这一步承担了绝大部分计算量，早期模型多采用卷积 U-Net，FLUX 等新一代模型则改用 Transformer 主干（DiT）。
3. **变分自编码器（VAE）**：在最后一步将低维潜图解码还原为最终像素图像。

显存大头消耗在前两个部件的**模型权重**以及推理过程中的**中间激活张量**上。以 SD 1.5 为例，潜图边长仅为原图的八分之一（`512×512` 像素对应 `64×64` 潜图），耗时的迭代去噪全程在低维潜图上完成，直到最后 VAE 解码才展开为完整分辨率像素。

### 权重占大头，文本编码器也不可忽视

去噪主干网络通常是显存消耗的第一大户：例如 FLUX.1 为 12B（120 亿参数），FLUX.2 [dev] 达 32B，Qwen-Image 为 20B。静态权重体积下限同样遵循 `参数量 × 每参数字节数`——16 位浮点（FP16 / BF16）每参数占 2 字节，换用 `FP8`（8 位浮点）体积即可减半。

新一代模型配套的文本编码器体积同样可观：例如 FLUX 3 Image Klein 主干网络为 5.6B，却额外搭配了一个 `Qwen3-VL-4B` 文本编码器；若开启官方提示词改写（Prompt Upsampling）功能，还会再加载一个 9B 模型。

### 分辨率与采样步数影响的不是同一件事

- **分辨率决定中间激活与解码峰值**：边长翻倍意味着像素面积变为四倍，中间特征图与最后一步 VAE 解码的瞬时显存占用都会明显抬升。
- **采样步数主要决定生成耗时**：每增加一步，去噪网络就多迭代一轮；由于模型权重只驻留一份且每步中间结果算完即释放，调高步数几乎不推高峰值显存。不同模型的合理步数跨度很大——例如步数蒸馏模型 FLUX.1 [schnell] 仅需 1–4 步，FLUX 3 Image Klein 蒸馏版则常跑 16 步。

### “能下载”与“能商用”是两码事

开放权重不等于无条件开源，同一模型家族内不同尺寸或分支的许可证往往截然不同：

- **允许商用、附带可接受用途限制**：如 SD 1.5 的 `CreativeML OpenRAIL-M` 与 SDXL 的 `CreativeML Open RAIL++-M`，授予免版税商用与分发许可，但禁止特定违法有害用途并要求下游传递限制条款。
- **标准宽松开源（Apache-2.0）**：如 FLUX.1 [schnell]、FLUX.2 [klein] 4B、Qwen-Image 系列与 Z-Image-Turbo。
- **仅限非商业用途**：如 FLUX.1 [dev]、FLUX.2 [klein] 9B 与 FLUX.2 [dev]。
- **设定营收门槛的社区许可**：如 FLUX 3 Image Klein 采用的 `FLUX Kommunity License` 允许年收入低于 500 万美元的主体将生成图像用于商业用途，但明确区分“产出物商用”与“商业微调（如代训商业 LoRA）或权重再分发”；SD 3.5 Large 的 `Stability Community License` 免费商用门槛则为年收入低于 100 万美元。

主流图像模型的参数规模与许可边界如下（投产前请以对应模型卡最新文本为准）：

| 模型 | 参数量 | 许可证 | 商用边界 |
|---|---|---|---|
| SD 1.5 | 未核实 | CreativeML OpenRAIL-M | 允许（附用途限制） |
| SDXL 1.0 | 未核实 | CreativeML Open RAIL++-M | 允许（附用途限制） |
| FLUX.1 [schnell] | 12B | Apache-2.0 | 允许 |
| FLUX.1 [dev] | 12B | FLUX.1 [dev] Non-Commercial License | 不允许 |
| FLUX.2 [klein] 4B | 4B | Apache-2.0 | 允许 |
| FLUX.2 [klein] 9B | 9B | FLUX Non-Commercial License | 不允许 |
| FLUX.2 [dev] | 32B | FLUX Non-Commercial License | 不允许 |
| FLUX 3 Image Klein | 5.6B | FLUX Kommunity License | 允许产出商用（限年收入低于 500 万美元） |
| Qwen-Image / Qwen-Image-Edit | 20B | Apache-2.0 | 允许 |
| Z-Image-Turbo | 6B | Apache-2.0 | 允许 |
| SD 3.5 Large | 8B | Stability Community License | 年收入低于 100 万美元免费 |

### 量化在图像模型上同样有效

[[topic:quantization-formats]] 介绍的低位宽压缩思路同样适用于生图模型，常见形态包括 `FP8` 权重以及通过社区节点加载的 `GGUF` 权重。在 ComfyUI 官方 FLUX 示例中，改用 `FP8` 可令权重显存占用约减半，仅伴随轻微画质折损；`ComfyUI-GGUF` 扩展则将多档位 GGUF 量化引入图像管线，更契合以 Transformer 为主干的新一代模型，对早期卷积 U-Net 模型收益有限。

## 方案对比

### 七款主流生图工具对照

下表汇总桌面端、节点工作台、开发库与绘画软件插件四类工具（仅填入官方渠道已核实的信息）：

| 工具 | 交互形态 | 支持平台 | 显存 / 内存参考门槛 | 适用人群 | 许可证 |
|---|---|---|---|---|---|
| [[tool:comfyui]] | 节点连线工作台 | Windows、Linux、macOS | 最低 4 GB 显存 + 8 GB 系统内存 | 需要精细编排管线与第一时间尝鲜新模型的用户 | GPL-3.0 |
| [[tool:swarmui]] | 表单界面（底层驱动 ComfyUI） | Windows、Linux、macOS（Apple Silicon） | 未核实 | 希望日常用表单出图、按需切回底层节点图的用户 | MIT |
| [[tool:draw-things]] | Apple 原生客户端 | macOS、iOS、iPadOS | Qwen-Image 8-bit 峰值约 16 GiB | 使用 Mac、iPhone 或 iPad 的用户 | 未核实 |
| [[tool:invoke]] | 启动器 + Web 统一画布 | Windows 10+、Linux、macOS 14+（Apple Silicon） | SDXL 需 8 GB 显存；FLUX.2 [klein] 4B 需 12 GB | 侧重局部重绘、扩图与图层合成的创作者 | Apache-2.0 |
| [[tool:fooocus]] | 极简表单界面 | Windows、Linux（macOS 仅社区非官方支持） | 最低 4 GB 显存（NVIDIA RTX） | 只想用 SDXL 填提示词快速出图的用户 | GPL-3.0 |
| [[tool:diffusers]] | Python 开发库 | 随 PyTorch 支持平台而定 | 取决于所选模型与卸载策略 | 需要将生图管线嵌入自有代码的开发者 | Apache-2.0 |
| [[tool:krita-ai-diffusion]] | Krita 画布插件（后端连 ComfyUI） | Windows、Linux、macOS | 建议至少 6 GB 显存 | 日常在 Krita 中手绘并结合选区生成的画师 | GPL-3.0 |

补充说明：

- **工具形态取舍**：节点式工具（ComfyUI）把加载器、采样器、VAE 拆成可视节点自由组合，掌控力最强但有学习门槛；SwarmUI 在 ComfyUI 之上封装了直观表单，兼顾两头。表单与画布类工具中，Invoke 强在交互式统一画布；[[tool:fooocus]] 已进入“仅修严重 Bug、不再适配新模型架构”的维护状态（版本停留在 2024 年 8 月，默认预设固定为 SDXL）。至于早期的 [[tool:automatic1111]]（默认分支最后提交于 2024 年 7 月）与 [[tool:sd-webui-forge]]（停在 2025 年 6 月），虽仍可运行旧模型，但已不再跟进新架构。
- **硬件平台差异**（通用硬件估算见 [[topic:hardware-guide]]）：
  - **NVIDIA**：各生图工具的首选适配目标，官方显存参考表均以 NVIDIA 为基准。
  - **AMD**：ComfyUI 安装指南覆盖 Linux 与 Windows 下的 ROCm 环境；Invoke 官方仅在 Linux 下支持 AMD GPU；Fooocus 在 Windows 下通过 DirectML 运行（标记为测试版）。
  - **Apple Silicon**：共享统一内存，底层主要经 PyTorch MPS 调用 Metal。ComfyUI、Invoke（要求 Apple Silicon 且建议 16 GB 以上内存）与 Krita 插件均可运行，[[tool:mlx]] 官方示例库也提供了 Stable Diffusion 实现。

### 显存吃紧时的四种降压手段

1. **换用低位宽权重**：将去噪主干或文本编码器替换为 `FP8` 或 `GGUF` 量化版。例如在 Invoke 官方配置表中，FLUX.2 [klein] 4B 开启 `FP8` 后显存门槛可从 12 GB 降至 8 GB 以上。
2. **切换高效注意力后端**：ComfyUI 支持 `--use-pytorch-cross-attention`、`--use-sage-attention` 等启动参数；Diffusers 支持通过 `set_attention_backend()` 在 FlashAttention、xFormers、SageAttention 与原生实现间切换。
3. **启用分块 VAE 解码（Tiling）**：将大图切块送入 VAE 解码以削平最后一步的显存尖峰（Diffusers 调用 `enable_tiling()`，ComfyUI 接入 `VAEDecodeTiled` 节点），代价是分块接缝处偶有轻微色差。
4. **分层 CPU 卸载与低分超分**：ComfyUI 默认会在组件空闲时将权重卸载回系统内存（之所以能做到“最低 4 GB 显存可跑”，靠的就是以总线搬运时间换空间）；此外也可先按原生训练分辨率出图，再接超分模型放大尺寸。

## 怎么选

- **只用 Mac、iPhone 或 iPad**：首选原生应用 [[tool:draw-things]]，免费版即可完全在本机离线生图。参考其对 Qwen-Image 的内存实测：8-bit 量化峰值约 16 GiB（建议整机 24 GiB 以上），6-bit 峰值约 11 GiB（建议 16 GiB 以上），16-bit 原版约 30 GiB；若整机内存不足 16 GB，建议先跑 SDXL 级别模型。需要复杂节点工作流时再装 ComfyUI。
- **配备 NVIDIA 独立显卡**：8–12 GB 显存档位可按 [[tool:invoke]] 参考线运行 SDXL（8 GB）或 Apache-2.0 许可的 FLUX.2 [klein] 4B（12 GB，开 FP8 可压至 8 GB+）与 Z-Image-Turbo；16 GB 以上显存可在 [[tool:comfyui]] 中运行完整 FLUX 家族与 Qwen-Image（显存紧张时优先切 `FP8`，或装自定义节点跑 `GGUF`）。若画面需要准确渲染中文海报字样，优先尝试将中文文字渲染作为核心卖点的 Qwen-Image。
- **将图像生成集成进自有程序**：选 [[tool:diffusers]]，选定模型前先核对其文档是否已内置对应 Pipeline，并通过 `enable_model_cpu_offload()` 与 `enable_tiling()` 控制显存峰值。
- **日常在 Krita 中作画改图**：安装 [[tool:krita-ai-diffusion]]，插件可自动托管或连接本地 ComfyUI 后端，直接在画布选区内完成局部重绘、扩图以及线稿 / 姿态控制生成。
- **产出图片需用于商业交付**：先筛许可证再挑画风。`Apache-2.0` 授权的四款模型（FLUX.1 [schnell]、FLUX.2 [klein] 4B、Qwen-Image 系列、Z-Image-Turbo）合规边界最清晰；`OpenRAIL` 系列次之（需遵守用途限制）；名称带 `Non-Commercial` 的权重直接排除。

## 常见误区

**以为能在 [[tool:hugging-face]] 公开下载的模型就能直接商用**：仓库开放下载与授予商业许可是两码事。例如 FLUX.1 [dev] 权重公开可拉取，但许可证严格限定非商业用途；每次尝试新模型前都应先核对模型卡顶部的 `License` 字段。

**觉得显存低于官方推荐值就完全无法启动**：官方配置表通常对应“全精度常驻显存、速度正常”的舒适线。配合 `FP8` / `GGUF` 量化、CPU 分层卸载与分块解码，更小显存同样能跑通，只是每张图耗时更长。

**担心调高采样步数会撑爆显存**：增加步数主要拉长推理时间，峰值显存主要由模型权重体积、输出分辨率与单批张数（Batch Size）决定。遇到显存溢出（OOM）应优先调低分辨率、将单批张数设为 1 或开启分块 VAE 解码。

**把输出分辨率直接拉到 2K 以为画面一定更精细**：扩散模型高度依赖训练分辨率分布——例如 SD 1.5 原生为 `512×512`，SDXL 原生在 `1024×1024` 一档，直接跨档硬拉分辨率极易出现多头、结构崩坏与显存暴涨。稳妥做法是先在原生分辨率出图，再叠加放大（Upscale）流程。

**照着旧教程装好老牌界面，指望通吃所有新模型**：不同架构需要底层管线专门适配。Fooocus 已明确不再跟进新模型架构，AUTOMATIC1111 主分支也停留在 2024 年 7 月；要跑 FLUX、Qwen-Image 等新模型，应选择持续维护的 ComfyUI、Invoke 或 Draw Things。

## 延伸阅读

- [ComfyUI 仓库 README](https://github.com/comfyanonymous/ComfyUI)：跨平台安装方式与最低显存、内存配置要求。
- [ComfyUI 启动参数源码](https://github.com/comfyanonymous/ComfyUI/blob/master/comfy/cli_args.py)：显存卸载级别、FP8 存储与注意力后端命令行参数定义。
- [ComfyUI FLUX 示例](https://comfyanonymous.github.io/ComfyUI_examples/flux/) 与 [Qwen-Image 示例](https://comfyanonymous.github.io/ComfyUI_examples/qwen_image/)：FP8 简化工作流、画质说明及各组件权重下载地址。
- [ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF)：在 ComfyUI 中加载 GGUF 量化图像模型的自定义节点包。
- [Invoke 系统需求](https://invoke.ai/start-here/system-requirements/)：分模型列出的显存与系统内存门槛，包含 AMD 与 Apple Silicon 支持范围。
- [Draw Things 发布说明](https://drawthings.ai/downloads) 与 [Qwen-Image 支持公告](https://releases.drawthings.ai/p/introducing-qwen-image-support)：Apple 各端支持模型列表及不同量化档位的内存峰值数据。
- [BFL FLUX.2 概览](https://docs.bfl.ai/flux_2/flux2_overview.md)、[FLUX 3 Image Klein 文档](https://docs.bfl.ai/flux_3/flux3_image_klein.md) 与 [开放权重许可页](https://bfl.ai/open-weights)：FLUX 各代模型组件构成、提示词改写开销与官方许可矩阵。
- 模型卡与许可证原文：[FLUX.1 [schnell]](https://huggingface.co/black-forest-labs/FLUX.1-schnell)、[FLUX.1 [dev]](https://huggingface.co/black-forest-labs/FLUX.1-dev)、[FLUX.2 [klein] 4B](https://huggingface.co/black-forest-labs/FLUX.2-klein-4B)、[FLUX.2 [klein] 9B](https://huggingface.co/black-forest-labs/FLUX.2-klein-9B)、[FLUX.2 [dev]](https://huggingface.co/black-forest-labs/FLUX.2-dev)、[FLUX 3 Image Klein](https://huggingface.co/black-forest-labs/flux-3-image-klein)、[Qwen-Image](https://huggingface.co/Qwen/Qwen-Image)、[Qwen-Image-Edit](https://huggingface.co/Qwen/Qwen-Image-Edit)、[SDXL](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0)、[SD 1.5 镜像](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5)、[Z-Image-Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo)、[SD 3.5 Large](https://huggingface.co/stabilityai/stable-diffusion-3.5-large)。
- [Diffusers：减少内存占用](https://huggingface.co/docs/diffusers/optimization/memory)、[注意力后端](https://huggingface.co/docs/diffusers/optimization/attention_backends) 与 [量化概览](https://huggingface.co/docs/diffusers/quantization/overview)：代码级显存优化、分块解码与注意力加速接口文档。
- [PyTorch MPS 后端](https://docs.pytorch.org/docs/stable/notes/mps.html) 与 [ROCm 简介](https://rocm.docs.amd.com/en/latest/what-is-rocm.html)：Apple Silicon 与 AMD 显卡运行 PyTorch 扩散模型的底层说明。
- [Stability generative-models](https://github.com/Stability-AI/generative-models)：SDXL 训练分辨率规范与官方代码库。
- [Fooocus 仓库](https://github.com/lllyasviel/Fooocus) 与 [Krita AI Diffusion 插件](https://github.com/Acly/krita-ai-diffusion)：项目维护状态声明、硬件门槛与插件接入说明。
