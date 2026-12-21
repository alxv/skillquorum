import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { VERSION } from "../version.js";
import type { Finding, McpReadiness } from "../types.js";

/**
 * Static, offline MCP 2026-07-28 readiness scan.
 *
 * The 2026-07-28 revision is the first non-backwards-compatible MCP spec: it
 * removed the initialize handshake, protocol sessions, `ping`, SSE resumability,
 * and more, and made `server/discover` and `resultType` mandatory
 * (https://modelcontextprotocol.io/specification/2026-07-28/changelog).
 *
 * A *definitive* conformance check requires talking to a running server (that is
 * the job of tools like mcp-assert and mcp-tester). This scan is different and
 * deliberately narrower: it reads the server's **source text** and flags
 * references to methods and headers the new spec removed or now requires. It is
 * a heuristic for maintainers — strong evidence of work to do, never a
 * certificate of conformance. The verdict always carries that caveat.
 */

const ENGINE = "skillquorum" as const;
const TARGET_SPEC = "2026-07-28" as const;

const SOURCE_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".go", ".rs", ".java", ".rb", ".cs", ".kt",
]);
const IGNORED_DIRS = new Set([
  "node_modules", ".git", "dist", "build", "coverage",
  "vendor", "target", "__pycache__", ".venv", "venv",
]);
const MAX_FILE_BYTES = 512 * 1024;
const MAX_FILES = 4000;
const MAX_MATCHES_PER_RULE_PER_FILE = 20;

interface SignalRule {
  ruleId: string;
  severity: Finding["severity"];
  pattern: RegExp;
  message: string;
  remediation: string;
}

/**
 * References to features the 2026-07-28 revision removed or replaced. Each
 * pattern matches a method name or header specific enough to be a real signal in
 * MCP server source. `ping` is the one generic token, so it is reported at a
 * lower severity.
 */
const REMOVED_SIGNALS: SignalRule[] = [
  {
    ruleId: "MCP001",
    severity: "warning",
    pattern: /mcp-session-id/i,
    message: "References the removed `Mcp-Session-Id` header (protocol sessions were removed).",
    remediation: "Drop session state from the transport; pass server-minted handles as tool arguments (SEP-2567).",
  },
  {
    ruleId: "MCP002",
    severity: "warning",
    pattern: /notifications\/initialized/,
    message: "References the removed `initialize`/`notifications/initialized` handshake (MCP is now stateless).",
    remediation: "Carry protocol version and capabilities in each request's `_meta` instead (SEP-2575).",
  },
  {
    ruleId: "MCP003",
    severity: "info",
    pattern: /["'`]ping["'`]/,
    message: "May reference the removed `ping` method.",
    remediation: "Remove `ping`; use `server/discover` as a liveness/compatibility probe (SEP-2575).",
  },
  {
    ruleId: "MCP004",
    severity: "warning",
    pattern: /logging\/setLevel/,
    message: "References the removed `logging/setLevel` method.",
    remediation: "Set log level per-request via `io.modelcontextprotocol/logLevel` in `_meta` (SEP-2575).",
  },
  {
    ruleId: "MCP005",
    severity: "warning",
    pattern: /notifications\/roots\/list_changed/,
    message: "References the removed `notifications/roots/list_changed` notification.",
    remediation: "Roots is deprecated; pass directories via tool parameters or server config (SEP-2575, SEP-2577).",
  },
  {
    ruleId: "MCP006",
    severity: "warning",
    pattern: /resources\/(?:un)?subscribe/,
    message: "References the removed `resources/subscribe`/`resources/unsubscribe` methods.",
    remediation: "Use the `subscriptions/listen` stream and opt in to `resourceSubscriptions` (SEP-2575).",
  },
  {
    ruleId: "MCP007",
    severity: "warning",
    pattern: /last-event-id/i,
    message: "References the removed `Last-Event-ID` header (SSE stream resumability was removed).",
    remediation: "On a broken stream, re-issue the request with a new request ID (SEP-2575).",
  },
  {
    ruleId: "MCP008",
    severity: "warning",
    pattern: /tasks\/(?:result|list)\b/,
    message: "References `tasks/result` or `tasks/list`, which moved to the tasks extension and were redesigned.",
    remediation: "Use the `io.modelcontextprotocol/tasks` extension: poll with `tasks/get`, input via `tasks/update` (SEP-2663).",
  },
  {
    ruleId: "MCP009",
    severity: "warning",
    pattern: /roots\/list|sampling\/createMessage|elicitation\/create/,
    message: "Uses a server-initiated request (`roots/list`, `sampling/createMessage`, or `elicitation/create`) replaced by Multi Round-Trip Requests.",
    remediation: "Return an `InputRequiredResult` (`resultType: \"input_required\"`) and read the client's retry (SEP-2322).",
  },
  {
    ruleId: "MCP010",
    severity: "warning",
    pattern: /notifications\/elicitation\/complete|elicitationId/,
    message: "References `notifications/elicitation/complete` or `elicitationId`, both removed.",
    remediation: "Correlate elicitation across retries with your own identifier in `requestState` (SEP-2322).",
  },
];

/** Tokens that indicate the repo is MCP server source at all. */
const DETECTION_PATTERN =
  /@modelcontextprotocol|modelcontextprotocol|server\/discover|tools\/list|tools\/call|resources\/list|prompts\/list|notifications\/initialized/;

const DISCOVER_PATTERN = /server\/discover/;
const RESULT_TYPE_PATTERN = /\bresultType\b/;
const MODERN_MISC_PATTERN =
  /subscriptions\/listen|io\.modelcontextprotocol\/|cacheScope|ttlMs|Mcp-Method|Mcp-Name/;

async function collectSourceFiles(dir: string, out: string[]): Promise<void> {
  if (out.length >= MAX_FILES) {
    return;
  }
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (out.length >= MAX_FILES) {
      return;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
        await collectSourceFiles(full, out);
      }
    } else if (entry.isFile()) {
      const dot = entry.name.lastIndexOf(".");
      if (dot !== -1 && SOURCE_EXTENSIONS.has(entry.name.slice(dot))) {
        out.push(full);
      } else if (entry.name === "package.json") {
        out.push(full);
      }
    }
  }
}

interface ScanState {
  detected: boolean;
  hasDiscover: boolean;
  hasResultType: boolean;
  modernHits: number;
  findings: Finding[];
}

function scanText(file: string, text: string, state: ScanState): void {
  if (DETECTION_PATTERN.test(text)) {
    state.detected = true;
  }
  if (DISCOVER_PATTERN.test(text)) {
    state.hasDiscover = true;
    state.modernHits += 1;
  }
  if (RESULT_TYPE_PATTERN.test(text)) {
    state.hasResultType = true;
    state.modernHits += 1;
  }
  if (MODERN_MISC_PATTERN.test(text)) {
    state.modernHits += 1;
  }

  const lines = text.split(/\r?\n/);
  for (const rule of REMOVED_SIGNALS) {
    let matchesForRule = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line === undefined) {
        continue;
      }
      if (rule.pattern.test(line)) {
        state.findings.push({
          engine: ENGINE,
          engineVersion: VERSION,
          ruleId: rule.ruleId,
          severity: rule.severity,
          message: rule.message,
          location: { file, line: i + 1 },
          remediation: rule.remediation,
        });
        matchesForRule += 1;
        if (matchesForRule >= MAX_MATCHES_PER_RULE_PER_FILE) {
          break;
        }
      }
    }
  }
}

async function hasMcpDependency(root: string): Promise<boolean> {
  const candidates = ["package.json", "requirements.txt", "pyproject.toml"];
  for (const name of candidates) {
    try {
      const text = await readFile(join(root, name), "utf8");
      if (/@modelcontextprotocol|modelcontextprotocol|(^|[^a-z])mcp([^a-z]|$)/im.test(text)) {
        return true;
      }
    } catch {
      // Missing manifest is fine; keep checking the others.
    }
  }
  return false;
}

export interface McpReadinessResult {
  readiness: McpReadiness;
  findings: Finding[];
}

export async function scanMcpReadiness(
  root: string,
): Promise<McpReadinessResult> {
  const files: string[] = [];
  await collectSourceFiles(root, files);

  const state: ScanState = {
    detected: false,
    hasDiscover: false,
    hasResultType: false,
    modernHits: 0,
    findings: [],
  };

  for (const file of files) {
    try {
      const info = await stat(file);
      if (info.size > MAX_FILE_BYTES) {
        continue;
      }
    } catch {
      continue;
    }
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch {
      continue;
    }
    scanText(file, text, state);
  }

  if (!state.detected && (await hasMcpDependency(root))) {
    state.detected = true;
  }

  const removedSignalCount = state.findings.filter(
    (f) => f.severity !== "info",
  ).length;

  // Advisory findings for required-but-absent features, only when this looks
  // like an MCP server at all.
  if (state.detected && !state.hasDiscover) {
    state.findings.push({
      engine: ENGINE,
      engineVersion: VERSION,
      ruleId: "MCP020",
      severity: "warning",
      message: "No reference to `server/discover`, which servers MUST implement under 2026-07-28.",
      remediation: "Implement the `server/discover` RPC advertising supported versions, capabilities, and identity (SEP-2575).",
    });
  }
  if (state.detected && !state.hasResultType) {
    state.findings.push({
      engine: ENGINE,
      engineVersion: VERSION,
      ruleId: "MCP021",
      severity: "info",
      message: "No reference to the now-required `resultType` field on results.",
      remediation: "Tag every result with `resultType` (`\"complete\"` or `\"input_required\"`) (SEP-2322).",
    });
  }

  const readiness = classify(state, removedSignalCount);

  // Stable order: by file then line, info findings (no location) last.
  state.findings.sort((a, b) => {
    const fa = a.location?.file ?? "~";
    const fb = b.location?.file ?? "~";
    if (fa !== fb) {
      return fa.localeCompare(fb);
    }
    return (a.location?.line ?? 0) - (b.location?.line ?? 0) ||
      a.ruleId.localeCompare(b.ruleId);
  });

  return { readiness, findings: state.findings };
}

function classify(state: ScanState, removedSignalCount: number): McpReadiness {
  const caveat =
    "Static heuristic over source; confirm with a live conformance test (e.g. mcp-assert, mcp-tester).";

  if (!state.detected) {
    return {
      detected: false,
      verdict: "not-applicable",
      targetSpec: TARGET_SPEC,
      removedSignalCount: 0,
      modernSignalCount: 0,
      summary: "No MCP server source detected in this repository.",
    };
  }

  let verdict: McpReadiness["verdict"];
  let summary: string;
  if (removedSignalCount > 0) {
    verdict = "not-ready";
    summary = `Found ${String(removedSignalCount)} reference(s) to methods or headers removed in 2026-07-28. ${caveat}`;
  } else if (state.hasDiscover && state.hasResultType) {
    verdict = "ready";
    summary = `Implements server/discover and resultType with no removed-feature references. ${caveat}`;
  } else {
    verdict = "partial";
    summary = `No removed-feature references, but server/discover and/or resultType were not found; likely targets 2025-11-25. ${caveat}`;
  }

  return {
    detected: true,
    verdict,
    targetSpec: TARGET_SPEC,
    removedSignalCount,
    modernSignalCount: state.modernHits,
    summary,
  };
}
