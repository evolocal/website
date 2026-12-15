import { describe, expect, it } from "vitest";

import {
  extractDiagnosticsSummary,
  formatCompactHardware,
  formatCompactRelativeTime,
  getTicketPreview,
} from "@/components/admin/views/feedback-diagnostics";

describe("extractDiagnosticsSummary", () => {
  it("returns null for empty or null diagnostics", () => {
    expect(extractDiagnosticsSummary(null)).toBeNull();
    expect(extractDiagnosticsSummary({})).toBeNull();
  });

  it("extracts structured InferYard diagnostics fields cleanly", () => {
    const summary = extractDiagnosticsSummary({
      schema_version: "feedback-diagnostics.v1",
      client: "studio",
      studio_version: "0.0.57",
      cli_version: "0.0.57",
      git_commit: "abc1234",
      os_version: "macOS 15.2",
      cpu: "Apple M4",
      memory_gb: 16,
      gpus: ["Apple M4 (10-core)"],
      error_code: "cli_blocked",
      error_headline: "CLI 启动被本地权限策略拦截",
      limitations: ["缺少可执行权限", "缺少可执行权限", "macOS Quarantine 标记未清除"],
      error_details: {
        binary: "/usr/local/bin/inferyard",
        exit_code: 126,
      },
      log_tail: "line 1\nline 2\n",
    });

    expect(summary).not.toBeNull();
    expect(summary?.hasStructuredContent).toBe(true);
    expect(summary?.errorHeadline).toBe("CLI 启动被本地权限策略拦截");
    expect(summary?.limitations).toEqual(["缺少可执行权限", "macOS Quarantine 标记未清除"]);
    expect(summary?.errorDetailText).toBeNull();
    expect(summary?.errorDetails).toEqual([
      { key: "binary", label: "binary", value: "/usr/local/bin/inferyard" },
      { key: "exit_code", label: "exit_code", value: "126" },
    ]);
    expect(summary?.logTail).toBe("line 1\nline 2");
    expect(summary?.extraEnv.map((e) => `${e.label}:${e.value}`)).toEqual([
      "Studio:0.0.57",
      "CLI:0.0.57",
      "Commit:abc1234",
      "系统版本:macOS 15.2",
      "CPU:Apple M4",
      "内存:16 GB",
      "GPU:Apple M4 (10-core)",
    ]);
  });

  it("handles string error_details and top-level exit_code", () => {
    const summary = extractDiagnosticsSummary({
      error_details: "PRIVATE_STACK_TRACE",
      exit_code: 137,
    });

    expect(summary?.hasStructuredContent).toBe(true);
    expect(summary?.errorDetailText).toBe("PRIVATE_STACK_TRACE");
    expect(summary?.errorDetails).toEqual([]);
    expect(summary?.extraEnv).toEqual([{ key: "exit_code", label: "退出码", value: "137" }]);
  });

  it("marks unrecognized payload as non-structured so raw JSON auto-expands", () => {
    const summary = extractDiagnosticsSummary({ custom_flag: true });
    expect(summary).not.toBeNull();
    expect(summary?.hasStructuredContent).toBe(false);
  });
});

describe("getTicketPreview", () => {
  it("prefers collapsed user description when present", () => {
    expect(
      getTicketPreview({
        description: "直接点击启动服务按钮\n就会报错",
        diagnostics: { error_headline: "fallback headline" },
      }),
    ).toEqual({ text: "直接点击启动服务按钮 就会报错", kind: "description" });
  });

  it("falls back to diagnostic error_headline or limitations when description is empty", () => {
    expect(
      getTicketPreview({
        description: "   ",
        diagnostics: { error_headline: "运行提前中断" },
      }),
    ).toEqual({ text: "运行提前中断", kind: "diagnostic" });

    expect(
      getTicketPreview({
        description: "",
        diagnostics: { limitations: ["显存不足"] },
      }),
    ).toEqual({ text: "显存不足", kind: "diagnostic" });
  });

  it("returns empty placeholder when neither description nor diagnostics headline exists", () => {
    expect(getTicketPreview({ description: "", diagnostics: null })).toEqual({
      text: "未填写文字说明",
      kind: "empty",
    });
  });
});

describe("formatCompactHardware & formatCompactRelativeTime", () => {
  it("avoids duplicating hardware_class next to hardware_label", () => {
    expect(
      formatCompactHardware({
        hardware_label: "Apple M4 · 16GB",
        hardware_class: "apple-m4-16gb",
      }),
    ).toBe("Apple M4 · 16GB");

    expect(
      formatCompactHardware({
        hardware_label: "",
        hardware_class: "apple-m4-16gb",
      }),
    ).toBe("apple-m4-16gb");
  });

  it("formats compact relative timestamps cleanly", () => {
    const now = new Date(2026, 11, 15, 13, 30, 0);
    expect(formatCompactRelativeTime(new Date(2026, 11, 15, 13, 29, 30).toISOString(), now)).toBe("刚刚");
    expect(formatCompactRelativeTime(new Date(2026, 11, 15, 13, 10, 0).toISOString(), now)).toBe("20 分钟前");
    expect(formatCompactRelativeTime(new Date(2026, 11, 15, 11, 29, 0).toISOString(), now)).toBe("11:29");
    expect(formatCompactRelativeTime(new Date(2026, 11, 14, 17, 51, 0).toISOString(), now)).toBe("昨天 17:51");
    expect(formatCompactRelativeTime(new Date(2026, 10, 2, 9, 0, 0).toISOString(), now)).toBe("11-02");
    expect(formatCompactRelativeTime(new Date(2025, 10, 2, 9, 0, 0).toISOString(), now)).toBe("2025-11-02");
  });
});
