import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "../lib/db/types";
import { type ProposeContext, proposeMemory } from "../lib/memory/propose";
import { createStore, type Store } from "../lib/memory/store";
import type { ProposeInput } from "../lib/memory/types";
import { fakeClassifier, throwingClassifier } from "./helpers/fakeClassifier";
import { createTestDb, createUser } from "./helpers/testDb";

let db: DB;
let store: Store;
let userId: string;
let conversationId: string;

beforeEach(async () => {
  db = await createTestDb();
  store = createStore(db);
  userId = await createUser(db);
  conversationId = await store.createConversation(userId);
});

const ctx = (over: Partial<ProposeContext> = {}): ProposeContext => ({
  store, classifier: fakeClassifier(), userId, conversationId, turnIndex: 1, turnState: { clarified: false }, ...over,
});
const p = (over: Partial<ProposeInput>): ProposeInput => ({ type: "dislike", action: "add", source_quote: "quote", ...over } as ProposeInput);

describe("allergies", () => {
  it("commits an allergy immediately without the classifier", async () => {
    const r = await proposeMemory(ctx({ classifier: throwingClassifier }), p({ type: "allergy", allergen: "sesame" }));
    expect(r.status).toBe("committed");
    const [f] = await store.activeFacts(userId, conversationId);
    expect(f).toMatchObject({ type: "allergy", value: { allergen: "sesame" }, strength: "hard", scope: "permanent", decidedBy: "rule" });
  });

  it("does not duplicate an allergy", async () => {
    await proposeMemory(ctx(), p({ type: "allergy", allergen: "sesame" }));
    const r = await proposeMemory(ctx(), p({ type: "allergy", allergen: "Sesame" }));
    expect(r.status).toBe("duplicate");
  });

  it("requires confirmation in a later turn before removing an allergy", async () => {
    await proposeMemory(ctx(), p({ type: "allergy", allergen: "peanut" }));
    const first = await proposeMemory(ctx({ turnIndex: 2 }), p({ type: "allergy", action: "remove", allergen: "peanut" }));
    expect(first.status).toBe("needs_confirmation");
    expect(first.question).toMatch(/no longer allergic to peanut/);
    const sameTurn = await proposeMemory(ctx({ turnIndex: 2 }), p({ type: "allergy", action: "remove", allergen: "peanut" }));
    expect(sameTurn.status).toBe("needs_confirmation");
    expect(await store.activeFacts(userId, conversationId)).toHaveLength(1);
    const confirmed = await proposeMemory(ctx({ turnIndex: 3 }), p({ type: "allergy", action: "remove", allergen: "peanut" }));
    expect(confirmed.status).toBe("removed");
    expect(await store.activeFacts(userId, conversationId)).toHaveLength(0);
  });

  it("treats a stale removal request as new: asks again, keeps the allergy, then confirms the turn after", async () => {
    const remove = p({ type: "allergy", action: "remove", allergen: "peanut" });
    await proposeMemory(ctx(), p({ type: "allergy", allergen: "peanut" }));
    await proposeMemory(ctx({ turnIndex: 2 }), remove);
    const stale = await proposeMemory(ctx({ turnIndex: 10 }), remove);
    expect(stale.status).toBe("needs_confirmation");
    expect(await store.activeFacts(userId, conversationId)).toHaveLength(1);
    const confirmed = await proposeMemory(ctx({ turnIndex: 11 }), remove);
    expect(confirmed.status).toBe("removed");
    expect(await store.activeFacts(userId, conversationId)).toHaveLength(0);
  });

  it("reports not_found when removing an allergy that isn't stored", async () => {
    const r = await proposeMemory(ctx(), p({ type: "allergy", action: "remove", allergen: "egg" }));
    expect(r.status).toBe("not_found");
  });
});

describe("classified facts", () => {
  it("commits a confident preference", async () => {
    const r = await proposeMemory(ctx(), p({ type: "dislike", target: "cilantro" }));
    expect(r.status).toBe("committed");
    expect(r.decidedBy).toBe("claude");
  });

  it("supersedes a changed diet", async () => {
    await proposeMemory(ctx(), p({ type: "diet", diet: "vegetarian" }));
    const r = await proposeMemory(ctx(), p({ type: "diet", diet: "none" }));
    expect(r.status).toBe("superseded");
    const facts = await store.activeFacts(userId, conversationId);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({ value: { diet: "none" } });
  });

  it("asks once, then commits conversation-scoped in the same turn", async () => {
    const turnState = { clarified: false };
    const unsure = fakeClassifier({ scope: { choice: "permanent", p: 0.55 } });
    const first = await proposeMemory(ctx({ classifier: unsure, turnState }), p({ type: "spice", maxLevel: 1 }));
    expect(first.status).toBe("needs_clarification");
    expect(await store.activeFacts(userId, conversationId)).toHaveLength(0);
    const second = await proposeMemory(ctx({ classifier: unsure, turnState }), p({ type: "dislike", target: "olives" }));
    expect(second.status).toBe("committed");
    const [f] = await store.activeFacts(userId, conversationId);
    expect(f).toMatchObject({ scope: "conversation", conversationId });
  });

  it("drops non-preferences", async () => {
    const r = await proposeMemory(ctx({ classifier: fakeClassifier({ isPreference: 0.1 }) }), p({ type: "like", target: "lamb" }));
    expect(r.status).toBe("dropped");
  });

  it("rejects invalid input and non-allergy removals", async () => {
    expect((await proposeMemory(ctx(), p({ type: "diet" }))).status).toBe("invalid");
    expect((await proposeMemory(ctx(), p({ type: "dislike", action: "remove", target: "olives" }))).status).toBe("invalid");
  });
});
