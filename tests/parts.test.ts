import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { errorText, memoryNoteOf, quickRepliesFor, recommendedCardsOf } from "../lib/chat/parts";

const assistant = (parts: unknown[]) => ({ id: "a", role: "assistant", parts }) as unknown as UIMessage;
const tool = (name: string, output: unknown, state = "output-available") => ({ type: `tool-${name}`, toolCallId: "t", state, input: {}, output });

describe("quickRepliesFor", () => {
  it("offers scope replies for needs_clarification", () => {
    expect(quickRepliesFor(assistant([tool("propose_memory", { status: "needs_clarification" }), { type: "text", text: "From now on?" }])))
      .toEqual([{ label: "From now on", text: "From now on." }, { label: "Just this chat", text: "Just for this conversation." }]);
  });
  it("offers yes/no for needs_confirmation", () => {
    expect(quickRepliesFor(assistant([tool("propose_memory", { status: "needs_confirmation" })])).map((q) => q.label))
      .toEqual(["Yes, remove it", "No, keep it"]);
  });
  it("offers nothing for committed results, text-only, user or missing messages", () => {
    expect(quickRepliesFor(assistant([tool("propose_memory", { status: "committed", message: "Saved" })]))).toEqual([]);
    expect(quickRepliesFor(assistant([{ type: "text", text: "from now on?" }]))).toEqual([]);
    expect(quickRepliesFor({ id: "u", role: "user", parts: [] } as unknown as UIMessage)).toEqual([]);
    expect(quickRepliesFor(undefined)).toEqual([]);
  });
  it("ignores tool parts that are still running", () => {
    expect(quickRepliesFor(assistant([tool("propose_memory", undefined, "input-available")]))).toEqual([]);
  });
});

describe("memoryNoteOf", () => {
  it("returns the message for committed, superseded and removed results", () => {
    expect(memoryNoteOf(tool("propose_memory", { status: "committed", message: "Saved: no peanuts" }))).toBe("Saved: no peanuts");
    expect(memoryNoteOf(tool("forget_memory", { status: "removed", message: "Forgot: likes lamb" }))).toBe("Forgot: likes lamb");
  });
  it("returns null for other statuses and other tools", () => {
    expect(memoryNoteOf(tool("propose_memory", { status: "needs_clarification", message: "Ask" }))).toBeNull();
    expect(memoryNoteOf(tool("search_menu", { items: [] }))).toBeNull();
    expect(memoryNoteOf({ type: "text", text: "hi" })).toBeNull();
  });
});

describe("recommendedCardsOf", () => {
  it("returns cards from finished recommend_items parts only", () => {
    const card = { id: "falafel-plate", name: "Falafel Plate" };
    expect(recommendedCardsOf(tool("recommend_items", { recommended: [card], rejected: [] }))).toEqual([card]);
    expect(recommendedCardsOf(tool("recommend_items", { recommended: [], rejected: [] }))).toBeNull();
    expect(recommendedCardsOf(tool("recommend_items", undefined, "input-streaming"))).toBeNull();
  });
});

describe("errorText", () => {
  it("unwraps a JSON error body and falls back to the raw message", () => {
    expect(errorText(new Error('{"error":"Too many messages. Please wait a few minutes."}'))).toBe("Too many messages. Please wait a few minutes.");
    expect(errorText(new Error("Failed to fetch"))).toBe("Failed to fetch");
  });
});
