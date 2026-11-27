import { afterEach, describe, expect, it, vi } from "vitest";
import { type Classifier, createJevClassifier, fromJevAnswers, withFallback } from "../lib/memory/classify";
import { fakeClassifier } from "./helpers/fakeClassifier";

const candidate = { fact: { type: "dislike" as const, value: { target: "olives" } }, sourceQuote: "no olives" };

describe("fromJevAnswers", () => {
  it("uses the chosen option's probability, not the confidence field", () => {
    const c = fromJevAnswers(
      {
        is_preference: { noul: 0.92 },
        scope: { choice: "conversation", probabilities: { permanent: 0.3, conversation: 0.7 } },
        strength: { choice: "hard", probabilities: { hard: 0.85, soft: 0.15 } },
      },
      90, 210,
    );
    expect(c).toEqual({
      isPreference: 0.92, scope: { choice: "conversation", p: 0.7 }, strength: { choice: "hard", p: 0.85 },
      decidedBy: "jev", model: "jev-latest", latencyMs: 90, usage: { inputTokens: 210, outputTokens: 0 },
    });
  });

  it("returns null strength when it wasn't asked", () => {
    const c = fromJevAnswers({ is_preference: { noul: 0.9 }, scope: { choice: "permanent", probabilities: { permanent: 0.9, conversation: 0.1 } } }, 80, null);
    expect(c.strength).toBeNull();
    expect(c.usage).toBeUndefined();
  });
});

describe("withFallback", () => {
  it("uses the primary result when it succeeds", async () => {
    const r = await withFallback(fakeClassifier({ decidedBy: "jev" }), fakeClassifier(), 500).classify(candidate);
    expect(r.decidedBy).toBe("jev");
  });

  it("falls back when the primary throws", async () => {
    const failing: Classifier = { name: "jev", classify: async () => { throw new Error("529 overloaded"); } };
    const r = await withFallback(failing, fakeClassifier(), 500).classify(candidate);
    expect(r.decidedBy).toBe("fallback");
  });

  it("falls back when the primary times out, and aborts it", async () => {
    let aborted = false;
    const hanging: Classifier = {
      name: "jev",
      classify: (_c, opts) => new Promise((_, reject) => {
        opts?.signal?.addEventListener("abort", () => { aborted = true; reject(new Error("aborted")); });
      }),
    };
    const t0 = Date.now();
    const r = await withFallback(hanging, fakeClassifier(), 50).classify(candidate);
    expect(r.decidedBy).toBe("fallback");
    expect(aborted).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe("createJevClassifier without an API key", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("does not throw at creation and falls back to the Claude classifier", async () => {
    vi.stubEnv("TYPESAFE_API_KEY", "");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let jev: Classifier | undefined;
    expect(() => { jev = createJevClassifier(); }).not.toThrow();
    const r = await withFallback(jev!, fakeClassifier(), 500).classify(candidate);
    expect(r.decidedBy).toBe("fallback");
    vi.restoreAllMocks();
  });
});
