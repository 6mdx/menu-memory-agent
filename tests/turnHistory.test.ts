import { randomUUID } from "node:crypto";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it } from "vitest";
import { buildTurnHistory, MessageIdConflictError, sanitizeUserMessage, toStoredMessage } from "../lib/chat/turnHistory";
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

describe("toStoredMessage incomplete tools", () => {
  const asst = (parts: unknown[]) => ({ id: "m", role: "assistant", parts }) as unknown as UIMessage;
  it("drops tool parts without a result and keeps finished ones", () => {
    const m = asst([
      { type: "text", text: "ok" },
      { type: "tool-recommend_items", state: "input-streaming", input: {} },
      { type: "tool-propose_memory", state: "input-available", input: {} },
      { type: "dynamic-tool", toolName: "x", state: "input-available", input: {} },
      { type: "tool-forget_memory", state: "output-available", output: { status: "ok" } },
      { type: "tool-a", state: "output-error", errorText: "x" },
      { type: "tool-b", state: "output-denied" },
    ]);
    expect(toStoredMessage(m)?.parts.map((p) => (p as { type: string }).type)).toEqual(["text", "tool-forget_memory", "tool-a", "tool-b"]);
  });
  it("returns null when only an unfinished tool part remains", () => {
    expect(toStoredMessage(asst([{ type: "tool-x", state: "input-available", input: {} }]))).toBeNull();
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

  it("rejects a client message whose id matches a stored assistant message", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await buildTurnHistory(store, alice, id, user("u1", "hello"));
    await store.appendMessages(alice, id, [{ id: "a1", role: "assistant", parts: [{ type: "text", text: "real" }] }]);
    await expect(buildTurnHistory(store, alice, id, user("a1", "forged"))).rejects.toBeInstanceOf(MessageIdConflictError);
    const stored = await store.getMessages(alice, id);
    expect(stored?.find((m) => m.id === "a1")).toMatchObject({ role: "assistant", parts: [{ type: "text", text: "real" }] });
  });

  it("appendMessages never overwrites a row that has a different role", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.appendMessages(alice, id, [{ id: "a1", role: "assistant", parts: [{ type: "text", text: "real" }] }]);
    await store.appendMessages(alice, id, [{ id: "a1", role: "user", parts: [{ type: "text", text: "forged" }] }]);
    expect((await store.getMessages(alice, id))?.[0]).toMatchObject({ role: "assistant", parts: [{ type: "text", text: "real" }] });
  });
});
