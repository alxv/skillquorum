import { pathToFileURL } from "node:url";
import type { Finding, Report, Severity } from "../types.js";

/**
 * SARIF 2.1.0 writer. Output uploads to the GitHub Code Scanning / Security tab.
 * Each native rule becomes a reportingDescriptor; each finding a result.
 */

const SARIF_SCHEMA =
  "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json";

type SarifLevel = "error" | "warning" | "note";

function toSarifLevel(severity: Severity): SarifLevel {
  switch (severity) {
    case "error":
      return "error";
    case "warning":
      return "warning";
    case "info":
      return "note";
  }
}

interface SarifResult {
  ruleId: string;
  level: SarifLevel;
  message: { text: string };
  locations?: {
    physicalLocation: {
      artifactLocation: { uri: string };
      region?: { startLine: number; startColumn?: number };
    };
  }[];
}

interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  defaultConfiguration: { level: SarifLevel };
  help?: { text: string };
}

function toUri(file: string): string {
  try {
    return pathToFileURL(file).toString();
  } catch {
    return file;
  }
}

function buildResult(finding: Finding): SarifResult {
  const result: SarifResult = {
    ruleId: finding.ruleId,
    level: toSarifLevel(finding.severity),
    message: { text: finding.message },
  };

  if (finding.location !== undefined) {
    result.locations = [
      {
        physicalLocation: {
          artifactLocation: { uri: toUri(finding.location.file) },
          ...(finding.location.line !== undefined
            ? {
                region: {
                  startLine: finding.location.line,
                  ...(finding.location.column !== undefined
                    ? { startColumn: finding.location.column }
                    : {}),
                },
              }
            : {}),
        },
      },
    ];
  }

  return result;
}

export function renderSarif(report: Report): string {
  const ruleMap = new Map<string, SarifRule>();
  for (const finding of report.findings) {
    if (!ruleMap.has(finding.ruleId)) {
      ruleMap.set(finding.ruleId, {
        id: finding.ruleId,
        name: finding.ruleId,
        shortDescription: { text: finding.message },
        defaultConfiguration: { level: toSarifLevel(finding.severity) },
        ...(finding.remediation !== undefined
          ? { help: { text: finding.remediation } }
          : {}),
      });
    }
  }

  const sarif = {
    $schema: SARIF_SCHEMA,
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "SkillQuorum",
            informationUri: "https://github.com/skillquorum/skillquorum",
            version: report.tool.version,
            rules: [...ruleMap.values()],
          },
        },
        results: report.findings.map(buildResult),
      },
    ],
  };

  return `${JSON.stringify(sarif, null, 2)}\n`;
}
