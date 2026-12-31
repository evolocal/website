export interface EngineLogoAsset {
  readonly src: string;
  readonly monochrome: boolean;
  readonly darkSrc?: string;
  readonly deepColor?: boolean;
  readonly wide?: boolean;
}

interface EngineLogoRule {
  readonly asset: EngineLogoAsset;
  readonly subs: readonly string[];
  readonly tokens: readonly string[];
}

function rule(
  asset: EngineLogoAsset,
  subs: string,
  tokens = "",
): EngineLogoRule {
  return {
    asset,
    subs: subs ? subs.split("|") : [],
    tokens: tokens ? tokens.split("|") : [],
  };
}

const ENGINE_LOGO_RULES: readonly EngineLogoRule[] = [
  rule(
    { src: "/images/orgs/polystrata-color.svg", monochrome: false },
    "polystrata|strata-poly|strata_poly|strata poly",
  ),
  rule(
    {
      src: "/images/engines/strata-light.svg",
      darkSrc: "/images/engines/strata-dark.svg",
      monochrome: false,
    },
    "strata",
  ),
  rule(
    { src: "/images/engines/vllm-color.svg", monochrome: false },
    "vllm",
  ),
  rule(
    { src: "/images/engines/splash.svg", monochrome: false },
    "splash",
  ),
  rule(
    { src: "/images/orgs/ollama.svg", monochrome: true },
    "ollama",
  ),
  rule(
    { src: "/images/engines/omlx.svg", monochrome: true },
    "omlx",
  ),
  rule(
    { src: "/images/engines/mlx.svg", monochrome: true, wide: true },
    "mlx",
  ),
  rule(
    { src: "/images/tools/llamafile.png", monochrome: false },
    "llamafile",
  ),
  rule(
    { src: "/images/orgs/llamacpp.svg", monochrome: true },
    "llama",
  ),
  rule(
    { src: "/images/orgs/lmstudio.svg", monochrome: true },
    "lmstudio|lm-studio|lm_studio|lm studio",
  ),
  rule(
    { src: "/images/tools/sglang.png", monochrome: false },
    "sglang",
  ),
  rule(
    { src: "/images/tools/koboldcpp.png", monochrome: false },
    "koboldcpp|kobold",
  ),
  rule(
    { src: "/images/tools/localai.svg", monochrome: false },
    "localai|local-ai|local_ai|local ai",
  ),
  rule(
    { src: "/images/tools/mlc-llm.svg", monochrome: false, deepColor: true },
    "mlc-llm|mlc_llm",
    "mlc",
  ),
  rule(
    { src: "/images/tools/onnx-runtime.svg", monochrome: false },
    "onnx-runtime|onnxruntime",
    "onnx",
  ),
  rule(
    { src: "/images/tools/exo.png", monochrome: false },
    "",
    "exo",
  ),
];

export const ENGINE_LOGO_ASSETS: readonly EngineLogoAsset[] = (() => {
  const seen = new Set<string>();
  const assets: EngineLogoAsset[] = [];
  for (const r of ENGINE_LOGO_RULES) {
    const key = `${r.asset.src}|${r.asset.darkSrc ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    assets.push(r.asset);
  }
  return assets;
})();

function isWordChar(code: number): boolean {
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
}

function hasToken(lower: string, token: string): boolean {
  if (!token) return false;
  let offset = 0;
  while (offset < lower.length) {
    const idx = lower.indexOf(token, offset);
    if (idx < 0) return false;
    const end = idx + token.length;
    const beforeOk = idx === 0 || !isWordChar(lower.charCodeAt(idx - 1));
    const afterOk = end === lower.length || !isWordChar(lower.charCodeAt(end));
    if (beforeOk && afterOk) return true;
    offset = idx + 1;
  }
  return false;
}

export function resolveEngineLogo(
  engine: string | null | undefined,
): EngineLogoAsset | null {
  if (typeof engine !== "string") return null;
  const lower = engine.trim().toLowerCase();
  if (!lower) return null;
  for (const r of ENGINE_LOGO_RULES) {
    if (
      r.subs.some((sub) => lower.includes(sub)) ||
      r.tokens.some((tok) => hasToken(lower, tok))
    ) {
      return r.asset;
    }
  }
  return null;
}
