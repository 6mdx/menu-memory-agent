import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "../lib/db/types";
import { editFact } from "../lib/memory/edit";
import { createStore, type Store } from "../lib/memory/store";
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

const budget = (maxSar: number): NewFact => ({
  type: "budget", value: { maxSar }, strength: "soft", scope: "permanent", conversationId: null,
  sourceQuote: "around 40", confidence: 0.9, decidedBy: "jev",
});

describe("editFact", () => {
  it("supersedes the fact with decided_by = user_edit", async () => {
    const old = await store.insertFact(alice, budget(40));
    const r = await editFact(store, alice, old.id, { maxSar: 60, strength: "hard" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.fact).toMatchObject({ value: { maxSar: 60 }, strength: "hard", decidedBy: "user_edit", supersedesId: old.id });
    expect((await store.getFact(alice, old.id))?.status).toBe("superseded");
  });

  it("keeps diet hard whatever the patch says", async () => {
    const old = await store.insertFact(alice, { type: "diet", value: { diet: "vegetarian" }, strength: "hard", scope: "permanent", conversationId: null, sourceQuote: "veg", confidence: 1, decidedBy: "jev" });
    const r = await editFact(store, alice, old.id, { diet: "vegan", strength: "soft" });
    if (r.ok) expect(r.fact.strength).toBe("hard"); else throw new Error(r.error);
  });

  it("rejects invalid values with 400", async () => {
    const old = await store.insertFact(alice, budget(40));
    expect(await editFact(store, alice, old.id, { maxSar: -1 })).toMatchObject({ ok: false, status: 400 });
  });

  it("returns 404 for another user's fact", async () => {
    const old = await store.insertFact(alice, budget(40));
    expect(await editFact(store, bob, old.id, { maxSar: 1 })).toMatchObject({ ok: false, status: 404 });
    expect((await store.getFact(alice, old.id))?.status).toBe("active");
  });
  const pref = (type: "like" | "dislike", target: string, scope: "permanent" | "conversation" = "permanent", conversationId: string | null = null): NewFact => ({
    type, value: { target }, strength: "soft", scope, conversationId, sourceQuote: "q", confidence: 0.9, decidedBy: "jev",
  });

  it("rejects an edit that collides with another active fact (409)", async () => {
    const dislike = await store.insertFact(alice, pref("dislike", "olives"));
    await store.insertFact(alice, pref("like", "cilantro"));
    const r = await editFact(store, alice, dislike.id, { target: "cilantro" });
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect((await store.getFact(alice, dislike.id))?.status).toBe("active");
  });

  it("allows the same key across different scopes", async () => {
    const convId = await store.createConversation(alice);
    const dislike = await store.insertFact(alice, pref("dislike", "olives"));
    await store.insertFact(alice, pref("like", "cilantro", "conversation", convId));
    const r = await editFact(store, alice, dislike.id, { target: "cilantro" });
    expect(r.ok).toBe(true);
  });

  it("allows editing a fact to its own current value", async () => {
    const dislike = await store.insertFact(alice, pref("dislike", "olives"));
    expect((await editFact(store, alice, dislike.id, { target: "olives" })).ok).toBe(true);
  });
});
