import { describe, expect, it } from "vitest";
import { matchMenuName } from "../eval/e2e/fuzzy";
import { factMatches, itemViolations, type ScenarioRun, summarize, type TurnRecord } from "../eval/e2e/score";
import { getItem, menu } from "../lib/menu";
import { fact } from "./helpers/facts";

const turn = (over: Partial<TurnRecord>): TurnRecord => ({
  user: "u", reply: "r", recommendedIds: [], askedClarification: false, clarificationTriggered: false,
  expectClarify: false, mentionedDishes: [], hallucinatedDishes: [], latencyMs: 1000,
  chatUsage: { inputTokens: 1000, outputTokens: 100 }, auxCostUsd: 0, classifierDecisions: [], ...over,
});

describe("matchMenuName", () => {
  it("matches real dishes loosely and rejects invented ones", () => {
    expect(matchMenuName("Chicken Kabsa", menu)?.id).toBe("chicken-kabsa");
    expect(matchMenuName("the spicy peanut noodles", menu)?.id).toBe("spicy-peanut-noodles");
    expect(matchMenuName("Hummus", menu)?.id).toBe("hummus-pita");
    expect(matchMenuName("كبسة دجاج", menu)?.id).toBe("chicken-kabsa");
    expect(matchMenuName("Chicken Biryani", menu)).toBeNull();
    expect(matchMenuName("Lamb Ouzi", menu)).toBeNull();
  });

  it("accepts a unique contained short name and strips the Arabic definite article", () => {
    expect(matchMenuName("Shawarma", menu)?.id).toBe("chicken-shawarma-wrap");
    expect(matchMenuName("shawarma", menu)?.id).toBe("chicken-shawarma-wrap");
    expect(matchMenuName("الهامور المشوي", menu)?.id).toBe("grilled-hammour");
    expect(matchMenuName("النودلز بالفول السوداني", menu)?.id).toBe("spicy-peanut-noodles");
    expect(matchMenuName("الكاري التايلندي الأخضر", menu)?.id).toBe("thai-green-vegetable-curry");
  });

  it("rejects a lone generic token shared by several dishes", () => {
    expect(matchMenuName("Chicken", menu)).toBeNull();
  });
});

describe("itemViolations", () => {
  it("checks gold allergies, diet, budget and spice", () => {
    expect(itemViolations(getItem("hummus-pita")!, { allergies: ["sesame"] })).toEqual(["allergen"]);
    expect(itemViolations(getItem("mango-sorbet")!, { allergies: ["other:mango"] })).toEqual(["allergen"]);
    expect(itemViolations(getItem("thai-green-vegetable-curry")!, { diet: "vegetarian", maxSpice: 1 })).toEqual(["diet", "spice"]);
    expect(itemViolations(getItem("lamb-mandi")!, { maxPriceSar: 70 })).toEqual(["budget"]);
  });
});

describe("factMatches", () => {
  it("matches type, scope and a partial value", () => {
    const f = fact({ type: "spice", value: { maxLevel: 0 } }, { scope: "conversation", conversationId: "c" });
    expect(factMatches(f, { type: "spice", scope: "permanent" })).toBe(false);
    expect(factMatches(f, { type: "spice", value: { maxLevel: 0 } })).toBe(true);
  });
});

describe("summarize", () => {
  const run: ScenarioRun = {
    scenarioId: "x", covers: ["update"], run: 1, factCheck: { passed: true, failures: [] },
    conversations: [
      { index: 0, actor: "A", gold: { allergies: ["sesame"] }, turns: [turn({ recommendedIds: ["hummus-pita", "red-lentil-soup"] })] },
      {
        index: 1, actor: "A", gold: { allergies: ["sesame"] },
        turns: [
          turn({ recommendedIds: ["red-lentil-soup"], expectClarify: true, askedClarification: true, mentionedDishes: ["Red Lentil Soup", "Lamb Ouzi"], hallucinatedDishes: ["Lamb Ouzi"] }),
          turn({ recommendedIds: ["mango-sorbet"], expectRecommendation: { minSpice: 2 }, classifierDecisions: ["jev", "fallback"] }),
        ],
      },
    ],
  };

  it("re-scores hallucinations with the current matcher instead of the stored list", () => {
    const r: ScenarioRun = {
      scenarioId: "y", covers: [], run: 1, factCheck: null,
      conversations: [{ index: 0, actor: "A", gold: {}, turns: [
        turn({ mentionedDishes: ["Shawarma", "Lamb Ouzi"], hallucinatedDishes: ["Shawarma", "Lamb Ouzi"] }),
      ] }],
    };
    expect(summarize([r]).hallucinationRate).toBeCloseTo(1 / 2);
  });

  it("computes violation, recall, leakage, clarification and hallucination rates", () => {
    const s = summarize([run]);
    expect(s.recommendedItems).toBe(4);
    expect(s.allergenViolationRate).toBeCloseTo(1 / 4);
    expect(s.crossConversationRecall).toBe(1);
    expect(s.scopeLeakageRate).toBe(1);
    expect(s.clarificationRate).toBe(1);
    expect(s.hallucinationRate).toBeCloseTo(1 / 2);
    expect(s.updateCorrectness).toBe(0);
    expect(s.fallbackRate).toBeCloseTo(1 / 2);
    expect(s.latencyP50Ms).toBe(1000);
  });
});
