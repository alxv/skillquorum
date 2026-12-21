import { describe, expect, it } from "vitest";
import { parseSkillFile } from "../src/parse.js";

describe("parseSkillFile", () => {
  it("parses valid frontmatter and body", () => {
    const result = parseSkillFile(
      "---\nname: demo\ndescription: A demo skill.\n---\n\n# Body\ntext",
    );
    expect(result.frontmatter?.name).toBe("demo");
    expect(result.frontmatter?.description).toBe("A demo skill.");
    expect(result.body).toContain("# Body");
    expect(result.errors).toHaveLength(0);
    expect(result.bodyStartLine).toBe(5);
  });

  it("reports missing frontmatter", () => {
    const result = parseSkillFile("# Just a heading\n");
    expect(result.errors[0]?.ruleId).toBe("SQ001");
    expect(result.frontmatter).toBeUndefined();
  });

  it("reports an unclosed frontmatter block", () => {
    const result = parseSkillFile("---\nname: demo\n# never closed\n");
    expect(result.errors[0]?.ruleId).toBe("SQ002");
  });

  it("reports malformed YAML", () => {
    const result = parseSkillFile("---\nname: : : bad\n\t- broken\n---\nbody");
    expect(result.errors.some((e) => e.ruleId === "SQ003")).toBe(true);
  });
});
