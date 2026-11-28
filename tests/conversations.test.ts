import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { chatEvents } from "../lib/db/schema";
import type { DB } from "../lib/db/types";
import { ConversationAccessError, createStore, type StoredMessage, type Store } from "../lib/memory/store";
import type { NewFact } from "../lib/memory/types";
import { createTestDb, createUser } from "./helpers/testDb";

let db: DB;
let store: Store;
let alice: string;
let bob: string;

beforeEach(async () => {
  db = await createTestDb();
  store = createStore(db);
  alice = await createUser(db, "alice");
  bob = await createUser(db, "bob");
});

const userMsg = (id: string, text: string): StoredMessage => ({ id, role: "user", parts: [{ type: "text", text }] });
const botMsg = (id: string, text: string): StoredMessage => ({ id, role: "assistant", parts: [{ type: "text", text }] });
const newFact = (over: Partial<NewFact> = {}): NewFact => ({
  type: "allergy", value: { allergen: "sesame" }, strength: "hard", scope: "permanent",
  conversationId: null, sourceQuote: "I'm allergic to sesame", confidence: 1, decidedBy: "rule", ...over,
} as NewFact);

describe("conversationAccess and ensureConversation", () => {
  it("reports missing, owner and other", async () => {
    const id = randomUUID();
    expect(await store.conversationAccess(alice, id)).toBe("missing");
    await store.ensureConversation(alice, id);
    expect(await store.conversationAccess(alice, id)).toBe("owner");
    expect(await store.conversationAccess(bob, id)).toBe("other");
  });

  it("is idempotent for the owner and rejects another user", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.ensureConversation(alice, id);
    await expect(store.ensureConversation(bob, id)).rejects.toBeInstanceOf(ConversationAccessError);
  });
});

describe("messages", () => {
  it("returns [] for an unused id and null for another user's conversation", async () => {
    const id = randomUUID();
    expect(await store.getMessages(alice, id)).toEqual([]);
    await store.ensureConversation(alice, id);
    expect(await store.getMessages(bob, id)).toBeNull();
  });

  it("appends in order, upserts by id and sets the title once", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.appendMessages(alice, id, [userMsg("m1", "Something vegan under 40 SAR please, thank you so much")]);
    await store.appendMessages(alice, id, [botMsg("m2", "Here you go")]);
    await store.appendMessages(alice, id, [userMsg("m1", "Something vegan under 40 SAR please, thank you so much")]);
    await store.appendMessages(alice, id, [userMsg("m3", "A different first line")]);
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    const [conv] = await store.listConversations(alice);
    expect(conv.title).toBe("Something vegan under 40 SAR please,…");
  });

  it("rejects appending to another user's conversation", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await expect(store.appendMessages(bob, id, [userMsg("x", "hi")])).rejects.toBeInstanceOf(ConversationAccessError);
  });

  it("deleteMessagesAfter removes only later messages", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.appendMessages(alice, id, [userMsg("m1", "one")]);
    await store.appendMessages(alice, id, [botMsg("m2", "two")]);
    await store.appendMessages(alice, id, [userMsg("m3", "three")]);
    await store.appendMessages(alice, id, [botMsg("m4", "four")]);
    await store.deleteMessagesAfter(alice, id, "m3");
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    await store.deleteMessagesAfter(bob, id, "m1");
    expect((await store.getMessages(alice, id))?.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
  });
});

describe("listConversations", () => {
  it("hides empty conversations, orders by updatedAt and isolates users", async () => {
    const empty = randomUUID();
    const older = randomUUID();
    const newer = randomUUID();
    for (const id of [empty, older, newer]) await store.ensureConversation(alice, id);
    await store.appendMessages(alice, older, [userMsg("a", "older chat")]);
    await store.appendMessages(alice, newer, [userMsg("b", "newer chat")]);
    expect((await store.listConversations(alice)).map((c) => c.id)).toEqual([newer, older]);
    await store.appendMessages(alice, older, [botMsg("c", "reply")]);
    expect((await store.listConversations(alice)).map((c) => c.id)).toEqual([older, newer]);
    expect(await store.listConversations(bob)).toEqual([]);
  });
});

describe("deleteConversation", () => {
  it("removes the chat and its conversation facts, keeps permanent facts and rate-limit events", async () => {
    const id = randomUUID();
    await store.ensureConversation(alice, id);
    await store.appendMessages(alice, id, [userMsg("m1", "hello")]);
    const perm = await store.insertFact(alice, newFact());
    const scoped = await store.insertFact(alice, newFact({ type: "spice", value: { maxLevel: 0 }, scope: "conversation", conversationId: id }));
    await store.supersedeFact(alice, scoped.id, newFact({ type: "spice", value: { maxLevel: 1 } }));
    await db.insert(chatEvents).values({ userId: alice, conversationId: id });

    expect(await store.deleteConversation(bob, id)).toBe(false);
    expect(await store.deleteConversation(alice, id)).toBe(true);

    expect(await store.conversationAccess(alice, id)).toBe("missing");
    expect(await store.getFact(alice, perm.id)).not.toBeNull();
    expect(await store.getFact(alice, scoped.id)).toBeNull();
    const events = await db.select().from(chatEvents).where(eq(chatEvents.userId, alice));
    expect(events).toHaveLength(1);
    expect(events[0].conversationId).toBeNull();
  });
});
