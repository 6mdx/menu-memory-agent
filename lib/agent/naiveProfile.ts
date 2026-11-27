import { anthropic } from "@ai-sdk/anthropic";
import { generateText, type LanguageModel } from "ai";
import type { Store } from "../memory/store";
import { MODELS } from "./models";

export function buildProfilePrompt(oldProfile: string, userText: string, assistantText: string): string {
  return [
    `Current profile:\n${oldProfile.trim() || "(empty)"}`,
    `Latest exchange:\nUser: ${userText}\nAssistant: ${assistantText}`,
    "Rewrite the profile so it reflects everything known about this customer's food preferences, restrictions, allergies, budget and spice tolerance. Keep it under 120 words. Output only the profile text.",
  ].join("\n\n");
}

/** The naive baseline: one free-text profile, rewritten by Haiku after every turn. */
export async function updateProfile(args: {
  store: Store; userId: string; userText: string; assistantText: string; model?: LanguageModel;
}): Promise<{ inputTokens: number; outputTokens: number }> {
  const old = await args.store.getProfile(args.userId);
  const { text, usage } = await generateText({
    model: args.model ?? anthropic(MODELS.summarizer),
    instructions: "You maintain a short free-text profile of a restaurant customer.",
    prompt: buildProfilePrompt(old, args.userText, args.assistantText),
    maxOutputTokens: 1024,
  });
  if (text.trim()) await args.store.setProfile(args.userId, text.trim());
  return { inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 };
}
