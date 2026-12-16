"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/i18n/context";

export function InlineConfirmButton({
  label,
  confirmLabel,
  warning,
  disabled = false,
  onConfirm,
}: {
  label: string;
  confirmLabel?: string;
  warning?: string;
  disabled?: boolean;
  onConfirm: () => Promise<void> | void;
}) {
  const locale = useLocale();
  const resolvedConfirm = confirmLabel ?? (locale === "zh" ? "确认删除" : "Confirm delete");
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!armed) {
    return (
      <Button
        variant="danger"
        size="sm"
        disabled={disabled}
        onClick={() => {
          setError(null);
          setArmed(true);
        }}
      >
        {label}
      </Button>
    );
  }

  return (
    <div className="space-y-rel-group border border-red/40 bg-red-tint p-inset-nested-sm">
      {warning && <p className="text-xs leading-relaxed text-red">{warning}</p>}
      {error && (
        <p role="alert" className="border border-red/40 bg-paper px-inset-nested-sm py-inset-control-compact-y text-xs text-red">
          {locale === "zh" ? `操作失败：${error}` : `Action failed: ${error}`}
        </p>
      )}
      <div className="flex flex-wrap gap-rel-tight">
        <Button
          variant="danger"
          size="sm"
          disabled={busy || disabled}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onConfirm();
              setArmed(false);
            } catch (err) {
              setError(
                err instanceof Error
                  ? err.message
                  : locale === "zh"
                    ? "请求失败，请重试。"
                    : "Request failed. Please try again.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? (locale === "zh" ? "处理中..." : "Working...") : resolvedConfirm}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => {
            setError(null);
            setArmed(false);
          }}
        >
          {locale === "zh" ? "取消" : "Cancel"}
        </Button>
      </div>
    </div>
  );
}
