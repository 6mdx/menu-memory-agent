import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { stripReasoning } from "../eval/e2e/history";

describe("stripReasoning", () => {
  it("drops reasoning parts from assistant messages and keeps the rest", () => {
    const msgs: ModelMessage[] = [
      { role: "user", content: "hi" },
      {
        role: "assistant",
        content: [
          { type: "reasoning", text: "thinking", providerOptions: { anthropic: { signature: "sig" } } },
          { type: "text", text: "hello" },
          { type: "tool-call", toolCallId: "1", toolName: "x", input: {} },
        ],
      },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "1", toolName: "x", output: { type: "text", value: "ok" } }] },
    ];
    const out = stripReasoning(msgs);
    expect(out[0]).toEqual(msgs[0]);
    expect(out[1]).toEqual({
      role: "assistant",
      content: [msgs[1].content[1], msgs[1].content[2]],
    });
    expect(out[2]).toEqual(msgs[2]);
  });

  it("leaves string-content assistant messages alone", () => {
    const m: ModelMessage = { role: "assistant", content: "plain" };
    expect(stripReasoning([m])).toEqual([m]);
  });

  it("drops assistant messages left empty after stripping reasoning", () => {
    const msgs: ModelMessage[] = [
      { role: "user", content: "hi" },
      { role: "assistant", content: [{ type: "reasoning", text: "only thinking" }] },
      { role: "user", content: "again" },
    ];
    expect(stripReasoning(msgs)).toEqual([msgs[0], msgs[2]]);
  });
});
