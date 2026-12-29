import { mergeTailwindClasses } from "@/lib/tw-merge";

export type ClassDictionary = Record<string, unknown>;
export type ClassArray = ClassValue[];
export type ClassPrimitive = string | number | bigint | boolean;
export type ClassCollection = ClassArray | ClassDictionary;
export type ClassValue = ClassPrimitive | ClassCollection | null | undefined;

function appendClass(input: ClassValue, out: string[]): void {
  if (!input) return;
  if (typeof input === "string" || typeof input === "number" || typeof input === "bigint") {
    out.push(String(input));
    return;
  }
  if (typeof input !== "object") return;
  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i += 1) {
      appendClass(input[i], out);
    }
    return;
  }
  for (const key in input) {
    if (Object.prototype.hasOwnProperty.call(input, key) && input[key]) {
      out.push(key);
    }
  }
}

export function joinClasses(...inputs: ClassValue[]): string {
  const out: string[] = [];
  for (let i = 0; i < inputs.length; i += 1) {
    appendClass(inputs[i], out);
  }
  return out.join(" ");
}

export function cn(...inputs: ClassValue[]): string {
  return mergeTailwindClasses(joinClasses(...inputs));
}
