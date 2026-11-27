import { type Classifier, createClaudeClassifier, createJevClassifier, withFallback } from "../memory/classify";

export const VARIANTS = ["naive", "structured-claude", "structured-jev"] as const;
export type Variant = (typeof VARIANTS)[number];

export function parseVariant(raw: string): Variant {
  if ((VARIANTS as readonly string[]).includes(raw)) return raw as Variant;
  throw new Error(`Unknown MEMORY_VARIANT "${raw}". Use one of: ${VARIANTS.join(", ")}`);
}

export function createClassifier(variant: Variant): Classifier | null {
  if (variant === "naive") return null;
  const claude = createClaudeClassifier();
  if (variant === "structured-claude") return claude;
  return withFallback(createJevClassifier(), claude, Number(process.env.CLASSIFIER_TIMEOUT_MS ?? 1500));
}
