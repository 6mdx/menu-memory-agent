import { anthropic } from "@ai-sdk/anthropic";
import { generateText, type LanguageModel, Output } from "ai";
import { z } from "zod";
import { MODELS } from "../agent/models";
import { buildState, type Candidate, QUESTIONS } from "./questions";
import { needsStrengthQuestion } from "./rules";
import type { Scope, Strength } from "./types";

export type { Candidate } from "./questions";

export interface Classification {
  isPreference: number;
  scope: { choice: Scope; p: number };
  strength: { choice: Strength; p: number } | null;
  decidedBy: "jev" | "claude" | "fallback";
  model: string;
  latencyMs: number;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface Classifier {
  name: string;
  classify(c: Candidate, opts?: { signal?: AbortSignal }): Promise<Classification>;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export const ClaudeOutput = z.object({
  is_preference: z.number(),
  scope: z.object({ choice: z.enum(["permanent", "conversation"]), probability: z.number() }),
  strength: z.object({ choice: z.enum(["hard", "soft"]), probability: z.number() }).nullable(),
});
export type ClaudeOutput = z.infer<typeof ClaudeOutput>;

export function fromClaudeOutput(
  o: ClaudeOutput,
  askStrength: boolean,
  latencyMs: number,
  usage?: { inputTokens: number; outputTokens: number },
): Classification {
  return {
    isPreference: clamp01(o.is_preference),
    scope: { choice: o.scope.choice, p: clamp01(o.scope.probability) },
    strength: askStrength && o.strength ? { choice: o.strength.choice, p: clamp01(o.strength.probability) } : null,
    decidedBy: "claude",
    model: MODELS.classifierFallback,
    latencyMs,
    ...(usage ? { usage } : {}),
  };
}

function claudePrompt(c: Candidate): string {
  const state = buildState(c);
  const askStrength = needsStrengthQuestion(c.fact.type);
  return [
    `utterance: ${JSON.stringify(state.utterance)}`,
    `proposed_fact: ${state.proposed_fact}`,
    state.recent_context ? `recent_context: ${state.recent_context}` : "",
    "",
    `1. is_preference: ${QUESTIONS.isPreference} Give the probability (0-1) that the answer is yes.`,
    `2. scope: ${QUESTIONS.scope.text} permanent = ${QUESTIONS.scope.options.permanent} conversation = ${QUESTIONS.scope.options.conversation} Give your choice and the probability (0-1) that it is right.`,
    askStrength
      ? `3. strength: ${QUESTIONS.strength.text} hard = ${QUESTIONS.strength.options.hard} soft = ${QUESTIONS.strength.options.soft} Give your choice and the probability (0-1) that it is right.`
      : "3. strength: return null.",
    "Use calibrated probabilities: 0.5 means a coin flip, 0.95 means you would be wrong about 1 time in 20.",
  ].filter(Boolean).join("\n");
}

export function createClaudeClassifier(model: LanguageModel = anthropic(MODELS.classifierFallback)): Classifier {
  return {
    name: "claude",
    async classify(c, opts) {
      const t0 = performance.now();
      const { output, usage } = await generateText({
        model,
        instructions: "You classify short statements made by restaurant customers. Answer only with the requested JSON.",
        prompt: claudePrompt(c),
        output: Output.object({ schema: ClaudeOutput }),
        maxOutputTokens: 1024,
        abortSignal: opts?.signal,
      });
      return fromClaudeOutput(output, needsStrengthQuestion(c.fact.type), performance.now() - t0, {
        inputTokens: usage.inputTokens ?? 0,
        outputTokens: usage.outputTokens ?? 0,
      });
    },
  };
}
