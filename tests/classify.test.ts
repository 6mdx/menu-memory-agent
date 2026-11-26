import { describe, expect, it } from "vitest";
import { fromClaudeOutput } from "../lib/memory/classify";

describe("fromClaudeOutput", () => {
  it("maps and clamps Claude's self-reported probabilities", () => {
    const c = fromClaudeOutput(
      { is_preference: 1.2, scope: { choice: "conversation", probability: 0.7 }, strength: { choice: "hard", probability: -0.1 } },
      true, 120, { inputTokens: 300, outputTokens: 40 },
    );
    expect(c).toEqual({
      isPreference: 1, scope: { choice: "conversation", p: 0.7 }, strength: { choice: "hard", p: 0 },
      decidedBy: "claude", model: "claude-haiku-5-5", latencyMs: 120, usage: { inputTokens: 300, outputTokens: 40 },
    });
  });

  it("drops strength when the fact type has a fixed strength", () => {
    const c = fromClaudeOutput(
      { is_preference: 0.9, scope: { choice: "permanent", probability: 0.95 }, strength: { choice: "soft", probability: 0.8 } },
      false, 50,
    );
    expect(c.strength).toBeNull();
  });
});
