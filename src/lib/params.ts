export type ParamValue = string | string[] | undefined;

const DECIMAL_INT_RE = /^\d+$/;

export function paramString(value: ParamValue): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export function paramPositiveInt(value: ParamValue): number | undefined {
  const raw = paramString(value).trim();
  if (!DECIMAL_INT_RE.test(raw)) return undefined;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : undefined;
}

export function paramPage(value: ParamValue): number {
  return paramPositiveInt(value) ?? 1;
}
