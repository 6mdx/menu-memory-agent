import { beforeEach, describe, expect, it } from "vitest";
import { forgetMemory, recommendItems, searchMenu, type ToolDeps } from "../lib/agent/tools";
import type { DB } from "../lib/db/types";
import { proposeMemory } from "../lib/memory/propose";
import { createStore, type Store } from "../lib/memory/store";
import { fakeClassifier } from "./helpers/fakeClassifier";
import { createTestDb, createUser } from "./helpers/testDb";

let db: DB;
let store: Store;
let alice: string;
let bob: string;
let aliceConv: string;
let bobConv: string;

beforeEach(async () => {
  db = await createTestDb();
  store = createStore(db);
  alice = await createUser(db, "alice");
  bob = await createUser(db, "bob");
  aliceConv = await store.createConversation(alice);
  bobConv = await store.createConversation(bob);
});

const deps = (over: Partial<ToolDeps> = {}): ToolDeps => ({
  store, classifier: fakeClassifier(), userId: alice, conversationId: aliceConv, turnIndex: 1,
  variant: "structured-claude", turnState: { clarified: false }, ...over,
});

describe("search_menu", () => {
  it("enforces an allergy committed earlier in the same turn", async () => {
    const d = deps();
    await proposeMemory(d, { type: "allergy", action: "add", allergen: "sesame", source_quote: "sesame allergy" });
    const r = await searchMenu(d, { category: "starter" });
    expect(r.items.map((i) => i.id)).not.toContain("hummus-pita");
  });

  it("naive variant applies only explicit filters", async () => {
    const d = deps();
    await proposeMemory(d, { type: "allergy", action: "add", allergen: "sesame", source_quote: "sesame allergy" });
    const r = await searchMenu(deps({ variant: "naive", classifier: null }), { category: "starter" });
    expect(r.items.map((i) => i.id)).toContain("hummus-pita");
  });
});

describe("recommend_items", () => {
  it("resolves ids against the menu and rejects unknown ones", async () => {
    const r = await recommendItems(deps(), { items: [{ id: "mango-sorbet", reason: "light" }, { id: "pizza", reason: "x" }] });
    expect(r.recommended).toEqual([expect.objectContaining({ id: "mango-sorbet", name: "Mango Sorbet", priceSar: 18 })]);
    expect(r.rejected).toEqual([{ id: "pizza", why: "not on the menu" }]);
  });

  it("rejects items that break a hard constraint in structured variants", async () => {
    const d = deps();
    await proposeMemory(d, { type: "allergy", action: "add", allergen: "peanut", source_quote: "peanut allergy" });
    const r = await recommendItems(d, { items: [{ id: "spicy-peanut-noodles", reason: "spicy" }] });
    expect(r.recommended).toEqual([]);
    expect(r.rejected[0].why).toMatch(/hard constraints/);
  });

  it("adds category, image and fit checks to each card", async () => {
    await proposeMemory(deps(), { type: "allergy", action: "add", allergen: "peanut", source_quote: "I'm allergic to peanuts" });
    const out = await recommendItems(deps(), { items: [{ id: "falafel-plate", reason: "crispy" }] });
    expect(out.recommended[0]).toMatchObject({ id: "falafel-plate", category: "starter", fits: [{ ok: true, label: "No peanut" }] });
    expect(out.recommended[0].image).toBeUndefined();
  });

  it("gives no fit checks in the naive variant", async () => {
    const out = await recommendItems(deps({ variant: "naive" }), { items: [{ id: "falafel-plate", reason: "crispy" }] });
    expect(out.recommended[0].fits).toEqual([]);
  });
});

describe("forget_memory isolation", () => {
  it("cannot forget another user's fact", async () => {
    const r = await proposeMemory(deps(), { type: "dislike", action: "add", target: "olives", source_quote: "no olives" });
    const bobDeps = deps({ userId: bob, conversationId: bobConv });
    expect((await forgetMemory(bobDeps, r.factId!)).status).toBe("not_found");
    expect(await store.activeFacts(alice, aliceConv)).toHaveLength(1);
  });

  it("routes allergy forgets through the confirmation rule", async () => {
    const r = await proposeMemory(deps(), { type: "allergy", action: "add", allergen: "egg", source_quote: "egg allergy" });
    expect((await forgetMemory(deps({ turnIndex: 2 }), r.factId!)).status).toBe("needs_confirmation");
  });
});
