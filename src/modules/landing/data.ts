import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export interface LandingEntry {
  href: "/directory" | "/benchmarks" | "#inferyard" | "/feed";
  title: string;
  detail: string;
}

const LANDING_ENTRIES_BY_LOCALE: Record<Locale, readonly LandingEntry[]> = {
  en: [
    {
      href: "/directory",
      title: "Directory",
      detail: "Filter local AI tools by platform and hardware tier",
    },
    {
      href: "/benchmarks",
      title: "Benchmarks",
      detail: "Compare model speed, accuracy, and memory usage",
    },
    {
      href: "#inferyard",
      title: "InferYard",
      detail: "Hardware-aware model picks across multiple engines",
    },
    {
      href: "/feed",
      title: "Feed",
      detail: "Follow releases, papers, and open-source updates",
    },
  ],
  zh: [
    {
      href: "/directory",
      title: "工具目录",
      detail: "按平台与算力筛选本地 AI 工具",
    },
    {
      href: "/benchmarks",
      title: "实测榜单",
      detail: "对比模型速度、质量和资源占用",
    },
    {
      href: "#inferyard",
      title: "InferYard",
      detail: "按硬件推荐模型，支持多种引擎",
    },
    {
      href: "/feed",
      title: "最新动态",
      detail: "追踪版本发布、论文与社区讨论",
    },
  ],
};

export function getLandingEntries(locale: Locale = DEFAULT_LOCALE): readonly LandingEntry[] {
  return LANDING_ENTRIES_BY_LOCALE[locale];
}

export const LANDING_ENTRIES = LANDING_ENTRIES_BY_LOCALE.en;

export type HardwareSpecimenId = "unified-desktop" | "workstation" | "discrete-gpu";

export interface HardwareSpecimen {
  id: HardwareSpecimenId;
  name: string;
  architecture: string;
  summary: string;
  bottleneck: string;
  backends: string;
  directoryHref: string;
  directoryLabel: string;
  imageSrc: string;
  ditherLightSrc: string;
  ditherDarkSrc: string;
  imageWidth: number;
  imageHeight: number;
  imageAlt: string;
  imagePosition: string;
}

export interface MemoryPrinciple {
  title: string;
  detail: string;
}

const MEMORY_PRINCIPLES_BY_LOCALE: Record<Locale, readonly MemoryPrinciple[]> = {
  en: [
    {
      title: "Does it fit in memory?",
      detail:
        "Start with model weights, then leave headroom for KV cache and inference runtime overhead. Longer context windows consume more cache.",
    },
    {
      title: "Will bandwidth bottleneck speed?",
      detail:
        "Single-stream generation repeatedly reads weights from memory. When bandwidth is tight, smaller quantizations usually improve tokens per second.",
    },
    {
      title: "Does the engine support this hardware?",
      detail:
        "The same GGUF file works across platforms. Verify that your runtime supports Metal, CUDA, ROCm, or Vulkan for your machine.",
    },
  ],
  zh: [
    {
      title: "容量能装下模型吗？",
      detail: "先算模型权重，再给上下文缓存和推理引擎留出空间。上下文越长，缓存通常越大。",
    },
    {
      title: "带宽会限制速度吗？",
      detail: "单路生成时，引擎需要反复读取权重。带宽不足时，选用更小的量化版本往往能提高生成速度。",
    },
    {
      title: "引擎支持这块硬件吗？",
      detail: "同一份 GGUF 可以跨平台使用。先确认推理引擎支持设备对应的 Metal、CUDA、ROCm 或 Vulkan 后端。",
    },
  ],
};

export function getMemoryPrinciples(locale: Locale = DEFAULT_LOCALE): readonly MemoryPrinciple[] {
  return MEMORY_PRINCIPLES_BY_LOCALE[locale];
}

export const MEMORY_PRINCIPLES = MEMORY_PRINCIPLES_BY_LOCALE.en;

const HARDWARE_SPECIMENS_BY_LOCALE: Record<Locale, readonly HardwareSpecimen[]> = {
  en: [
    {
      id: "unified-desktop",
      name: "Unified Memory Desktop",
      architecture: "Shared memory pool",
      summary:
        "CPU and GPU share one memory pool without copy overhead. Great for everyday local chat and coding assistants on the desktop.",
      bottleneck: "Subtract OS usage and watch the GPU allocation cap",
      backends: "Metal, MLX, GGUF",
      directoryHref: "/directory?platform=macos",
      directoryLabel: "Browse macOS tools",
      imageSrc: "/images/landing/mac-mini-m4.webp",
      ditherLightSrc: "/images/landing/mac-mini-m4-dither-light.webp",
      ditherDarkSrc: "/images/landing/mac-mini-m4-dither-dark.webp",
      imageWidth: 1600,
      imageHeight: 1000,
      imageAlt: "Compact unified-memory desktop hardware illustration",
      imagePosition: "50% 50%",
    },
    {
      id: "workstation",
      name: "High-Memory Desktop Workstation",
      architecture: "Large unified memory",
      summary:
        "Higher unified memory capacity fits larger models and longer contexts. Well-suited for containerized inference servers on Linux.",
      bottleneck: "Throughput bounded by shared memory bandwidth",
      backends: "CUDA, vLLM, SGLang, GGUF",
      directoryHref: "/directory?platform=linux",
      directoryLabel: "Browse Linux tools",
      imageSrc: "/images/landing/dgx-spark.webp",
      ditherLightSrc: "/images/landing/dgx-spark-dither-light.webp",
      ditherDarkSrc: "/images/landing/dgx-spark-dither-dark.webp",
      imageWidth: 1600,
      imageHeight: 1000,
      imageAlt: "Compact high-memory desktop workstation hardware illustration",
      imagePosition: "50% 50%",
    },
    {
      id: "discrete-gpu",
      name: "High-Bandwidth Discrete GPU",
      architecture: "Dedicated VRAM",
      summary:
        "High-bandwidth VRAM accelerates weight reads for low-latency chat, concurrent requests, and multimodal generation.",
      bottleneck: "Requires stronger quantization or layer offloading when VRAM fills",
      backends: "CUDA, ROCm, Vulkan, GGUF",
      directoryHref: "/directory?hardware=gpu",
      directoryLabel: "Browse GPU tools",
      imageSrc: "/images/landing/rtx-5090-fe.webp",
      ditherLightSrc: "/images/landing/rtx-5090-fe-dither-light.webp",
      ditherDarkSrc: "/images/landing/rtx-5090-fe-dither-dark.webp",
      imageWidth: 1600,
      imageHeight: 1000,
      imageAlt: "Dual-flow high-bandwidth discrete GPU hardware illustration",
      imagePosition: "50% 50%",
    },
  ],
  zh: [
    {
      id: "unified-desktop",
      name: "统一内存桌面主机",
      architecture: "共享内存池",
      summary: "CPU 和 GPU 共享内存，减少数据拷贝。适合在日常桌面环境中运行本地对话和编程助手。",
      bottleneck: "需扣除系统占用，留意 GPU 可分配上限",
      backends: "Metal、MLX、GGUF",
      directoryHref: "/directory?platform=macos",
      directoryLabel: "看 macOS 可用工具",
      imageSrc: "/images/landing/mac-mini-m4.webp",
      ditherLightSrc: "/images/landing/mac-mini-m4-dither-light.webp",
      ditherDarkSrc: "/images/landing/mac-mini-m4-dither-dark.webp",
      imageWidth: 1600,
      imageHeight: 1000,
      imageAlt: "紧凑型统一内存桌面主机硬件示意",
      imagePosition: "50% 50%",
    },
    {
      id: "workstation",
      name: "桌面大内存工作站",
      architecture: "大容量统一内存",
      summary: "更大的统一内存可以容纳更大模型与更长上下文。适合在 Linux 上用容器部署推理服务。",
      bottleneck: "吞吐量受共享内存带宽约束",
      backends: "CUDA、vLLM、SGLang、GGUF",
      directoryHref: "/directory?platform=linux",
      directoryLabel: "看 Linux 可用工具",
      imageSrc: "/images/landing/dgx-spark.webp",
      ditherLightSrc: "/images/landing/dgx-spark-dither-light.webp",
      ditherDarkSrc: "/images/landing/dgx-spark-dither-dark.webp",
      imageWidth: 1600,
      imageHeight: 1000,
      imageAlt: "紧凑型桌面大内存工作站硬件示意",
      imagePosition: "50% 50%",
    },
    {
      id: "discrete-gpu",
      name: "高带宽独立显卡",
      architecture: "独立显存",
      summary: "高带宽显存有利于快速读取权重。适合追求低延迟对话、并发推理或多模态生成的桌面环境。",
      bottleneck: "显存不足时需更强的量化或分层卸载",
      backends: "CUDA、ROCm、Vulkan、GGUF",
      directoryHref: "/directory?hardware=gpu",
      directoryLabel: "看需要独立显卡的工具",
      imageSrc: "/images/landing/rtx-5090-fe.webp",
      ditherLightSrc: "/images/landing/rtx-5090-fe-dither-light.webp",
      ditherDarkSrc: "/images/landing/rtx-5090-fe-dither-dark.webp",
      imageWidth: 1600,
      imageHeight: 1000,
      imageAlt: "双风道高带宽独立显卡硬件示意",
      imagePosition: "50% 50%",
    },
  ],
};

export function getHardwareSpecimens(locale: Locale = DEFAULT_LOCALE): readonly HardwareSpecimen[] {
  return HARDWARE_SPECIMENS_BY_LOCALE[locale];
}

export const HARDWARE_SPECIMENS = HARDWARE_SPECIMENS_BY_LOCALE.en;
