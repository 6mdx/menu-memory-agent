import { beforeAll, describe, expect, it } from "vitest";
import { ConversationAccessError, createStore, FactNotFoundError, type Store } from "../lib/memory/store";
import type { DB } from "../lib/db/types";
import type { NewFact } from "../lib/memory/types";
import { createTestDb, createUser } from "./helpers/testDb";

const newFact = (over: Partial<NewFact> = {}): NewFact => ({
  type: "allergy", value: { allergen: "sesame" }, strength: "hard", scope: "permanent",
  conversationId: null, sourceQuote: "I'm allergic to sesame", confidence: 1, decidedBy: "rule", ...over,
} as NewFact);

let db: DB;
let store: Store;
let alice: string;
let bob: string;
let aliceConv: string;
let bobConv: string;

beforeAll(async () => {
  db = await createTestDb();
  store = createStore(db);
  alice = await createUser(db, "alice");
  bob = await createUser(db, "bob");
  aliceConv = await store.createConversation(alice);
  bobConv = await store.createConversation(bob);
});

describe("store basics", () => {
  it("returns permanent facts plus this conversation's facts only", async () => {
    const otherConv = await store.createConversation(alice);
    const perm = await store.insertFact(alice, newFact());
    const here = await store.insertFact(alice, newFact({ type: "spice", value: { maxLevel: 0 }, scope: "conversation", conversationId: aliceConv }));
    const there = await store.insertFact(alice, newFact({ type: "spice", value: { maxLevel: 1 }, scope: "conversation", conversationId: otherConv }));
    const ids = (await store.activeFacts(alice, aliceConv)).map((f) => f.id);
    expect(ids).toContain(perm.id);
    expect(ids).toContain(here.id);
    expect(ids).not.toContain(there.id);
  });

  it("supersedes atomically and links the new fact to the old one", async () => {
    const old = await store.insertFact(alice, newFact({ type: "diet", value: { diet: "vegetarian" } }));
    const next = await store.supersedeFact(alice, old.id, newFact({ type: "diet", value: { diet: "none" } }));
    expect(next.supersedesId).toBe(old.id);
    expect((await store.getFact(alice, old.id))?.status).toBe("superseded");
    expect((await store.activeFacts(alice, aliceConv)).map((x) => x.id)).not.toContain(old.id);
    expect((await store.listAllActive(alice)).map((x) => x.id)).not.toContain(old.id);
  });

  it("forgets a fact", async () => {
    const f = await store.insertFact(alice, newFact({ type: "like", value: { target: "lamb" }, strength: "soft" }));
    expect(await store.forgetFact(alice, f.id)).toBe(true);
    expect((await store.getFact(alice, f.id))?.status).toBe("forgotten");
    expect((await store.activeFacts(alice, aliceConv)).map((x) => x.id)).not.toContain(f.id);
    expect((await store.listAllActive(alice)).map((x) => x.id)).not.toContain(f.id);
  });

  it("stores and reads the naive profile", async () => {
    expect(await store.getProfile(alice)).toBe("");
    await store.setProfile(alice, "likes lamb");
    await store.setProfile(alice, "likes lamb, vegetarian");
    expect(await store.getProfile(alice)).toBe("likes lamb, vegetarian");
  });
});

describe("isolation: user B cannot touch user A's memory", () => {
  it("cannot read A's facts, even with A's conversation id", async () => {
    const a = await store.insertFact(alice, newFact({ type: "allergy", value: { allergen: "peanut" } }));
    expect(await store.activeFacts(bob, aliceConv)).toEqual([]);
    expect(await store.listAllActive(bob)).toEqual([]);
    expect(await store.getFact(bob, a.id)).toBeNull();
  });

  it("cannot forget A's facts", async () => {
    const a = await store.insertFact(alice, newFact({ type: "allergy", value: { allergen: "egg" } }));
    expect(await store.forgetFact(bob, a.id)).toBe(false);
    expect((await store.getFact(alice, a.id))?.status).toBe("active");
  });

  it("cannot supersede A's facts", async () => {
    const a = await store.insertFact(alice, newFact({ type: "budget", value: { maxSar: 50 }, strength: "hard" }));
    await expect(store.supersedeFact(bob, a.id, newFact({ type: "budget", value: { maxSar: 999 } }))).rejects.toBeInstanceOf(FactNotFoundError);
    expect((await store.getFact(alice, a.id))?.status).toBe("active");
  });

  it("cannot write into A's conversation", async () => {
    await expect(
      store.insertFact(bob, newFact({ type: "spice", value: { maxLevel: 0 }, scope: "conversation", conversationId: aliceConv })),
    ).rejects.toBeInstanceOf(ConversationAccessError);
    expect(await store.ownsConversation(bob, aliceConv)).toBe(false);
    expect(await store.ownsConversation(bob, bobConv)).toBe(true);
  });

  it("cannot see A's profile or removal requests", async () => {
    await store.setProfile(alice, "secret");
    expect(await store.getProfile(bob)).toBe("");
    const a = await store.insertFact(alice, newFact({ type: "allergy", value: { allergen: "soy" } }));
    await store.createRemovalRequest(alice, aliceConv, a.id, 1);
    expect(await store.findRemovalRequest(bob, aliceConv, a.id)).toBeNull();
  });

  it("cannot refresh A's removal request", async () => {
    const a = await store.insertFact(alice, newFact({ type: "allergy", value: { allergen: "oat" } }));
    await store.createRemovalRequest(alice, aliceConv, a.id, 1);
    await store.refreshRemovalRequest(bob, aliceConv, a.id, 9);
    await store.refreshRemovalRequest(bob, bobConv, a.id, 9);
    expect(await store.findRemovalRequest(alice, aliceConv, a.id)).toEqual({ requestedAtTurn: 1 });
    await store.refreshRemovalRequest(alice, aliceConv, a.id, 5);
    expect(await store.findRemovalRequest(alice, aliceConv, a.id)).toEqual({ requestedAtTurn: 5 });
  });

  it("cannot file a removal request in A's conversation", async () => {
    const a = await store.insertFact(alice, newFact({ type: "allergy", value: { allergen: "fish" } }));
    await expect(store.createRemovalRequest(bob, aliceConv, a.id, 1)).rejects.toBeInstanceOf(ConversationAccessError);
  });

  it("cannot file a removal request against A's fact", async () => {
    const a = await store.insertFact(alice, newFact({ type: "allergy", value: { allergen: "mustard" } }));
    await expect(store.createRemovalRequest(bob, bobConv, a.id, 1)).rejects.toBeInstanceOf(FactNotFoundError);
    expect(await store.findRemovalRequest(bob, bobConv, a.id)).toBeNull();
  });
});
