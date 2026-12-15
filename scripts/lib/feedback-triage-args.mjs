// @ts-check

export const INFERYARD_FEEDBACK_SOURCES = /** @type {const} */ (["studio", "cli"]);
export const FEEDBACK_STATUSES = /** @type {const} */ (["open", "investigating", "resolved", "closed"]);
export const FEEDBACK_CATEGORIES = /** @type {const} */ (["bug", "feature", "model_request", "other"]);

export const DEFAULT_FEEDBACK_OUT_DIR = ".feedback-triage";
export const DEFAULT_SUPABASE_PROJECT_NAME = "local-ai";
export const DEFAULT_PULL_LIMIT = 50;
export const MAX_PULL_LIMIT = 200;

const PROJECT_REF_RE = /^[a-z0-9]{16,32}$/;
const SUPABASE_URL_REF_RE = /^https?:\/\/([a-z0-9]{16,32})\.supabase\.co(?:\/.*)?$/i;
const INFERYARD_ISSUE_URL_RE = /^https:\/\/github\.com\/evolocal\/inferyard\/issues\/([1-9]\d*)\/?$/;

export const SOURCE_SET = new Set(INFERYARD_FEEDBACK_SOURCES);
export const STATUS_SET = new Set(FEEDBACK_STATUSES);
export const CATEGORY_SET = new Set(FEEDBACK_CATEGORIES);

export const FEEDBACK_TRIAGE_USAGE = `用法：
  npm run feedback:pull -- [选项]
  npm run feedback:investigating -- --id <工单ID> [--id <工单ID>...] [选项]

pull 选项（仅拉取 InferYard 的 studio/cli 反馈，纯只读）：
  --status <list>        状态过滤，逗号分隔或 all（默认：open）
  --source <list>        来源过滤：studio、cli（默认：studio,cli）
  --category <list>      分类过滤：bug、feature、model_request、other（默认全部）
  --limit <1-200>        最大拉取条数（默认：50）
  --out <dir>            本地输出目录（默认：.feedback-triage，已在 .gitignore 中忽略）
  --project-ref <ref>    指定 Supabase project ref
  --project-name <name>  未指定 ref 时按项目名自动发现（默认：local-ai）
  --json                 向 stdout 输出结构化 JSON 摘要
  -h, --help             显示帮助

mark-investigating 选项（受控状态流转，仅允许 InferYard open -> investigating）：
  --id <id>              工单 ID，可重复传入或用逗号分隔
  --issue-url <url>      可选，仅单条 ID 时可用，须为 https://github.com/evolocal/inferyard/issues/<n>
  --dry-run              仅打印生成的 SQL，不执行线上写入
  --project-ref <ref>    指定 Supabase project ref
  --project-name <name>  未指定 ref 时按项目名自动发现（默认：local-ai）
  --json                 向 stdout 输出结构化 JSON 结果
  -h, --help             显示帮助`;

/**
 * @param {unknown} raw
 * @param {string} label
 */
export function parsePositiveInt(raw, label) {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^[1-9]\d*$/.test(text)) {
    throw new Error(`${label} 必须为正整数，收到：${String(raw)}`);
  }
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new Error(`${label} 超出安全整数范围：${text}`);
  }
  return n;
}

/** @param {string} raw */
function parseCsvList(raw) {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * @param {string[]} argv
 * @param {number} index
 * @param {string} flag
 */
function readFlagValue(argv, index, flag) {
  const token = argv[index] ?? "";
  const eqIdx = token.indexOf("=");
  if (eqIdx !== -1) {
    const val = token.slice(eqIdx + 1).trim();
    if (!val) throw new Error(`参数 ${flag} 不能为空`);
    return { value: val, nextIndex: index };
  }
  const next = argv[index + 1];
  if (!next || next.startsWith("-")) {
    throw new Error(`参数 ${flag} 缺少值`);
  }
  return { value: next.trim(), nextIndex: index + 1 };
}

/** @param {string} raw */
export function validateProjectRef(raw) {
  const trimmed = raw.trim().toLowerCase();
  if (!PROJECT_REF_RE.test(trimmed)) {
    throw new Error(`无效的 Supabase project ref：${raw}`);
  }
  return trimmed;
}

/** @param {string | undefined} rawUrl */
export function extractProjectRefFromUrl(rawUrl) {
  if (!rawUrl) return null;
  const match = SUPABASE_URL_REF_RE.exec(rawUrl.trim());
  return match ? match[1].toLowerCase() : null;
}

/** @param {string} raw */
export function parseInferYardIssueUrl(raw) {
  const match = INFERYARD_ISSUE_URL_RE.exec(raw.trim());
  if (!match) {
    throw new Error(
      "--issue-url 必须指向 evolocal/inferyard 仓库，例如 https://github.com/evolocal/inferyard/issues/123",
    );
  }
  const issueNumber = parsePositiveInt(match[1], "GitHub Issue 编号");
  return {
    repo: /** @type {const} */ ("evolocal/inferyard"),
    issueNumber,
    url: `https://github.com/evolocal/inferyard/issues/${issueNumber}`,
  };
}

/** @param {string[]} argv */
export function parseFeedbackTriageArgs(argv) {
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    return {
      command: /** @type {const} */ ("pull"),
      help: true,
      statuses: ["open"],
      sources: [...INFERYARD_FEEDBACK_SOURCES],
      categories: /** @type {string[]} */ ([]),
      limit: DEFAULT_PULL_LIMIT,
      outDir: DEFAULT_FEEDBACK_OUT_DIR,
      projectRef: /** @type {string | undefined} */ (undefined),
      projectName: DEFAULT_SUPABASE_PROJECT_NAME,
      json: false,
    };
  }
  const subcommand = argv[0];
  if (subcommand === "pull") return parsePullArgs(argv.slice(1));
  if (subcommand === "mark-investigating") return parseMarkInvestigatingArgs(argv.slice(1));
  throw new Error(`未知子命令：${subcommand}（仅支持 pull 或 mark-investigating）`);
}

/** @param {string[]} argv */
function parsePullArgs(argv) {
  let help = false;
  let statuses = ["open"];
  let sources = [...INFERYARD_FEEDBACK_SOURCES];
  /** @type {string[]} */
  let categories = [];
  let limit = DEFAULT_PULL_LIMIT;
  let outDir = DEFAULT_FEEDBACK_OUT_DIR;
  /** @type {string | undefined} */
  let projectRef;
  let projectName = DEFAULT_SUPABASE_PROJECT_NAME;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const flag = token.includes("=") ? token.slice(0, token.indexOf("=")) : token;
    switch (flag) {
      case "-h":
      case "--help":
        help = true;
        break;
      case "--json":
        json = true;
        break;
      case "--status": {
        const res = readFlagValue(argv, i, "--status");
        i = res.nextIndex;
        if (res.value === "all") {
          statuses = [...FEEDBACK_STATUSES];
        } else {
          const parsed = parseCsvList(res.value);
          if (parsed.length === 0) throw new Error("--status 不能为空");
          for (const item of parsed) {
            if (!STATUS_SET.has(/** @type {any} */ (item))) throw new Error(`不支持的 --status 值：${item}`);
          }
          statuses = [...new Set(parsed)];
        }
        break;
      }
      case "--source": {
        const res = readFlagValue(argv, i, "--source");
        i = res.nextIndex;
        const parsed = parseCsvList(res.value);
        if (parsed.length === 0) throw new Error("--source 不能为空");
        for (const item of parsed) {
          if (!SOURCE_SET.has(/** @type {any} */ (item))) {
            throw new Error(`当前流程仅收集 InferYard 反馈（studio、cli），不支持 --source=${item}`);
          }
        }
        sources = /** @type {any} */ ([...new Set(parsed)]);
        break;
      }
      case "--category": {
        const res = readFlagValue(argv, i, "--category");
        i = res.nextIndex;
        const parsed = parseCsvList(res.value);
        if (parsed.length === 0) throw new Error("--category 不能为空");
        for (const item of parsed) {
          if (!CATEGORY_SET.has(/** @type {any} */ (item))) throw new Error(`不支持的 --category 值：${item}`);
        }
        categories = [...new Set(parsed)];
        break;
      }
      case "--limit": {
        const res = readFlagValue(argv, i, "--limit");
        i = res.nextIndex;
        const n = parsePositiveInt(res.value, "--limit");
        if (n > MAX_PULL_LIMIT) throw new Error(`--limit 不能超过 ${MAX_PULL_LIMIT}`);
        limit = n;
        break;
      }
      case "--out": {
        const res = readFlagValue(argv, i, "--out");
        i = res.nextIndex;
        outDir = res.value;
        break;
      }
      case "--project-ref": {
        const res = readFlagValue(argv, i, "--project-ref");
        i = res.nextIndex;
        projectRef = validateProjectRef(res.value);
        break;
      }
      case "--project-name": {
        const res = readFlagValue(argv, i, "--project-name");
        i = res.nextIndex;
        projectName = res.value;
        break;
      }
      default:
        throw new Error(`未知参数：${token}`);
    }
  }
  return {
    command: /** @type {const} */ ("pull"),
    help,
    statuses,
    sources,
    categories,
    limit,
    outDir,
    projectRef,
    projectName,
    json,
  };
}

/** @param {string[]} argv */
function parseMarkInvestigatingArgs(argv) {
  let help = false;
  /** @type {Set<number>} */
  const idSet = new Set();
  /** @type {ReturnType<typeof parseInferYardIssueUrl> | undefined} */
  let issueUrl;
  let dryRun = false;
  /** @type {string | undefined} */
  let projectRef;
  let projectName = DEFAULT_SUPABASE_PROJECT_NAME;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const flag = token.includes("=") ? token.slice(0, token.indexOf("=")) : token;
    switch (flag) {
      case "-h":
      case "--help":
        help = true;
        break;
      case "--dry-run":
        dryRun = true;
        break;
      case "--json":
        json = true;
        break;
      case "--id": {
        const res = readFlagValue(argv, i, "--id");
        i = res.nextIndex;
        const parts = parseCsvList(res.value);
        if (parts.length === 0) throw new Error("--id 不能为空");
        for (const part of parts) idSet.add(parsePositiveInt(part, "--id"));
        break;
      }
      case "--issue-url": {
        const res = readFlagValue(argv, i, "--issue-url");
        i = res.nextIndex;
        issueUrl = parseInferYardIssueUrl(res.value);
        break;
      }
      case "--project-ref": {
        const res = readFlagValue(argv, i, "--project-ref");
        i = res.nextIndex;
        projectRef = validateProjectRef(res.value);
        break;
      }
      case "--project-name": {
        const res = readFlagValue(argv, i, "--project-name");
        i = res.nextIndex;
        projectName = res.value;
        break;
      }
      default:
        throw new Error(`未知参数：${token}`);
    }
  }

  const ids = [...idSet].sort((a, b) => a - b);
  if (!help && ids.length === 0) throw new Error("必须至少提供一个 --id <工单ID>");
  if (!help && issueUrl && ids.length > 1) {
    throw new Error("--issue-url 仅允许在传入单个 --id 时使用，避免多个工单误绑同一 Issue");
  }
  return {
    command: /** @type {const} */ ("mark-investigating"),
    help,
    ids,
    issueUrl,
    dryRun,
    projectRef,
    projectName,
    json,
  };
}
