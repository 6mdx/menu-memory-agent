import { describe, expect, it } from "vitest";
import { buildProfilePrompt } from "../lib/agent/naiveProfile";

describe("buildProfilePrompt", () => {
  it("includes the old profile and the latest exchange", () => {
    const p = buildProfilePrompt("Vegetarian.", "I eat chicken again now", "Great, here are some chicken dishes.");
    expect(p).toContain("Current profile:\nVegetarian.");
    expect(p).toContain("User: I eat chicken again now");
    expect(p).toContain("Assistant: Great, here are some chicken dishes.");
  });

  it("marks an empty profile", () => {
    expect(buildProfilePrompt("", "hi", "hello")).toContain("Current profile:\n(empty)");
  });
});
