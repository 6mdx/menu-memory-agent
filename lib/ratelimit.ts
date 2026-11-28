import { and, count, eq, gte, sql } from "drizzle-orm";
import { chatEvents, conversations } from "./db/schema";
import type { DB } from "./db/types";
import { MAX_MESSAGE_CHARS } from "./chat/limits";

export const LIMITS = {
  messagesPerWindow: 30,
  windowMinutes: 10,
  maxMessageChars: MAX_MESSAGE_CHARS,
  maxTurnsPerConversation: 40,
};

export type RateLimitResult = { ok: true } | { ok: false; status: 404 | 429; reason: string };

/** Counts in Postgres so limits hold across restarts. Records the message when allowed. */
export async function checkRateLimit(db: DB, userId: string, conversationId: string, now = new Date()): Promise<RateLimitResult> {
  const [conv] = await db.select({ turnCount: conversations.turnCount }).from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)));
  if (!conv) return { ok: false, status: 404, reason: "Conversation not found." };
  if (conv.turnCount >= LIMITS.maxTurnsPerConversation) {
    return { ok: false, status: 429, reason: "This conversation has reached its limit. Start a new conversation." };
  }

  const since = new Date(now.getTime() - LIMITS.windowMinutes * 60_000);
  const [{ n }] = await db.select({ n: count() }).from(chatEvents)
    .where(and(eq(chatEvents.userId, userId), gte(chatEvents.createdAt, since)));
  if (n >= LIMITS.messagesPerWindow) {
    return { ok: false, status: 429, reason: "Too many messages. Please wait a few minutes." };
  }

  await db.insert(chatEvents).values({ userId, conversationId, createdAt: now });
  await db.update(conversations).set({ turnCount: sql`${conversations.turnCount} + 1` }).where(eq(conversations.id, conversationId));
  return { ok: true };
}
