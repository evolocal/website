import { afterEach, describe, expect, it, vi } from "vitest";

import { registerWebMcpTools } from "@/components/site/webmcp-registrar";
import { MCP_TOOLS } from "@/modules/agent-ready/mcp-tools";
import type { WebMcpToolSpecInput } from "@/types/webmcp";

describe("WebMCP browser tool contract alignment with /mcp", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("aligns shared browser WebMCP tool names, schemas, and annotations with MCP_TOOLS", () => {
    const registered: WebMcpToolSpecInput[] = [];
    const prevWindow = globalThis.window;

    try {
      const controller = new AbortController();
      Object.defineProperty(globalThis, "window", {
        value: {
          toolManager: {
            registerTool: (tool: WebMcpToolSpecInput) => {
              registered.push(tool);
            },
          },
        },
        configurable: true,
      });

      expect(registerWebMcpTools(controller.signal)).toBe(5);
      expect(registered.map((tool) => tool.name)).toEqual([
        "search_evolocal",
        "list_local_ai_tools",
        "get_tool_detail",
        "list_benchmarks",
        "navigate_section",
      ]);
      expect(registered.map((tool) => tool.name)).not.toContain("filter_local_ai_tools");
      expect(registered.map((tool) => tool.name)).not.toContain("get_benchmark_summary");

      const serverTools = new Map(MCP_TOOLS.map((tool) => [tool.name, tool]));
      for (const tool of registered) {
        if (tool.name === "navigate_section") {
          expect(tool.naturalLanguageProperties.inputSchema.additionalProperties).toBe(false);
          continue;
        }
        const serverTool = serverTools.get(tool.name as (typeof MCP_TOOLS)[number]["name"]);
        expect(serverTool?.name, `WebMCP tool ${tool.name} must exist in MCP_TOOLS`).toBe(tool.name);
        expect(tool.naturalLanguageProperties.title).toBe(serverTool!.title);
        expect(tool.naturalLanguageProperties.description).toBe(serverTool!.description);
        expect(tool.naturalLanguageProperties.inputSchema).toEqual(serverTool!.inputSchema);
        expect(tool.annotations).toEqual(serverTool!.annotations);
      }
    } finally {
      Object.defineProperty(globalThis, "window", { value: prevWindow, configurable: true });
    }
  });

  it("calls /mcp with the aligned tool names when static data fallback triggers", async () => {
    const registered: WebMcpToolSpecInput[] = [];
    const prevWindow = globalThis.window;
    const calledToolNames: string[] = [];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "/mcp") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          params?: { name?: string };
        };
        if (body.params?.name) calledToolNames.push(body.params.name);
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: 1, result: { structuredContent: { total: 0, items: [] } } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Unavailable", { status: 503 });
    });

    try {
      const controller = new AbortController();
      Object.defineProperty(globalThis, "window", {
        value: {
          toolManager: {
            registerTool: (tool: WebMcpToolSpecInput) => {
              registered.push(tool);
            },
          },
        },
        configurable: true,
      });

      registerWebMcpTools(controller.signal);

      const listTools = registered.find((tool) => tool.name === "list_local_ai_tools");
      const listBenchmarks = registered.find((tool) => tool.name === "list_benchmarks");
      expect(listTools?.name).toBe("list_local_ai_tools");
      expect(listBenchmarks?.name).toBe("list_benchmarks");

      await listTools!.execute({ category: "inference" });
      await listBenchmarks!.execute({ hardware: "M4" });

      expect(calledToolNames).toEqual(["list_local_ai_tools", "list_benchmarks"]);
      expect(fetchSpy).toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, "window", { value: prevWindow, configurable: true });
    }
  });

  it("falls back to /mcp in search_evolocal when benchmarks snapshot fails but keeps valid empty snapshots local", async () => {
    const registered: WebMcpToolSpecInput[] = [];
    const prevWindow = globalThis.window;
    let benchmarksStatus = 503;
    let mcpCalls = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "/mcp") {
        mcpCalls += 1;
        return Response.json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            structuredContent: {
              query: "Qwen3",
              locale: "en",
              tools: [],
              benchmarks: [{ id: "qwen3-8b|0" }],
              posts: [],
              feed: [],
            },
          },
        });
      }
      if (url === "/data/benchmarks.json") {
        if (benchmarksStatus !== 200) return new Response(null, { status: benchmarksStatus });
        return Response.json({ benchmarks: [] });
      }
      return Response.json({ tools: [], posts: [], items: [] });
    });

    try {
      const controller = new AbortController();
      Object.defineProperty(globalThis, "window", {
        value: {
          toolManager: {
            registerTool: (tool: WebMcpToolSpecInput) => {
              registered.push(tool);
            },
          },
        },
        configurable: true,
      });

      registerWebMcpTools(controller.signal);
      const searchTool = registered.find((tool) => tool.name === "search_evolocal");
      expect(searchTool?.name).toBe("search_evolocal");

      const fallbackRes = (await searchTool!.execute({ query: "Qwen3" })) as {
        benchmarks?: Array<{ id: string }>;
      };
      expect(mcpCalls).toBe(1);
      expect(fallbackRes.benchmarks?.map((b) => b.id)).toEqual(["qwen3-8b|0"]);

      benchmarksStatus = 200;
      const localEmptyRes = (await searchTool!.execute({ query: "Qwen3" })) as {
        benchmarks?: unknown[];
      };
      expect(mcpCalls).toBe(1);
      expect(localEmptyRes.benchmarks).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, "window", { value: prevWindow, configurable: true });
    }
  });
});
