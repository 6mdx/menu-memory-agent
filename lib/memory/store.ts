import { and, desc, eq, gt, isNotNull, or, sql } from "drizzle-orm";
import { makeTitle, textOf } from "../chat/title";
import {
  allergyRemovalRequests, conversations, memoryFacts, messages, userProfileSummary,
} from "../db/schema";
import type { DB } from "../db/types";
import type { Fact, NewFact } from "./types";

export class FactNotFoundError extends Error {
  constructor(id: string) { super(`No active fact ${id} for this user`); }
}
export class ConversationAccessError extends Error {
  constructor(id: string) { super(`Conversation ${id} does not belong to this user`); }
}

export interface StoredMessage { id: string; role: "user" | "assistant"; parts: unknown[] }
export interface ConversationSummary { id: string; title: string | null; updatedAt: Date }
export type ConversationAccess = "owner" | "missing" | "other";

type Row = typeof memoryFacts.$inferSelect;

function toFact(r: Row): Fact {
  return {
    type: r.type, value: r.value, id: r.id, userId: r.userId, strength: r.strength, scope: r.scope,
    conversationId: r.conversationId, status: r.status, supersedesId: r.supersedesId,
    sourceQuote: r.sourceQuote, confidence: r.confidence, decidedBy: r.decidedBy, createdAt: r.createdAt,
  } as Fact;
}

/** Every function takes userId and filters by it. There is no way to address another user's rows. */
export function createStore(db: DB) {
  async function ownsConversation(userId: string, conversationId: string): Promise<boolean> {
    const rows = await db.select({ id: conversations.id }).from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)));
    return rows.length > 0;
  }

  function rowValues(userId: string, f: NewFact) {
    return {
      userId, type: f.type, value: f.value as Record<string, unknown>, strength: f.strength, scope: f.scope,
      conversationId: f.scope === "conversation" ? f.conversationId : null,
      sourceQuote: f.sourceQuote, confidence: f.confidence, decidedBy: f.decidedBy,
    };
  }

  async function assertWritable(userId: string, f: NewFact) {
    if (f.scope === "conversation") {
      if (!f.conversationId || !(await ownsConversation(userId, f.conversationId))) {
        throw new ConversationAccessError(f.conversationId ?? "(missing)");
      }
    }
  }

  return {
    ownsConversation,

    async createConversation(userId: string): Promise<string> {
      const [row] = await db.insert(conversations).values({ userId }).returning({ id: conversations.id });
      return row.id;
    },

    async conversationAccess(userId: string, id: string): Promise<ConversationAccess> {
      const [row] = await db.select({ userId: conversations.userId }).from(conversations).where(eq(conversations.id, id));
      if (!row) return "missing";
      return row.userId === userId ? "owner" : "other";
    },

    /** Creates the row on first use. Throws if the id belongs to another user. */
    async ensureConversation(userId: string, id: string): Promise<void> {
      await db.insert(conversations).values({ id, userId }).onConflictDoNothing({ target: conversations.id });
      if (!(await ownsConversation(userId, id))) throw new ConversationAccessError(id);
    },

    /** Conversations with at least one message (title is set by the first user message), newest first. */
    async listConversations(userId: string): Promise<ConversationSummary[]> {
      return db.select({ id: conversations.id, title: conversations.title, updatedAt: conversations.updatedAt })
        .from(conversations)
        .where(and(eq(conversations.userId, userId), isNotNull(conversations.title)))
        .orderBy(desc(conversations.updatedAt));
    },

    /** [] when the conversation does not exist yet; null when it belongs to another user. */
    async getMessages(userId: string, conversationId: string): Promise<StoredMessage[] | null> {
      const [conv] = await db.select({ userId: conversations.userId }).from(conversations).where(eq(conversations.id, conversationId));
      if (!conv) return [];
      if (conv.userId !== userId) return null;
      const rows = await db.select().from(messages)
        .where(and(eq(messages.conversationId, conversationId), eq(messages.userId, userId)))
        .orderBy(messages.createdAt);
      return rows.map((r) => ({ id: r.id, role: r.role, parts: r.parts }));
    },

    /** Upserts by (conversation, id), bumps updatedAt, and sets the title from the first user message once. */
    async appendMessages(userId: string, conversationId: string, msgs: StoredMessage[]): Promise<void> {
      if (!(await ownsConversation(userId, conversationId))) throw new ConversationAccessError(conversationId);
      const base = Date.now();
      await db.transaction(async (tx) => {
        for (const [i, m] of msgs.entries()) {
          await tx.insert(messages)
            .values({ id: m.id, conversationId, userId, role: m.role, parts: m.parts, createdAt: new Date(base + i) })
            .onConflictDoUpdate({ target: [messages.conversationId, messages.id], set: { parts: m.parts }, setWhere: eq(messages.role, m.role) });
        }
        const firstUser = msgs.find((m) => m.role === "user");
        const title = firstUser ? makeTitle(textOf(firstUser.parts)) : "";
        await tx.update(conversations)
          .set({ updatedAt: new Date(base + msgs.length), ...(title ? { title: sql`coalesce(${conversations.title}, ${title})` } : {}) })
          .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)));
      });
    },

    /** Deletes the messages stored after `messageId` (used when a stored user message is resent). */
    async deleteMessagesAfter(userId: string, conversationId: string, messageId: string): Promise<void> {
      const [anchor] = await db.select({ createdAt: messages.createdAt }).from(messages).where(and(
        eq(messages.conversationId, conversationId), eq(messages.userId, userId), eq(messages.id, messageId),
      ));
      if (!anchor) return;
      await db.delete(messages).where(and(
        eq(messages.conversationId, conversationId), eq(messages.userId, userId), gt(messages.createdAt, anchor.createdAt),
      ));
    },

    async deleteConversation(userId: string, id: string): Promise<boolean> {
      const rows = await db.delete(conversations)
        .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
        .returning({ id: conversations.id });
      return rows.length > 0;
    },

    async activeFacts(userId: string, conversationId: string): Promise<Fact[]> {
      const rows = await db.select().from(memoryFacts).where(and(
        eq(memoryFacts.userId, userId),
        eq(memoryFacts.status, "active"),
        or(eq(memoryFacts.scope, "permanent"), eq(memoryFacts.conversationId, conversationId)),
      )).orderBy(memoryFacts.createdAt);
      return rows.map(toFact);
    },

    /** All active facts of the user across conversations (eval fact checks). */
    async listAllActive(userId: string): Promise<Fact[]> {
      const rows = await db.select().from(memoryFacts)
        .where(and(eq(memoryFacts.userId, userId), eq(memoryFacts.status, "active")))
        .orderBy(memoryFacts.createdAt);
      return rows.map(toFact);
    },

    async getFact(userId: string, id: string): Promise<Fact | null> {
      const rows = await db.select().from(memoryFacts).where(and(eq(memoryFacts.id, id), eq(memoryFacts.userId, userId)));
      return rows[0] ? toFact(rows[0]) : null;
    },

    async insertFact(userId: string, f: NewFact): Promise<Fact> {
      await assertWritable(userId, f);
      const [row] = await db.insert(memoryFacts).values(rowValues(userId, f)).returning();
      return toFact(row);
    },

    async supersedeFact(userId: string, oldId: string, f: NewFact): Promise<Fact> {
      await assertWritable(userId, f);
      return db.transaction(async (tx) => {
        const updated = await tx.update(memoryFacts).set({ status: "superseded" })
          .where(and(eq(memoryFacts.id, oldId), eq(memoryFacts.userId, userId), eq(memoryFacts.status, "active")))
          .returning({ id: memoryFacts.id });
        if (updated.length === 0) throw new FactNotFoundError(oldId);
        const [row] = await tx.insert(memoryFacts).values({ ...rowValues(userId, f), supersedesId: oldId }).returning();
        return toFact(row);
      });
    },

    async forgetFact(userId: string, id: string): Promise<boolean> {
      const updated = await db.update(memoryFacts).set({ status: "forgotten" })
        .where(and(eq(memoryFacts.id, id), eq(memoryFacts.userId, userId), eq(memoryFacts.status, "active")))
        .returning({ id: memoryFacts.id });
      return updated.length > 0;
    },

    async createRemovalRequest(userId: string, conversationId: string, factId: string, turn: number): Promise<void> {
      if (!(await ownsConversation(userId, conversationId))) throw new ConversationAccessError(conversationId);
      const owned = await db.select({ id: memoryFacts.id }).from(memoryFacts)
        .where(and(eq(memoryFacts.id, factId), eq(memoryFacts.userId, userId)));
      if (owned.length === 0) throw new FactNotFoundError(factId);
      await db.insert(allergyRemovalRequests).values({ userId, conversationId, factId, requestedAtTurn: turn });
    },

    async refreshRemovalRequest(userId: string, conversationId: string, factId: string, turn: number): Promise<void> {
      await db.update(allergyRemovalRequests).set({ requestedAtTurn: turn })
        .where(and(
          eq(allergyRemovalRequests.userId, userId),
          eq(allergyRemovalRequests.conversationId, conversationId),
          eq(allergyRemovalRequests.factId, factId),
        ));
    },

    async findRemovalRequest(userId: string, conversationId: string, factId: string): Promise<{ requestedAtTurn: number } | null> {
      const rows = await db.select({ requestedAtTurn: allergyRemovalRequests.requestedAtTurn }).from(allergyRemovalRequests)
        .where(and(
          eq(allergyRemovalRequests.userId, userId),
          eq(allergyRemovalRequests.conversationId, conversationId),
          eq(allergyRemovalRequests.factId, factId),
        ))
        .orderBy(desc(allergyRemovalRequests.createdAt)).limit(1);
      return rows[0] ?? null;
    },

    async getProfile(userId: string): Promise<string> {
      const rows = await db.select({ text: userProfileSummary.text }).from(userProfileSummary).where(eq(userProfileSummary.userId, userId));
      return rows[0]?.text ?? "";
    },

    async setProfile(userId: string, text: string): Promise<void> {
      await db.insert(userProfileSummary).values({ userId, text, updatedAt: new Date() })
        .onConflictDoUpdate({ target: userProfileSummary.userId, set: { text, updatedAt: new Date() } });
    },
  };
}

export type Store = ReturnType<typeof createStore>;
