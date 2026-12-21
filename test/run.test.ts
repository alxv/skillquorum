import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/run.js";
import { renderSarif } from "../src/report/sarif.js";
import { DEFAULT_CONFIG } from "../src/config.js";

const here = dirname(fileURLToPath(import.meta.url));
const WORKSPACE = join(here, "fixtures", "workspace");

describe("run (end-to-end native suite)", () => {
  it("discovers every skill and MCP server", async () => {
    const { report } = await run({ root: WORKSPACE, config: DEFAULT_CONFIG });
    expect(report.workspace.skillCount).toBe(3);
    expect(report.workspace.mcpServerCount).toBe(2);
    expect(report.workspace.totalSkillTokens).toBeGreaterThan(0);
  });

  it("flags the spec-violating name characters", async () => {
    const { report } = await run({ root: WORKSPACE, config: DEFAULT_CONFIG });
    const rules = new Set(report.findings.map((f) => f.ruleId));
    expect(rules.has("SQ012")).toBe(true); // invalid name chars (Bad_Name)
  });

  it("flags the broken relative reference but not the valid one", async () => {
    const { report } = await run({ root: WORKSPACE, config: DEFAULT_CONFIG });
    const broken = report.findings.filter((f) => f.ruleId === "SQ040");
    expect(broken).toHaveLength(1);
    expect(broken[0]?.target).toBe("Bad_Name");
  });

  it("detects the postgres/db-migrator collision", async () => {
    const { report } = await run({ root: WORKSPACE, config: DEFAULT_CONFIG });
    const names = report.collisions.map((c) => [c.a, c.b].sort().join("+"));
    expect(names).toContain("db-migrator+postgres-tuning");
  });

  it("produces deterministic output across runs", async () => {
    const a = await run({ root: WORKSPACE, config: DEFAULT_CONFIG });
    const b = await run({ root: WORKSPACE, config: DEFAULT_CONFIG });
    expect(JSON.stringify(a.report)).toBe(JSON.stringify(b.report));
  });

  it("emits valid SARIF with a rule per finding id", async () => {
    const { report } = await run({ root: WORKSPACE, config: DEFAULT_CONFIG });
    const sarif = JSON.parse(renderSarif(report)) as {
      version: string;
      runs: { results: unknown[]; tool: { driver: { rules: unknown[] } } }[];
    };
    expect(sarif.version).toBe("2.1.0");
    expect(sarif.runs[0]?.results.length).toBe(report.findings.length);
    expect(sarif.runs[0]?.tool.driver.rules.length).toBeGreaterThan(0);
  });
});
