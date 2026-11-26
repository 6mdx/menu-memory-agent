import { getDb } from "../db/client";
import { DEFAULT_THRESHOLDS } from "../memory/gate";
import { createStore } from "../memory/store";
import type { TurnDeps } from "./runTurn";
import { createClassifier, parseVariant, type Variant } from "./variants";

let cached: (TurnDeps & { variant: Variant; store: ReturnType<typeof createStore> }) | undefined;

export function getServerDeps() {
  if (!cached) {
    const variant = parseVariant(process.env.MEMORY_VARIANT ?? "structured-jev");
    const tau = Number(process.env.SCOPE_TAU);
    cached = {
      variant,
      store: createStore(getDb()),
      classifier: createClassifier(variant),
      thresholds: { ...DEFAULT_THRESHOLDS, scope: Number.isFinite(tau) && tau > 0 ? tau : DEFAULT_THRESHOLDS.scope },
    };
  }
  return cached;
}
