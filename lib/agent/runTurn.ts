import { anthropic } from "@ai-sdk/anthropic";
import { isStepCount, type LanguageModel, type ModelMessage, streamText } from "ai";
import type { Classifier } from "../memory/classify";
import type { Thresholds } from "../memory/gate";
import { effectiveFacts } from "../memory/rules";
import type { Store } from "../memory/store";
import { MODELS } from "./models";
import { systemMessages } from "./prompt";
import { buildTools } from "./tools";
import type { Variant } from "./variants";

export interface TurnDeps {
  store: Store;
  classifier: Classifier | null;
  thresholds?: Thresholds;
  model?: LanguageModel;
}

export interface RunTurnInput {
  userId: string;
  conversationId: string;
  /** 1-based count of user messages in this conversation, including the current one. */
  turnIndex: number;
  variant: Variant;
  messages: ModelMessage[];
  deps: TurnDeps;
  abortSignal?: AbortSignal;
}

/** Shared by /api/chat and the eval harness. userId/conversationId come from the caller, never from the model. */
export async function runTurn(input: RunTurnInput) {
  const { deps, variant } = input;
  const facts = variant === "naive" ? [] : effectiveFacts(await deps.store.activeFacts(input.userId, input.conversationId));
  const profile = variant === "naive" ? await deps.store.getProfile(input.userId) : "";
  const tools = buildTools({
    store: deps.store, classifier: deps.classifier, thresholds: deps.thresholds, variant,
    userId: input.userId, conversationId: input.conversationId, turnIndex: input.turnIndex,
    turnState: { clarified: false },
  });
  return streamText({
    model: deps.model ?? anthropic(MODELS.chat),
    instructions: systemMessages(variant, facts, profile),
    messages: input.messages,
    tools,
    stopWhen: isStepCount(8),
    maxOutputTokens: 4000,
    providerOptions: { anthropic: { effort: "low" } },
    abortSignal: input.abortSignal,
  });
}
