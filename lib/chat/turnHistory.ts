import type { UIMessage } from "ai";
import { ConversationAccessError, type Store, type StoredMessage } from "../memory/store";
import { MAX_MESSAGE_CHARS } from "./limits";
import { textOf } from "./title";

const MESSAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** The client sent a message id that belongs to a stored non-user message. */
export class MessageIdConflictError extends Error {
  constructor(id: string) { super(`Message id ${id} belongs to another role`); this.name = "MessageIdConflictError"; }
}

const FINISHED_TOOL_STATES = new Set(["output-available", "output-error", "output-denied"]);

export type SanitizeResult = { ok: true; message: StoredMessage } | { ok: false; error: string };

/** The client sends only its new message. Keep its id and text; drop every other part. */
export function sanitizeUserMessage(raw: unknown): SanitizeResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Bad request" };
  const m = raw as { id?: unknown; role?: unknown; parts?: unknown };
  if (m.role !== "user" || typeof m.id !== "string" || !MESSAGE_ID_RE.test(m.id) || !Array.isArray(m.parts)) {
    return { ok: false, error: "Bad request" };
  }
  const text = textOf(m.parts).trim();
  if (text.length === 0 || text.length > MAX_MESSAGE_CHARS) {
    return { ok: false, error: `Messages must be 1 to ${MAX_MESSAGE_CHARS} characters.` };
  }
  return { ok: true, message: { id: m.id, role: "user", parts: [{ type: "text", text }] } };
}

/**
 * Reasoning parts are dropped: Anthropic binds thinking signatures to the system prompt,
 * which changes between turns, so replaying them is rejected (see eval/e2e/history.ts).
 */
export function toStoredMessage(m: UIMessage): StoredMessage | null {
  if (m.role !== "user" && m.role !== "assistant") return null;
  // A tool call with no result (Stop mid-call) would make the next turn fail with MissingToolResultsError.
  const parts = m.parts.filter((p) => {
    if (p.type === "reasoning") return false;
    if (p.type.startsWith("tool-") || p.type === "dynamic-tool") return FINISHED_TOOL_STATES.has(String((p as { state?: unknown }).state));
    return true;
  });
  if (parts.length === 0) return null;
  return { id: m.id, role: m.role, parts };
}

/**
 * Loads stored history, saves the new user message, and returns the messages for this turn.
 * If the message id is already stored (Retry), everything stored after it is discarded.
 * The conversation must already exist (call store.ensureConversation first).
 */
export async function buildTurnHistory(store: Store, userId: string, conversationId: string, message: StoredMessage): Promise<{ messages: UIMessage[]; turnIndex: number }> {
  const stored = await store.getMessages(userId, conversationId);
  if (stored === null) throw new ConversationAccessError(conversationId);
  const at = stored.findIndex((m) => m.id === message.id);
  if (at !== -1 && stored[at].role !== "user") throw new MessageIdConflictError(message.id);
  const prior = at === -1 ? stored : stored.slice(0, at);
  if (at !== -1) await store.deleteMessagesAfter(userId, conversationId, message.id);
  await store.appendMessages(userId, conversationId, [message]);
  const messages = [...prior, message] as unknown as UIMessage[];
  return { messages, turnIndex: messages.filter((m) => m.role === "user").length };
}
