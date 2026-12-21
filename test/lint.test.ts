import { describe, expect, it } from "vitest";
import { lintWorkspace } from "../src/lint.js";
import { DEFAULT_CONFIG } from "../src/config.js";
import type { Skill, Workspace } from "../src/types.js";

function skill(partial: Partial<Skill> & Pick<Skill, "name" | "path">): Skill {
  return {
    sourceRoot: ".claude/skills",
    body: "",
    tokens: 0,
    frontmatter: { name: partial.name, description: "A sufficiently long description of the skill and when to use it." },
    ...partial,
  };
}

function workspace(skills: Skill[]): Workspace {
  return { root: "/ws", skills, mcpServers: [] };
}

describe("lintWorkspace", () => {
  it("flags a name that does not match its directory (SQ013)", () => {
    const findings = lintWorkspace(
      workspace([
        skill({
          name: "renamed-skill",
          path: "/ws/.claude/skills/old-dir/SKILL.md",
          frontmatter: {
            name: "renamed-skill",
            description: "A sufficiently long description of what this does and when.",
          },
        }),
      ]),
      DEFAULT_CONFIG,
    );
    expect(findings.some((f) => f.ruleId === "SQ013")).toBe(true);
  });

  it("flags a missing description (SQ020)", () => {
    const findings = lintWorkspace(
      workspace([
        skill({
          name: "no-desc",
          path: "/ws/.claude/skills/no-desc/SKILL.md",
          frontmatter: { name: "no-desc" },
        }),
      ]),
      DEFAULT_CONFIG,
    );
    expect(findings.some((f) => f.ruleId === "SQ020")).toBe(true);
  });

  it("flags duplicate skill names (SQ060)", () => {
    const findings = lintWorkspace(
      workspace([
        skill({ name: "dup", path: "/ws/.claude/skills/dup/SKILL.md" }),
        skill({ name: "dup", path: "/ws/.cursor/rules/dup/SKILL.md", sourceRoot: ".cursor/rules" }),
      ]),
      DEFAULT_CONFIG,
    );
    expect(findings.filter((f) => f.ruleId === "SQ060")).toHaveLength(2);
  });

  it("flags the per-skill token budget (SQ050)", () => {
    const findings = lintWorkspace(
      workspace([
        skill({ name: "big", path: "/ws/.claude/skills/big/SKILL.md", tokens: 5000 }),
      ]),
      DEFAULT_CONFIG,
    );
    expect(findings.some((f) => f.ruleId === "SQ050")).toBe(true);
  });

  it("stays clean for a spec-compliant skill", () => {
    const findings = lintWorkspace(
      workspace([
        skill({
          name: "clean-skill",
          path: "/ws/.claude/skills/clean-skill/SKILL.md",
          frontmatter: {
            name: "clean-skill",
            description: "Does a clean job and should be used when the task is clean.",
          },
        }),
      ]),
      DEFAULT_CONFIG,
    );
    // No structural/name/description/budget errors. (Broken-reference rule reads
    // from disk; this skill's body has no links, so none fire.)
    expect(findings).toHaveLength(0);
  });
});
