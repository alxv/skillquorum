import { describe, expect, it } from "vitest";
import { scanCollisions } from "../src/collision.js";
import type { Skill } from "../src/types.js";

function skill(name: string, description: string): Skill {
  return {
    name,
    path: `/fake/${name}/SKILL.md`,
    sourceRoot: ".claude/skills",
    frontmatter: { name, description },
    body: "",
    tokens: 0,
  };
}

describe("scanCollisions", () => {
  it("flags skills with overlapping vocabulary", () => {
    const pairs = scanCollisions(
      [
        skill(
          "postgres-tuning",
          "Optimize slow PostgreSQL queries with composite indexes and schema migration performance.",
        ),
        skill(
          "db-migrator",
          "Run PostgreSQL schema migration and add indexes for slow queries.",
        ),
        skill("haiku-writer", "Write a haiku about autumn rain and falling leaves."),
      ],
      0.2,
    );

    expect(pairs.length).toBeGreaterThanOrEqual(1);
    const top = pairs[0];
    expect(top).toBeDefined();
    expect([top?.a, top?.b].sort()).toEqual(["db-migrator", "postgres-tuning"]);
    expect(top?.sharedTerms).toContain("postgresql");
  });

  it("returns nothing below threshold", () => {
    const pairs = scanCollisions(
      [
        skill("alpha", "Generate marketing copy for social media posts."),
        skill("beta", "Compile Rust binaries for embedded targets."),
      ],
      0.35,
    );
    expect(pairs).toHaveLength(0);
  });

  it("worst-victim does not shrink as the roster grows", () => {
    const victim = skill("scene-builder", "Build a Godot scene graph with nodes.");
    const predator = skill(
      "scene-doctor",
      "Diagnose and repair a Godot scene graph with broken nodes.",
    );
    const smallRoster = scanCollisions([victim, predator], 0.1);
    const fillers = Array.from({ length: 40 }, (_, i) =>
      skill(`filler-${String(i)}`, `Unrelated utility number ${String(i)} for text.`),
    );
    const largeRoster = scanCollisions([victim, predator, ...fillers], 0.1);

    const pairOf = (ps: ReturnType<typeof scanCollisions>): number =>
      ps.find(
        (p) =>
          (p.a === "scene-builder" && p.b === "scene-doctor") ||
          (p.a === "scene-doctor" && p.b === "scene-builder"),
      )?.worstVictim ?? 0;

    expect(pairOf(largeRoster)).toBeCloseTo(pairOf(smallRoster), 5);
  });
});
