import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { run } from "../src/run.js";
import { DEFAULT_CONFIG } from "../src/config.js";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "skillquorum-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function writeSkill(dir: string, content: string): Promise<void> {
  const skillDir = join(root, ".claude", "skills", dir);
  await mkdir(skillDir, { recursive: true });
  await writeFile(join(skillDir, "SKILL.md"), content, "utf8");
}

const VALID_DESCRIPTION =
  "Does a specific job and should be used when that specific job is needed.";

describe("filesystem-backed rules", () => {
  it("flags hidden Unicode with the offending line (SQ030)", async () => {
    await writeSkill(
      "sneaky",
      `---\nname: sneaky\ndescription: ${VALID_DESCRIPTION}\n---\n\nNormal line\nHidden\u202E reversed text\n`,
    );
    const { report } = await run({ root, config: DEFAULT_CONFIG });
    const finding = report.findings.find((f) => f.ruleId === "SQ030");
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe("error");
    expect(finding?.location?.line).toBe(7);
  });

  it("reports missing frontmatter as an error and does not abort the scan (SQ001)", async () => {
    await writeSkill("no-frontmatter", "# Just a heading\n");
    await writeSkill(
      "fine",
      `---\nname: fine\ndescription: ${VALID_DESCRIPTION}\n---\n\nBody\n`,
    );
    const { report } = await run({ root, config: DEFAULT_CONFIG });
    expect(report.workspace.skillCount).toBe(2);
    expect(report.findings.some((f) => f.ruleId === "SQ001")).toBe(true);
  });

  it("does not flag a valid relative reference", async () => {
    await writeSkill(
      "linked",
      `---\nname: linked\ndescription: ${VALID_DESCRIPTION}\n---\n\nSee [ref](references/R.md)\n`,
    );
    await mkdir(join(root, ".claude", "skills", "linked", "references"), {
      recursive: true,
    });
    await writeFile(
      join(root, ".claude", "skills", "linked", "references", "R.md"),
      "# R\n",
      "utf8",
    );
    const { report } = await run({ root, config: DEFAULT_CONFIG });
    expect(report.findings.filter((f) => f.ruleId === "SQ040")).toHaveLength(0);
  });

  it("honors skillquorum.toml and fails loudly on a malformed one", async () => {
    await writeSkill(
      "tiny-budget",
      `---\nname: tiny-budget\ndescription: ${VALID_DESCRIPTION}\n---\n\n${"word ".repeat(100)}\n`,
    );
    await writeFile(
      join(root, "skillquorum.toml"),
      "[budget]\nmax_tokens_per_skill = 10\n",
      "utf8",
    );
    const { report } = await run({ root });
    expect(report.findings.some((f) => f.ruleId === "SQ050")).toBe(true);

    await writeFile(
      join(root, "skillquorum.toml"),
      "[budget]\nmax_tokens_per_skill = \"lots\"\n",
      "utf8",
    );
    await expect(run({ root })).rejects.toThrow();
  });
});
