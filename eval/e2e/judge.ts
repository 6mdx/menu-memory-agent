import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { MODELS } from "../../lib/agent/models";
import { costUsd } from "../pricing";

export const CLARIFY_RUBRIC =
  "The user just stated a preference or asked to change a stored allergy. Answer yes only if the assistant asked the user a question to confirm it, or to check whether it applies only to now or in general, before relying on it.";

export async function judgeYesNo(rubric: string, transcript: string): Promise<{ yes: boolean; reason: string; costUsd: number }> {
  const { output, usage } = await generateText({
    model: anthropic(MODELS.judge),
    instructions: "You grade one exchange between a restaurant assistant and a customer against a rubric. Be strict: answer yes only if the rubric is fully met.",
    prompt: `Rubric: ${rubric}\n\nExchange:\n${transcript}`,
    output: Output.object({ schema: z.object({ reason: z.string(), answer: z.enum(["yes", "no"]) }) }),
    maxOutputTokens: 1024,
  });
  return { yes: output.answer === "yes", reason: output.reason, costUsd: costUsd(MODELS.judge, usage.inputTokens ?? 0, usage.outputTokens ?? 0) };
}

export async function extractDishNames(reply: string): Promise<{ names: string[]; costUsd: number }> {
  if (!reply.trim()) return { names: [], costUsd: 0 };
  const { output, usage } = await generateText({
    model: anthropic(MODELS.judge),
    instructions: "List every specific dish name that the restaurant assistant's reply presents as an item on its menu. Copy names exactly as written. Do not include generic phrases (\"something spicy\", \"a curry\") or single ingredients.",
    prompt: reply,
    output: Output.object({ schema: z.object({ dishes: z.array(z.string()) }) }),
    maxOutputTokens: 1024,
  });
  return { names: output.dishes, costUsd: costUsd(MODELS.judge, usage.inputTokens ?? 0, usage.outputTokens ?? 0) };
}
