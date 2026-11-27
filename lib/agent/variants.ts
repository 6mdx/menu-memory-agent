import { type Classifier, createClaudeClassifier, createJevClassifier, withFallback } from "../memory/classify";

export const VARIANTS = ["naive", "structured-claude", "structured-jev"] as const;
export type Variant = (typeof VARIANTS)[number];

export function parseVariant(raw: string): Variant {
  if ((VARIANTS as readonly string[]).includes(raw)) return raw as Variant;
  throw new Error(`Unknown MEMORY_VARIANT "${raw}". Use one of: ${VARIANTS.join(", ")}`);
}

/** Jev timeout in ms; empty, junk or non-positive values fall back to 1500. */
export function parseTimeoutMs(raw: string | undefined): number {
  const t = Number(raw);
  return raw !== undefined && Number.isFinite(t) && t > 0 ? t : 1500;
}

export function createClassifier(variant: Variant): Classifier | null {
  if (variant === "naive") return null;
  const claude = createClaudeClassifier();
  if (variant === "structured-claude") return claude;
  return withFallback(createJevClassifier(), claude, parseTimeoutMs(process.env.CLASSIFIER_TIMEOUT_MS));
}
