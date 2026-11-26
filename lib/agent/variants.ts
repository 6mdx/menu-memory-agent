import { type Classifier, createClaudeClassifier } from "../memory/classify";

export const VARIANTS = ["naive", "structured-claude", "structured-jev"] as const;
export type Variant = (typeof VARIANTS)[number];

export function parseVariant(raw: string): Variant {
  if ((VARIANTS as readonly string[]).includes(raw)) return raw as Variant;
  throw new Error(`Unknown MEMORY_VARIANT "${raw}". Use one of: ${VARIANTS.join(", ")}`);
}

export function createClassifier(variant: Variant): Classifier | null {
  if (variant === "naive") return null;
  // Task 16 replaces the structured-jev branch with Jev + fallback.
  return createClaudeClassifier();
}
