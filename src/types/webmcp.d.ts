export interface WebMcpAnnotations {
  readOnlyHint?: boolean;
  openWorldHint?: boolean;
  idempotentHint?: boolean;
}

export interface WebMcpToolSpecInput {
  name: string;
  naturalLanguageProperties: {
    title?: string;
    description: string;
    inputSchema: Record<string, unknown>;
    outputSchema: Record<string, unknown>;
  };
  annotations?: WebMcpAnnotations;
  execute: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface WebMcpLegacyToolInput {
  name: string;
  title?: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: WebMcpAnnotations;
  execute: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface WebMcpRegisterOptions {
  signal?: AbortSignal;
}

export interface WebMcpToolManager {
  registerTool: (tool: WebMcpToolSpecInput, options?: WebMcpRegisterOptions) => Promise<unknown> | unknown;
}

export interface WebMcpModelContext {
  registerTool: (tool: WebMcpLegacyToolInput, options?: WebMcpRegisterOptions) => Promise<unknown> | unknown;
}

declare global {
  interface Window {
    toolManager?: WebMcpToolManager;
  }

  interface Document {
    modelContext?: WebMcpModelContext;
  }

  interface Navigator {
    modelContext?: WebMcpModelContext;
  }
}

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface FormHTMLAttributes<T> {
    toolname?: string;
    tooldescription?: string;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface InputHTMLAttributes<T> {
    toolparamdescription?: string;
  }
}
