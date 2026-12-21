import { displayPath } from "../discovery.js";
import type { Report, Severity } from "../types.js";

/**
 * Human-readable terminal summary. Colour is applied only when stdout is a TTY
 * and NO_COLOR is unset, so piped and CI output stays plain.
 */

const useColor = process.stdout.isTTY === true && process.env["NO_COLOR"] === undefined;

function paint(code: number, text: string): string {
  return useColor ? `\u001b[${String(code)}m${text}\u001b[0m` : text;
}

const red = (t: string): string => paint(31, t);
const yellow = (t: string): string => paint(33, t);
const dim = (t: string): string => paint(2, t);
const bold = (t: string): string => paint(1, t);

function severityTag(severity: Severity): string {
  switch (severity) {
    case "error":
      return red("ERR ");
    case "warning":
      return yellow("WARN");
    case "info":
      return dim("INFO");
  }
}

export function renderTerminal(report: Report): string {
  const lines: string[] = [];
  const { workspace } = report;

  lines.push(
    bold("SkillQuorum") +
      dim(` v${report.tool.version}`),
  );
  lines.push(
    `Inventory   ${String(workspace.skillCount)} skills · ${String(workspace.mcpServerCount)} MCP servers · ~${String(workspace.totalSkillTokens)} tokens`,
  );

  if (report.findings.length === 0) {
    lines.push(`Lint        ${dim("no findings")}`);
  } else {
    lines.push(`Lint        ${String(report.summary.errors)} error(s), ${String(report.summary.warnings)} warning(s)`);
    for (const finding of report.findings) {
      const loc =
        finding.location !== undefined
          ? dim(
              ` ${displayPath(workspace.root, finding.location.file)}` +
                (finding.location.line !== undefined
                  ? `:${String(finding.location.line)}`
                  : ""),
            )
          : "";
      const target = finding.target !== undefined ? ` ${bold(finding.target)}` : "";
      lines.push(
        `  ${severityTag(finding.severity)} [${finding.ruleId}]${target} ${finding.message}${loc}`,
      );
    }
  }

  if (report.collisions.length === 0) {
    lines.push(`Collisions  ${dim("none above threshold")}`);
  } else {
    lines.push(`Collisions  ${String(report.collisions.length)} pair(s)`);
    for (const pair of report.collisions) {
      const shared =
        pair.sharedTerms.length > 0
          ? dim(` shared: ${pair.sharedTerms.slice(0, 6).join(", ")}`)
          : "";
      lines.push(
        `  ${bold(pair.a)} ${dim("↔")} ${bold(pair.b)}  worst-victim ${pair.worstVictim.toFixed(2)} · sim ${pair.similarity.toFixed(2)}${shared}`,
      );
    }
  }

  const { mcpReadiness } = report;
  if (mcpReadiness.detected) {
    const label = mcpVerdictLabel(mcpReadiness.verdict);
    lines.push(`MCP 2026-07-28  ${label} ${dim(mcpReadiness.summary)}`);
  } else {
    lines.push(`MCP 2026-07-28  ${dim("no MCP server source detected")}`);
  }

  return `${lines.join("\n")}\n`;
}

function mcpVerdictLabel(verdict: Report["mcpReadiness"]["verdict"]): string {
  switch (verdict) {
    case "ready":
      return paint(32, "READY");
    case "not-ready":
      return red("NOT READY");
    case "partial":
      return yellow("PARTIAL");
    case "not-applicable":
      return dim("N/A");
  }
}
