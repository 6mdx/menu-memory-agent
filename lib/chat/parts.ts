import type { UIMessage } from "ai";
import type { RecommendedCard } from "../agent/tools";

export interface QuickReply { label: string; text: string }

type LooseToolPart = { type: string; state?: string; output?: unknown };
type Part = UIMessage["parts"][number] | LooseToolPart | Record<string, unknown>;

const SCOPE_REPLIES: QuickReply[] = [
  { label: "From now on", text: "From now on." },
  { label: "Just this chat", text: "Just for this conversation." },
];
const CONFIRM_REPLIES: QuickReply[] = [
  { label: "Yes, remove it", text: "Yes, remove it." },
  { label: "No, keep it", text: "No, keep it." },
];
const NOTE_STATUSES = new Set(["committed", "superseded", "removed"]);

function finishedOutput(part: Part, toolName: string): Record<string, unknown> | null {
  const p = part as LooseToolPart;
  if (p.type !== `tool-${toolName}` || p.state !== "output-available") return null;
  return p.output && typeof p.output === "object" ? (p.output as Record<string, unknown>) : null;
}

/** Buttons for the agent's pending question, read only from tool results, never from reply text. */
export function quickRepliesFor(message: UIMessage | undefined): QuickReply[] {
  if (!message || message.role !== "assistant") return [];
  for (const part of [...message.parts].reverse()) {
    const status = finishedOutput(part, "propose_memory")?.status;
    if (status === "needs_clarification") return SCOPE_REPLIES;
    if (status === "needs_confirmation") return CONFIRM_REPLIES;
  }
  return [];
}

/** Text for a memory chip when a fact was saved, updated or removed. */
export function memoryNoteOf(part: Part): string | null {
  const out = finishedOutput(part, "propose_memory") ?? finishedOutput(part, "forget_memory");
  if (!out || !NOTE_STATUSES.has(String(out.status)) || typeof out.message !== "string") return null;
  return out.message;
}

export function recommendedCardsOf(part: Part): RecommendedCard[] | null {
  const out = finishedOutput(part, "recommend_items");
  const cards = out?.recommended;
  return Array.isArray(cards) && cards.length > 0 ? (cards as RecommendedCard[]) : null;
}

/** The chat transport puts the response body in error.message; our routes send { error }. */
export function errorText(error: Error): string {
  try {
    const parsed = JSON.parse(error.message) as { error?: unknown };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {
    // not JSON
  }
  return error.message;
}
