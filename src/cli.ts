#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import { run } from "./run.js";
import { renderJson } from "./report/json.js";
import { renderSarif } from "./report/sarif.js";
import { renderTerminal } from "./report/terminal.js";
import { VERSION } from "./version.js";
import type { Report, Severity } from "./types.js";

type Format = "text" | "json" | "sarif";

interface CliOptions {
  command: "test" | "inventory" | "mcp";
  root: string;
  format: Format;
  output: string | undefined;
  failOn: Severity;
}

/** Exit codes are a stable contract for CI; see README. */
const EXIT = {
  pass: 0,
  findings: 1,
  configError: 2,
} as const;

const USAGE = `skillquorum v${VERSION} — one gate for Agent Skills & MCP servers

Usage:
  skillquorum test [path] [options]
  skillquorum inventory [path] [options]
  skillquorum mcp [path] [options]      MCP 2026-07-28 readiness report

Options:
  --format <text|json|sarif>   Output format (default: text)
  --output <file>              Write output to a file instead of stdout
  --fail-on <error|warning>    Severity that makes the run fail (default: error)
  -h, --help                   Show this help
  -v, --version                Show version

Exit codes:
  0  passed          1  findings at/above --fail-on          2  config/usage error
`;

function parseArgs(argv: string[]): CliOptions | { help: true } | { version: true } {
  const args = [...argv];
  if (args.includes("-h") || args.includes("--help")) {
    return { help: true };
  }
  if (args.includes("-v") || args.includes("--version")) {
    return { version: true };
  }

  const first = args[0];
  let command: CliOptions["command"] = "test";
  if (first === "inventory" || first === "mcp" || first === "test") {
    command = first;
    args.shift();
  }

  let root = ".";
  let format: Format = "text";
  let output: string | undefined;
  let failOn: Severity = "error";

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--format": {
        const value = args[++i];
        if (value !== "text" && value !== "json" && value !== "sarif") {
          throw new CliError(`Invalid --format '${value ?? ""}'.`);
        }
        format = value;
        break;
      }
      case "--output": {
        const value = args[++i];
        if (value === undefined) {
          throw new CliError("--output requires a file path.");
        }
        output = value;
        break;
      }
      case "--fail-on": {
        const value = args[++i];
        if (value !== "error" && value !== "warning") {
          throw new CliError(`Invalid --fail-on '${value ?? ""}'.`);
        }
        failOn = value;
        break;
      }
      default: {
        if (arg !== undefined && arg.startsWith("--")) {
          throw new CliError(`Unknown option '${arg}'.`);
        }
        if (arg !== undefined) {
          root = arg;
        }
      }
    }
  }

  return { command, root, format, output, failOn };
}

class CliError extends Error {}

function shouldFail(report: Report, failOn: Severity): boolean {
  if (report.summary.errors > 0) {
    return true;
  }
  if (failOn === "warning" && report.summary.warnings > 0) {
    return true;
  }
  return false;
}

function renderMcpReadiness(report: Report): string {
  const r = report.mcpReadiness;
  const mcpFindings = report.findings.filter((f) => f.ruleId.startsWith("MCP"));
  const lines = [
    `MCP 2026-07-28 readiness: ${r.verdict.toUpperCase()}`,
    r.summary,
    `removed/replaced references: ${String(r.removedSignalCount)} · modern features seen: ${String(r.modernSignalCount)}`,
  ];
  for (const f of mcpFindings) {
    const loc =
      f.location !== undefined
        ? ` (${f.location.file}${f.location.line !== undefined ? `:${String(f.location.line)}` : ""})`
        : "";
    lines.push(`  [${f.ruleId}] ${f.message}${loc}`);
  }
  return `${lines.join("\n")}\n`;
}

function renderInventory(report: Report): string {
  const lines = [
    `skills: ${String(report.workspace.skillCount)}`,
    `mcp servers: ${String(report.workspace.mcpServerCount)}`,
    `total skill tokens: ~${String(report.workspace.totalSkillTokens)}`,
  ];
  return `${lines.join("\n")}\n`;
}

async function emit(text: string, output: string | undefined): Promise<void> {
  if (output === undefined) {
    process.stdout.write(text);
  } else {
    await writeFile(output, text, "utf8");
  }
}

async function main(): Promise<number> {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`,
    );
    return EXIT.configError;
  }

  if ("help" in options) {
    process.stdout.write(USAGE);
    return EXIT.pass;
  }
  if ("version" in options) {
    process.stdout.write(`${VERSION}\n`);
    return EXIT.pass;
  }

  let report: Report;
  try {
    ({ report } = await run({ root: options.root }));
  } catch (error) {
    process.stderr.write(
      `Error: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return EXIT.configError;
  }

  if (options.command === "inventory") {
    await emit(
      options.format === "json" ? renderJson(report) : renderInventory(report),
      options.output,
    );
    return EXIT.pass;
  }

  if (options.command === "mcp") {
    let text: string;
    switch (options.format) {
      case "json":
        text = renderJson(report);
        break;
      case "sarif":
        text = renderSarif(report);
        break;
      case "text":
        text = renderMcpReadiness(report);
        break;
    }
    await emit(text, options.output);
    // `not-ready` is a failing gate for the dedicated MCP command.
    return report.mcpReadiness.verdict === "not-ready"
      ? EXIT.findings
      : EXIT.pass;
  }

  let text: string;
  switch (options.format) {
    case "json":
      text = renderJson(report);
      break;
    case "sarif":
      text = renderSarif(report);
      break;
    case "text":
      text = renderTerminal(report);
      break;
  }
  await emit(text, options.output);

  return shouldFail(report, options.failOn) ? EXIT.findings : EXIT.pass;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(
      `Fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
    );
    process.exitCode = EXIT.configError;
  });
