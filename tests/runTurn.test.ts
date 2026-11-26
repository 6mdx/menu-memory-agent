import { MockLanguageModelV4, convertArrayToReadableStream } from "ai/test";
import { describe, expect, it } from "vitest";
import { runTurn } from "../lib/agent/runTurn";
import { createStore } from "../lib/memory/store";
import { fakeClassifier } from "./helpers/fakeClassifier";
import { createTestDb, createUser } from "./helpers/testDb";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

describe("runTurn", () => {
  it("sends the system prompt as instructions (cached part first) and streams a reply", async () => {
    const db = await createTestDb();
    const store = createStore(db);
    const userId = await createUser(db, "alice");
    const conversationId = await store.createConversation(userId);
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: "Hello" },
          { type: "text-end", id: "t" },
          { type: "finish", finishReason: { unified: "stop", raw: "end_turn" }, usage },
        ]),
      }),
    });

    const result = await runTurn({
      userId, conversationId, turnIndex: 1, variant: "structured-claude",
      messages: [{ role: "user", content: "hi" }],
      deps: { store, classifier: fakeClassifier(), model },
    });

    expect(await result.text).toBe("Hello");
    const prompt = model.doStreamCalls[0].prompt;
    expect(prompt.slice(0, 2).map((m) => m.role)).toEqual(["system", "system"]);
    expect(prompt[0].providerOptions?.anthropic?.cacheControl).toEqual({ type: "ephemeral" });
    expect(prompt.at(-1)?.role).toBe("user");
  });
});
