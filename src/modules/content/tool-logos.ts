export type ToolLogoTone = "normal" | "dark" | "dark-ink" | "deep-color";

export interface ToolLogoAsset {
  readonly src: string;
  readonly tone?: ToolLogoTone;
}

// 仅收录对应项目自身真实官方 Logo；无独立官方 Logo 的条目不填，避免误用母公司或组织图标。
export const TOOL_LOGOS: Readonly<Record<string, ToolLogoAsset>> = {
  "agent-zero": { src: "/images/tools/agent-zero.svg" },
  alpaca: { src: "/images/tools/alpaca.svg" },
  anythingllm: { src: "/images/tools/anythingllm.svg", tone: "dark" },
  "artificial-analysis": { src: "/images/tools/artificial-analysis.svg" },
  "big-agi": { src: "/images/tools/big-agi.svg", tone: "dark" },
  chatbox: { src: "/images/tools/chatbox.svg" },
  "cherry-studio": { src: "/images/tools/cherry-studio.png" },
  cline: { src: "/images/tools/cline.svg", tone: "dark" },
  comfyui: { src: "/images/tools/comfyui.svg" },
  deepseek: { src: "/images/tools/deepseek.svg" },
  dify: { src: "/images/tools/dify.svg", tone: "deep-color" },
  "draw-things": { src: "/images/tools/draw-things.png" },
  executetorch: { src: "/images/tools/executetorch.png", tone: "dark-ink" },
  exo: { src: "/images/tools/exo.png" },
  fastgpt: { src: "/images/tools/fastgpt.svg" },
  "fish-speech": { src: "/images/tools/fish-speech.svg", tone: "dark" },
  funasr: { src: "/images/tools/funasr.png" },
  gemma: { src: "/images/tools/gemma.svg" },
  glm: { src: "/images/tools/glm.svg" },
  goose: { src: "/images/tools/goose.svg", tone: "dark" },
  "hugging-face": { src: "/images/tools/hugging-face.svg" },
  "index-tts": { src: "/images/tools/index-tts.svg", tone: "dark" },
  inferyard: { src: "/images/tools/inferyard.svg", tone: "dark-ink" },
  invoke: { src: "/images/tools/invoke.svg" },
  jan: { src: "/images/tools/jan.png" },
  "kilo-code": { src: "/images/tools/kilo-code.svg" },
  koboldcpp: { src: "/images/tools/koboldcpp.png" },
  "krita-ai-diffusion": { src: "/images/tools/krita-ai-diffusion.png" },
  librechat: { src: "/images/tools/librechat.svg" },
  lightrag: { src: "/images/tools/lightrag.png" },
  "llama-cpp": { src: "/images/tools/llama-cpp.svg", tone: "dark" },
  "llama-swap": { src: "/images/tools/llama-swap.png" },
  llamafile: { src: "/images/tools/llamafile.png" },
  "lm-studio": { src: "/images/tools/lm-studio.png" },
  localai: { src: "/images/tools/localai.svg" },
  maxkb: { src: "/images/tools/maxkb.svg", tone: "deep-color" },
  mistral: { src: "/images/tools/mistral.svg" },
  "mlc-llm": { src: "/images/tools/mlc-llm.svg", tone: "dark-ink" },
  mlx: { src: "/images/tools/mlx.png" },
  msty: { src: "/images/tools/msty.svg" },
  mteb: { src: "/images/tools/mteb.png" },
  muse: { src: "/images/tools/muse.svg", tone: "deep-color" },
  ollama: { src: "/images/tools/ollama.svg", tone: "dark" },
  "onnx-runtime": { src: "/images/tools/onnx-runtime.svg" },
  onyx: { src: "/images/tools/onyx.svg", tone: "dark" },
  "open-interpreter": { src: "/images/tools/open-interpreter.svg" },
  "open-webui": { src: "/images/tools/open-webui.svg", tone: "dark" },
  opencode: { src: "/images/tools/opencode.svg" },
  openhands: { src: "/images/tools/openhands.png" },
  "page-assist": { src: "/images/tools/page-assist.png" },
  piper: { src: "/images/tools/piper.png", tone: "dark" },
  privategpt: { src: "/images/tools/privategpt.svg", tone: "dark" },
  qwen: { src: "/images/tools/qwen.svg", tone: "deep-color" },
  ragflow: { src: "/images/tools/ragflow.svg" },
  reins: { src: "/images/tools/reins.png" },
  sglang: { src: "/images/tools/sglang.png" },
  sillytavern: { src: "/images/tools/sillytavern.svg", tone: "dark-ink" },
  "smol-course": { src: "/images/tools/smol-course.png" },
  "stability-matrix": { src: "/images/tools/stability-matrix.svg" },
  "stable-diffusion-cpp": { src: "/images/tools/stable-diffusion-cpp.png" },
  surfsense: { src: "/images/tools/surfsense.png" },
  swarmui: { src: "/images/tools/swarmui.png" },
  vllm: { src: "/images/tools/vllm.svg" },
  wangp: { src: "/images/tools/wangp.png" },
  "willitrun-ai": { src: "/images/tools/willitrun-ai.svg" },
  "zoo-code": { src: "/images/tools/zoo-code.png" },
};

export function getToolLogo(slug: string): ToolLogoAsset | null {
  return TOOL_LOGOS[slug] ?? null;
}

export function toolMonogram(name: string): string {
  const cleaned = name.replace(/[（(][^）)]*[）)]/g, "").trim();
  const words = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (words.length >= 2) {
    const first = words[0]?.[0] ?? "";
    const second = words[1]?.[0] ?? "";
    if (/^[a-zA-Z0-9]$/.test(first) && /^[a-zA-Z0-9]$/.test(second)) {
      return `${first}${second}`.toUpperCase();
    }
  }
  const letters = cleaned.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, "");
  return (letters.slice(0, 2) || name.slice(0, 2) || "?").toUpperCase();
}
