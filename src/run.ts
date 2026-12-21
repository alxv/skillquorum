import { loadConfig, type ResolvedConfig } from "./config.js";
import { discoverWorkspace } from "./discovery.js";
import { scanCollisions } from "./collision.js";
import { lintWorkspace, setEngineVersion } from "./lint.js";
import { scanMcpReadiness } from "./mcp/readiness.js";
import { VERSION } from "./version.js";
import {
  SCHEMA_VERSION,
  type Finding,
  type Report,
  type Workspace,
} from "./types.js";

export interface RunOptions {
  root: string;
  /** Overrides for the resolved config, mainly for tests. */
  config?: ResolvedConfig;
}

export interface RunResult {
  workspace: Workspace;
  report: Report;
}

function summarize(findings: Finding[]): Report["summary"] {
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  for (const finding of findings) {
    if (finding.severity === "error") {
      errors += 1;
    } else if (finding.severity === "warning") {
      warnings += 1;
    } else {
      infos += 1;
    }
  }
  return { errors, warnings, infos };
}

/**
 * Runs the full offline native suite (discovery, lint, token budget, collision)
 * and assembles a schema-versioned report. No network, no API keys.
 */
export async function run(options: RunOptions): Promise<RunResult> {
  setEngineVersion(VERSION);
  const config = options.config ?? (await loadConfig(options.root));
  const workspace = await discoverWorkspace(options.root, config);

  const lintFindings = lintWorkspace(workspace, config);
  const collisions = scanCollisions(workspace.skills, config.collisionThreshold);
  const { readiness, findings: mcpFindings } = await scanMcpReadiness(
    workspace.root,
  );
  const totalSkillTokens = workspace.skills.reduce((sum, s) => sum + s.tokens, 0);

  const findings = [...lintFindings, ...mcpFindings];

  const report: Report = {
    schemaVersion: SCHEMA_VERSION,
    tool: { name: "skillquorum", version: VERSION },
    workspace: {
      root: workspace.root,
      skillCount: workspace.skills.length,
      mcpServerCount: workspace.mcpServers.length,
      totalSkillTokens,
    },
    findings,
    collisions,
    mcpReadiness: readiness,
    summary: summarize(findings),
  };

  return { workspace, report };
}
