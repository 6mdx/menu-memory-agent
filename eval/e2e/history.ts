import type { ModelMessage } from "ai";

/**
 * Anthropic binds each thinking block's signature to the system prompt it was produced under.
 * The system prompt changes between turns (memory/profile), so replaying reasoning parts in
 * history is rejected with a 400. Drop them before storing response messages as history.
 */
export function stripReasoning(messages: ModelMessage[]): ModelMessage[] {
  return messages
    .map((m) =>
      m.role === "assistant" && Array.isArray(m.content)
        ? { ...m, content: m.content.filter((p) => p.type !== "reasoning") }
        : m,
    )
    .filter((m) => !(m.role === "assistant" && Array.isArray(m.content) && m.content.length === 0));
}
