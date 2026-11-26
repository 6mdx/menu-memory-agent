import { describe, expect, it } from "vitest";
import { systemMessages } from "../lib/agent/prompt";
import { fact } from "./helpers/facts";

describe("systemMessages", () => {
  it("puts the cacheable stable prompt first and the facts second", () => {
    const f = fact({ type: "allergy", value: { allergen: "sesame" } });
    const [stable, dynamic] = systemMessages("structured-jev", [f], "");
    expect(stable.role).toBe("system");
    expect(stable.providerOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } });
    expect(String(stable.content)).toMatch(/propose_memory/);
    expect(String(dynamic.content)).toContain(`${f.id} | allergic to sesame | permanent | hard`);
  });

  it("gives the naive variant a profile and no memory tools", () => {
    const [stable, dynamic] = systemMessages("naive", [], "Likes lamb.");
    expect(String(stable.content)).not.toMatch(/propose_memory/);
    expect(String(dynamic.content)).toContain("Likes lamb.");
  });
});
