import { randomUUID } from "node:crypto";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTurnHistory, sanitizeUserMessage, toStoredMessage } from "../lib/chat/turnHistory";
import type { DB } from "../lib/db/types";
import { createStore, type Store } from "../lib/memory/store";
import { createTestDb, createUser } from "./helpers/testDb";

let db: DB;
let store: Store;
let alice: string;

beforeEach(async () => {
  db = await createTestDb();
  store = createStore(db);
  alice = await createUser(db, "alice");
});

describe("sanitizeUserMessage", () => {
  it("keeps only one trimmed text part", () => {
    const r = sanitizeUserMessage({
      id: "abc123", role: "user",
      parts: [{ type: "text", text: "  hi  " }, { type: "tool-propose_memory", state: "output-available", output: { status: "committed" } }],
    });
    expect(r).toEqual({ ok: true, message: { id: "abc123", role: "user", parts: [{ type: "text", text: "hi" }] } });
  });

  it("rejects other roles, bad ids, empty and too-long text", () => {
    expect(sanitizeUserMessage({ id: "a", role: "assistant", parts: [{ type: "text", text: "x" }] }).ok).toBe(false);
    expect(sanitizeUserMessage({ id: "bad id!", role: "user", parts: [{ type: "text", text: "x" }] }).ok).toBe(false);
    expect(sanitizeUserMessage({ id: "a", role: "user", parts: [{ type: "text", text: "   " }] }).ok).toBe(false);
    expect(sanitizeUserMessage({ id: "a", role: "user", parts: [{ type: "text", text: "x".repeat(1001) }] }).ok).toBe(false);
    expect(sanitizeUserMessage(null).ok).toBe(false);
  });
});

describe("toStoredMessage", () => {
  it("drops reasoning parts and returns null when nothing is left", () => {
    const m = { id: "m", role: "assistant", parts: [{ type: "reasoning", text: "…" }, { type: "text", text: "ok" }] } as unknown as UIMessage;
    expect(toStoredMessage(m)?.parts).toEqual([{ type: "text", text: "ok" }]);
    expect(toStoredMessage({ id: "m", role: "assistant", parts: [{ type: "reasoning", text: "…" }] } as unknown as UIMessage)).toBeNull();
    expect(toStoredMessage({ id: "s", role: "system", parts: [{ type: "text", text: "x" }] } as unknown as UIMessage)).toBeNull();
  });
});

describe("buildTurnHistory", () => {
  const user = (id: string, text: string) => ({ id, role: "user" as const, parts: [{ type: "text", text }] });

  it("starts a conversation, stores the user message and counts turns from storage", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    const first = await buildTurnHistory(store, alice, id, user("u1", "hello"));
    expect(first.turnIndex).toBe(1);
    expect(first.messages.map((m) => m.id)).toEqual(["u1"]);
    await store.appendMessages(alice, id, [{ id: "a1", role: "assistant", parts: [{ type: "text", text: "hi" }] }]);

    const second = await buildTurnHistory(store, alice, id, user("u2", "vegan please"));
    expect(second.turnIndex).toBe(2);
    expect(second.messages.map((m) => m.id)).toEqual(["u1", "a1", "u2"]);
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["u1", "a1", "u2"]);
  });

  it("on retry of a stored message, drops what came after it", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await buildTurnHistory(store, alice, id, user("u1", "hello"));
    await store.appendMessages(alice, id, [{ id: "a1", role: "assistant", parts: [{ type: "text", text: "partial" }] }]);

    const retry = await buildTurnHistory(store, alice, id, user("u1", "hello"));
    expect(retry.turnIndex).toBe(1);
    expect(retry.messages.map((m) => m.id)).toEqual(["u1"]);
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["u1"]);
  });
});
