import type { ModelHostLink } from "@/modules/community/catalog-sources";
import orgAvatarsManifest from "@/modules/community/org-avatars-manifest.json";

export interface ModelOrgLogoAsset {
  readonly src: string;
  readonly monochrome?: boolean;
  readonly deepColor?: boolean;
  readonly avatar?: boolean;
}

export interface ModelBaseOrigin {
  readonly modelName: string;
  readonly publisher: string;
}

export interface ModelPublishingIdentity {
  readonly org: string;
  readonly derived: ModelBaseOrigin | null;
}

interface BrandRule {
  readonly asset: ModelOrgLogoAsset;
  readonly subs: readonly string[];
  readonly tokens: readonly string[];
}

function rule(
  file: string,
  monochrome: boolean,
  subs: string,
  tokens = "",
  deepColor = false,
): BrandRule {
  return {
    asset: { src: `/images/orgs/${file}`, monochrome, ...(deepColor ? { deepColor: true } : {}) },
    subs: subs ? subs.split("|") : [],
    tokens: tokens ? tokens.split("|") : [],
  };
}

function addOrgAliases(
  map: Map<string, ModelOrgLogoAsset>,
  file: string,
  monochrome: boolean,
  aliases: string,
  deepColor = false,
): void {
  const asset: ModelOrgLogoAsset = {
    src: `/images/orgs/${file}`,
    monochrome,
    ...(deepColor ? { deepColor: true } : {}),
  };
  for (const alias of aliases.split("|")) {
    if (alias) map.set(alias, asset);
  }
}

// Strict publishing-organization logo lookup: exact normalized org/publisher aliases only,
// preventing community handles (e.g. LiquidYurii) from substring-matching official org logos.
const ORG_LOGO_BY_ALIAS: ReadonlyMap<string, ModelOrgLogoAsset> = (() => {
  const map = new Map<string, ModelOrgLogoAsset>();
  addOrgAliases(map, "unsloth-color.svg", false, "unsloth|unsloth ai|unslothai");
  addOrgAliases(map, "google-color.svg", false, "google|google deepmind|deepmind");
  addOrgAliases(map, "qwen-color.svg", false, "qwen|alibaba|alibaba cloud|alibaba-nlp|tongyi|tongyi lab", true);
  addOrgAliases(map, "meta-color.svg", false, "meta|meta ai|meta-models|meta-llama|facebook|facebookresearch");
  addOrgAliases(map, "openai.svg", true, "openai");
  addOrgAliases(map, "zai.svg", true, "zhipu|zhipu ai|zhipuai|zai|zai-org|z.ai|thudm");
  addOrgAliases(map, "liquid.svg", true, "liquidai|liquid-ai|liquid ai");
  addOrgAliases(map, "huggingface-color.svg", false, "huggingface|hugging face|huggingfacetb|huggingfaceh4|hf");
  addOrgAliases(map, "polystrata-color.svg", false, "polystrata|simplexai");
  addOrgAliases(map, "mlx.svg", true, "mlx|mlx-community|ml-explore");
  addOrgAliases(map, "llamacpp.svg", true, "ggml|ggml-org|ggerganov|llama.cpp|llama-cpp");
  addOrgAliases(map, "lmstudio.svg", true, "lmstudio|lmstudio-community|lm studio");
  addOrgAliases(map, "deepseek-color.svg", false, "deepseek|deepseek-ai");
  addOrgAliases(map, "nvidia-color.svg", false, "nvidia");
  addOrgAliases(map, "microsoft-color.svg", false, "microsoft");
  addOrgAliases(map, "mistral-color.svg", false, "mistral|mistralai|mistral ai");
  addOrgAliases(map, "openbmb-color.svg", false, "openbmb|modelbest");
  addOrgAliases(map, "kimi-color.svg", false, "moonshot|moonshotai|moonshot ai|kimi");
  addOrgAliases(map, "minimax-color.svg", false, "minimax|minimaxai");
  addOrgAliases(map, "hunyuan-color.svg", false, "tencent|hunyuan|tencent-hunyuan");
  addOrgAliases(map, "doubao-color.svg", false, "bytedance|bytedance-seed|doubao");
  addOrgAliases(map, "baidu-color.svg", false, "baidu");
  addOrgAliases(map, "stepfun-color.svg", false, "stepfun|stepfun-ai");
  addOrgAliases(map, "baichuan-color.svg", false, "baichuan|baichuan-inc");
  addOrgAliases(map, "internlm-color.svg", false, "internlm|opencompass|shanghai ai laboratory|shanghai ai lab");
  addOrgAliases(map, "cohere-color.svg", false, "cohere|cohereforai|coherelabs|cohere labs|c4ai");
  addOrgAliases(map, "ibm.svg", true, "ibm|ibm-granite");
  addOrgAliases(map, "tii-color.svg", false, "tii|tiiuae");
  addOrgAliases(map, "xiaomimimo.svg", true, "xiaomi|xiaomimimo");
  addOrgAliases(map, "longcat-color.svg", false, "meituan|meituan-longcat");
  addOrgAliases(map, "ling-color.svg", false, "inclusionai");
  addOrgAliases(map, "yi-color.svg", false, "01-ai|01ai");
  addOrgAliases(map, "anthropic.svg", true, "anthropic");
  addOrgAliases(map, "xai.svg", true, "xai|xai-org|x.ai");
  addOrgAliases(map, "ollama.svg", true, "ollama");
  for (const [alias, file] of Object.entries(orgAvatarsManifest.aliases)) {
    const key = alias.trim().toLowerCase();
    if (!key || !file || map.has(key)) continue;
    map.set(key, {
      src: `/images/orgs/avatars/${file}`,
      monochrome: false,
      avatar: true,
    });
  }
  return map;
})();

// Base-model icon rules: used exclusively for the secondary "Based on <model>" badge.
const BASE_MODEL_LOGO_RULES: readonly BrandRule[] = [
  rule("deepseek-color.svg", false, "deepseek|janus|dsv3|dsv4"),
  rule("nvidia-color.svg", false, "nemotron|nvidia"),
  rule("openbmb-color.svg", false, "minicpm|openbmb"),
  rule("liquid.svg", true, "lfm|liquid"),
  rule("zai.svg", true, "glm|chatglm|zhipu|codegeex|cogvlm", "zai"),
  rule("hunyuan-color.svg", false, "hunyuan|hy4-flash", "hy4"),
  rule("kimi-color.svg", false, "kimi|moonshot|moonlight"),
  rule("minimax-color.svg", false, "minimax"),
  rule("mistral-color.svg", false, "mistral|mixtral|ministral|codestral|devstral|pixtral|mathstral|magistral"),
  rule("gemma-color.svg", false, "gemma"),
  rule("openai.svg", true, "gpt-oss|openai|gpt-4|gpt-3|gpt4", "gpt"),
  rule("microsoft-color.svg", false, "phi-|phi2|phi3|phi4|bitnet|wizardlm|orca-2|microsoft", "phi"),
  rule("internlm-color.svg", false, "internlm|internvl"),
  rule("cohere-color.svg", false, "command-r|command_r|c4ai|aya-|aya_|cohere", "aya"),
  rule("doubao-color.svg", false, "doubao|seed-oss|seed-coder|bytedance|ui-tars"),
  rule("baidu-color.svg", false, "ernie|paddleocr|baidu"),
  rule("stepfun-color.svg", false, "stepfun|step-1|step-2|step-3|step1|step2|step3|step-audio"),
  rule("baichuan-color.svg", false, "baichuan"),
  rule("ibm.svg", true, "granite", "ibm"),
  rule("tii-color.svg", false, "falcon|tiiuae"),
  rule("xiaomimimo.svg", true, "mimo|xiaomi"),
  rule("longcat-color.svg", false, "longcat|meituan"),
  rule("ling-color.svg", false, "bailing|inclusionai", "ling|ring"),
  rule("yi-color.svg", false, "01-ai", "yi"),
  rule("qwen-color.svg", false, "qwen|qwq|tongyi|marco-o1", "", true),
  rule("huggingface-color.svg", false, "smollm|smolvlm|starcoder|zephyr|huggingface"),
  rule("meta-color.svg", false, "muse-glimmer|muse|meta"),
  rule("anthropic.svg", true, "claude"),
  rule("xai.svg", true, "grok"),
];

const META_LOGO: ModelOrgLogoAsset = { src: "/images/orgs/meta-color.svg", monochrome: false };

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

function matchRules(lower: string, rules: readonly BrandRule[]): ModelOrgLogoAsset | null {
  for (const r of rules) {
    if (r.subs.some((sub) => lower.includes(sub)) || r.tokens.some((tok) => hasToken(lower, tok))) {
      return r.asset;
    }
  }
  return null;
}

function isGenericPublisher(value: string): boolean {
  const low = value.trim().toLowerCase();
  return low === "" || low === "community";
}

function baseModelPublisherFor(baseModel: string, fallbackModelPublisher: string): string {
  const lower = baseModel.trim().toLowerCase();
  if (!lower) return "";
  if (matchRules(lower, BASE_MODEL_LOGO_RULES)) return "";
  if (lower.includes("llama") || lower.includes("codellama") || lower.includes("vicuna")) {
    return "Meta";
  }
  return isGenericPublisher(fallbackModelPublisher) ? "" : fallbackModelPublisher.trim();
}

export function resolveOrgLogo(org: string): ModelOrgLogoAsset | null {
  const lower = org.trim().toLowerCase();
  if (!lower) return null;
  return ORG_LOGO_BY_ALIAS.get(lower) ?? null;
}

export function resolveBaseModelLogo(origin: ModelBaseOrigin): ModelOrgLogoAsset | null {
  const lowerModel = origin.modelName.trim().toLowerCase();
  if (lowerModel) {
    const direct = matchRules(lowerModel, BASE_MODEL_LOGO_RULES);
    if (direct) return direct;
    const stripped = lowerModel.replaceAll("ollama", "");
    if (stripped.includes("llama") || stripped.includes("codellama") || stripped.includes("vicuna")) {
      return META_LOGO;
    }
  }
  if (origin.publisher) {
    return resolveOrgLogo(origin.publisher);
  }
  return null;
}

export function formatOrgMonogram(org: string): string {
  const clean = org.trim();
  if (!clean) return "";
  const parts = clean.split(/[\s._/-]+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0]?.match(/[\p{L}\p{N}]/u)?.[0];
    const second = parts[1]?.match(/[\p{L}\p{N}]/u)?.[0];
    if (first && second) return `${first}${second}`.toUpperCase();
  }
  const camelMatch = clean.match(/^[^A-Za-z0-9]*([A-Za-z0-9])[a-z0-9]+([A-Z])/);
  if (camelMatch && camelMatch[1] && camelMatch[2]) {
    return `${camelMatch[1]}${camelMatch[2]}`.toUpperCase();
  }
  const chars = Array.from(clean.replace(/[^\p{L}\p{N}]/gu, ""));
  return chars.slice(0, 2).join("").toUpperCase();
}

function canonicalOrgDisplayName(org: string): string {
  const trimmed = org.trim();
  if (trimmed.toLowerCase() === "unsloth") return "Unsloth";
  return trimmed;
}

export function resolveModelPublishingIdentity(params: {
  title?: string;
  modelPublisher?: string;
  artifactPublisher?: string;
  baseModel?: string;
  sources?: readonly ModelHostLink[];
}): ModelPublishingIdentity {
  const mp = (params.modelPublisher ?? "").trim();
  const ap = (params.artifactPublisher ?? "").trim();
  const bm = (params.baseModel ?? "").trim();
  const title = (params.title ?? "").trim();
  const repoOwner = (params.sources?.[0]?.repo.split("/")[0] ?? "").trim();

  let org = "";
  if (!isGenericPublisher(ap)) {
    org = ap;
  } else if (!isGenericPublisher(repoOwner)) {
    org = repoOwner;
  } else if (!isGenericPublisher(mp)) {
    org = mp;
  } else {
    org = ap || mp;
  }
  org = canonicalOrgDisplayName(org);

  let derived: ModelBaseOrigin | null = null;
  if (bm) {
    derived = { modelName: bm, publisher: baseModelPublisherFor(bm, mp) };
  } else if (!isGenericPublisher(mp) && org && org.toLowerCase() !== mp.toLowerCase() && title) {
    derived = { modelName: title, publisher: mp };
  }

  return { org, derived };
}
