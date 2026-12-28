export type InferYardFeedbackSource = "studio" | "cli";
export type FeedbackStatus = "open" | "investigating" | "resolved" | "closed";
export type FeedbackCategory = "bug" | "feature" | "model_request" | "other";

export interface InferYardIssueRef {
  repo: "evolocal/inferyard";
  issueNumber: number;
  url: string;
}

export interface FeedbackProjectTargetOptions {
  projectRef: string | undefined;
  projectName: string;
  json: boolean;
}

export interface PullFeedbackOptions extends FeedbackProjectTargetOptions {
  command: "pull";
  help: boolean;
  statuses: string[];
  sources: InferYardFeedbackSource[];
  categories: string[];
  limit: number;
  outDir: string;
}

export interface MarkInvestigatingOptions extends FeedbackProjectTargetOptions {
  command: "mark-investigating";
  help: boolean;
  ids: number[];
  issueUrl: InferYardIssueRef | undefined;
  dryRun: boolean;
}

export interface ReplyFeedbackOptions extends FeedbackProjectTargetOptions {
  command: "resolve" | "reply";
  help: boolean;
  ids: number[];
  reply: string;
  replyFile: string | undefined;
  repliedBy: string | undefined;
  issueUrl: InferYardIssueRef | undefined;
  dryRun: boolean;
}

export type FeedbackTriageOptions =
  | PullFeedbackOptions
  | MarkInvestigatingOptions
  | ReplyFeedbackOptions;

export const FEEDBACK_TRIAGE_USAGE: string;
export const INFERYARD_FEEDBACK_SOURCES: readonly InferYardFeedbackSource[];
export const FEEDBACK_STATUSES: readonly FeedbackStatus[];
export const REPLYABLE_FEEDBACK_STATUSES: readonly ("open" | "investigating")[];
export const FEEDBACK_CATEGORIES: readonly FeedbackCategory[];
export const DEFAULT_FEEDBACK_OUT_DIR: string;
export const DEFAULT_SUPABASE_PROJECT_NAME: string;
export const DEFAULT_PULL_LIMIT: number;
export const MAX_PULL_LIMIT: number;
export const MAX_ADMIN_REPLY_LENGTH: number;
export const SOURCE_SET: Set<InferYardFeedbackSource>;
export const STATUS_SET: Set<FeedbackStatus>;
export const CATEGORY_SET: Set<FeedbackCategory>;

export function parsePositiveInt(raw: unknown, label: string): number;
export function parseCsvList(raw: string): string[];
export function validateProjectRef(raw: string): string;
export function extractProjectRefFromUrl(rawUrl: string | undefined): string | null;
export function parseInferYardIssueUrl(raw: string): InferYardIssueRef;
export function validateGitHubLogin(raw: string): string;
export function normalizeAdminReply(raw: unknown): string;
export function readReplyFile(filePath: string): string;
export function parseFeedbackTriageArgs(argv: string[]): FeedbackTriageOptions;
