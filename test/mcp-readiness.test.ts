import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { scanMcpReadiness } from "../src/mcp/readiness.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string => join(here, "fixtures", name);

describe("scanMcpReadiness", () => {
  it("flags a legacy server as not-ready with located findings", async () => {
    const { readiness, findings } = await scanMcpReadiness(fixture("mcp-legacy"));
    expect(readiness.detected).toBe(true);
    expect(readiness.verdict).toBe("not-ready");
    expect(readiness.removedSignalCount).toBeGreaterThan(0);

    const rules = new Set(findings.map((f) => f.ruleId));
    expect(rules.has("MCP001")).toBe(true); // Mcp-Session-Id
    expect(rules.has("MCP002")).toBe(true); // notifications/initialized
    expect(rules.has("MCP004")).toBe(true); // logging/setLevel
    expect(rules.has("MCP006")).toBe(true); // resources/subscribe
    expect(rules.has("MCP009")).toBe(true); // sampling/createMessage

    const sessionFinding = findings.find((f) => f.ruleId === "MCP001");
    expect(sessionFinding?.location?.file).toContain("server.ts");
    expect(sessionFinding?.location?.line).toBeGreaterThan(0);
  });

  it("marks a modern server as ready with no removed references", async () => {
    const { readiness, findings } = await scanMcpReadiness(fixture("mcp-modern"));
    expect(readiness.verdict).toBe("ready");
    expect(readiness.removedSignalCount).toBe(0);
    expect(findings.filter((f) => f.severity !== "info")).toHaveLength(0);
    expect(readiness.modernSignalCount).toBeGreaterThan(0);
  });

  it("reports not-applicable for a repo with no MCP source", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sq-nomcp-"));
    try {
      await writeFile(join(dir, "index.js"), "export const x = 1;\n", "utf8");
      const { readiness, findings } = await scanMcpReadiness(dir);
      expect(readiness.detected).toBe(false);
      expect(readiness.verdict).toBe("not-applicable");
      expect(findings).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("flags an MCP server that omits server/discover (MCP020)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sq-partial-"));
    try {
      await writeFile(
        join(dir, "server.js"),
        'server.on("tools/list", () => ({ resultType: "complete", tools: [] }));\n',
        "utf8",
      );
      const { readiness, findings } = await scanMcpReadiness(dir);
      expect(readiness.detected).toBe(true);
      expect(readiness.verdict).toBe("partial");
      expect(findings.some((f) => f.ruleId === "MCP020")).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

afterEach(() => {
  // no-op; per-test temp dirs are cleaned inline.
});
