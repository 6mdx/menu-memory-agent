import { describe, expect, it } from "vitest";
import { effectiveFacts, fixedStrength, planWrite } from "../lib/memory/rules";
import type { NewFact } from "../lib/memory/types";
import { fact } from "./helpers/facts";

const candidate = (input: Omit<NewFact, "sourceQuote" | "confidence" | "decidedBy" | "conversationId" | "scope" | "strength"> & Partial<NewFact>): NewFact => ({
  strength: "hard", scope: "permanent", conversationId: null, sourceQuote: "q", confidence: 0.9, decidedBy: "claude", ...input,
} as NewFact);

describe("fixedStrength", () => {
  it("fixes allergy/diet as hard and like as soft", () => {
    expect(fixedStrength("allergy")).toBe("hard");
    expect(fixedStrength("diet")).toBe("hard");
    expect(fixedStrength("like")).toBe("soft");
    expect(fixedStrength("budget")).toBeNull();
    expect(fixedStrength("dislike")).toBeNull();
    expect(fixedStrength("spice")).toBeNull();
  });
});

describe("planWrite", () => {
  it("supersedes a single-valued fact of the same type and scope", () => {
    const old = fact({ type: "diet", value: { diet: "vegetarian" } });
    expect(planWrite(candidate({ type: "diet", value: { diet: "none" } }), [old])).toEqual({ kind: "supersede", oldId: old.id });
  });

  it("does not rewrite an identical fact", () => {
    const old = fact({ type: "budget", value: { maxSar: 40 } });
    expect(planWrite(candidate({ type: "budget", value: { maxSar: 40 } }), [old])).toEqual({ kind: "noop", existingId: old.id });
  });

  it("supersedes when only the strength changes", () => {
    const old = fact({ type: "budget", value: { maxSar: 40 } }, { strength: "soft" });
    expect(planWrite(candidate({ type: "budget", value: { maxSar: 40 } }), [old]).kind).toBe("supersede");
  });

  it("treats like X and dislike X as opposites", () => {
    const old = fact({ type: "like", value: { target: "cilantro" } }, { strength: "soft" });
    expect(planWrite(candidate({ type: "dislike", value: { target: "cilantro" }, strength: "soft" }), [old])).toEqual({ kind: "supersede", oldId: old.id });
  });

  it("keeps likes for different targets side by side", () => {
    const old = fact({ type: "like", value: { target: "lamb" } }, { strength: "soft" });
    expect(planWrite(candidate({ type: "like", value: { target: "garlic" }, strength: "soft" }), [old])).toEqual({ kind: "insert" });
  });

  it("keeps different allergies side by side", () => {
    const old = fact({ type: "allergy", value: { allergen: "sesame" } });
    expect(planWrite(candidate({ type: "allergy", value: { allergen: "peanut" } }), [old])).toEqual({ kind: "insert" });
  });

  it("does not let a conversation fact supersede a permanent one", () => {
    const old = fact({ type: "spice", value: { maxLevel: 3 } });
    expect(planWrite(candidate({ type: "spice", value: { maxLevel: 0 }, scope: "conversation", conversationId: "c1" }), [old])).toEqual({ kind: "insert" });
  });
});

describe("effectiveFacts", () => {
  it("lets a conversation fact win over a permanent fact of the same type", () => {
    const perm = fact({ type: "spice", value: { maxLevel: 3 } });
    const conv = fact({ type: "spice", value: { maxLevel: 0 } }, { scope: "conversation", conversationId: "c1" });
    expect(effectiveFacts([perm, conv]).map((f) => f.id)).toEqual([conv.id]);
  });

  it("lets a conversation dislike hide a permanent like of the same target", () => {
    const like = fact({ type: "like", value: { target: "cilantro" } }, { strength: "soft" });
    const dislike = fact({ type: "dislike", value: { target: "cilantro" } }, { scope: "conversation", conversationId: "c1", strength: "soft" });
    const other = fact({ type: "allergy", value: { allergen: "sesame" } });
    expect(effectiveFacts([like, dislike, other]).map((f) => f.id)).toEqual([dislike.id, other.id]);
  });
});
