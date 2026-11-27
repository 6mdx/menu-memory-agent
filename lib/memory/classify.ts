import { choice, noul, TypeSafeClient } from "@typesafe-ai/sdk";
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

export interface JevAnswers {
  is_preference: { noul: number };
  scope: { choice: Scope; probabilities: Record<Scope, number> };
  strength?: { choice: Strength; probabilities: Record<Strength, number> };
}

/** Gating uses the chosen option's probability (per the Jev docs), and the Noul value directly. */
export function fromJevAnswers(a: JevAnswers, latencyMs: number, inputTokens: number | null): Classification {
  return {
    isPreference: a.is_preference.noul,
    scope: { choice: a.scope.choice, p: a.scope.probabilities[a.scope.choice] },
    strength: a.strength ? { choice: a.strength.choice, p: a.strength.probabilities[a.strength.choice] } : null,
    decidedBy: "jev",
    model: MODELS.jev,
    latencyMs,
    ...(inputTokens === null ? {} : { usage: { inputTokens, outputTokens: 0 } }),
  };
}

/** The client is built on first use so a missing API key rejects inside classify (and falls back) instead of at startup. */
export function createJevClassifier(injected?: TypeSafeClient): Classifier {
  let memo: TypeSafeClient | undefined = injected;
  return {
    name: "jev",
    async classify(c, opts) {
      const t0 = performance.now();
      const client = (memo ??= new TypeSafeClient({ defaultModel: MODELS.jev, retry: { maxRetries: 0 } }));
      const state = buildState(c);
      const base = {
        is_preference: noul(QUESTIONS.isPreference),
        scope: choice(QUESTIONS.scope.text, { ...QUESTIONS.scope.options }),
      };
      if (needsStrengthQuestion(c.fact.type)) {
        const { answers, usage } = await client.systemOne(
          { state, questions: { ...base, strength: choice(QUESTIONS.strength.text, { ...QUESTIONS.strength.options }) } },
          { signal: opts?.signal },
        );
        return fromJevAnswers(answers as JevAnswers, performance.now() - t0, usage?.input_tokens ?? null);
      }
      const { answers, usage } = await client.systemOne({ state, questions: base }, { signal: opts?.signal });
      return fromJevAnswers(answers as JevAnswers, performance.now() - t0, usage?.input_tokens ?? null);
    },
  };
}

/** Primary (Jev) with a hard timeout; on error or timeout the fallback runs and decidedBy becomes "fallback". */
export function withFallback(primary: Classifier, fallback: Classifier, timeoutMs: number): Classifier {
  return {
    name: `${primary.name}>${fallback.name}`,
    async classify(c) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`${primary.name} timed out after ${timeoutMs} ms`));
        }, timeoutMs);
      });
      try {
        return await Promise.race([primary.classify(c, { signal: controller.signal }), timeout]);
      } catch (err) {
        console.warn(`[classifier] ${primary.name} failed, using ${fallback.name}:`, err instanceof Error ? err.message : err);
        const r = await fallback.classify(c);
        return { ...r, decidedBy: "fallback" };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
