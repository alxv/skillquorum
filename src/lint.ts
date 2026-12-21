import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parseSkillFile } from "./parse.js";
import { readFileSync } from "node:fs";
import type { ResolvedConfig } from "./config.js";
import type { Finding, Skill, Workspace } from "./types.js";

export const ENGINE = "skillquorum" as const;

/** Constraints from the Agent Skills specification (agentskills.io/specification). */
const NAME_MAX = 64;
const DESCRIPTION_MAX = 1024;
const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
// Invisible / bidi control characters used in Trojan-Source style attacks.
const HIDDEN_UNICODE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/u;
const RELATIVE_LINK = /\]\((?!https?:\/\/|#|mailto:)([^)]+)\)/gu;

function makeFinding(
  skill: Skill,
  ruleId: string,
  severity: Finding["severity"],
  message: string,
  line: number | undefined,
  remediation: string,
): Finding {
  return {
    engine: ENGINE,
    engineVersion: VERSION,
    ruleId,
    severity,
    message,
    target: skill.name,
    location: line !== undefined ? { file: skill.path, line } : { file: skill.path },
    remediation,
  };
}

/** Injected at build-time via index.ts; kept here to stamp findings. */
let VERSION = "0.1.0";
export function setEngineVersion(version: string): void {
  VERSION = version;
}

function lintName(skill: Skill, findings: Finding[]): void {
  const name = skill.frontmatter?.name;
  if (name === undefined) {
    findings.push(
      makeFinding(
        skill,
        "SQ010",
        "error",
        "Frontmatter is missing the required 'name' field.",
        undefined,
        "Add a 'name:' field matching the skill's directory name.",
      ),
    );
    return;
  }

  if (name.length > NAME_MAX) {
    findings.push(
      makeFinding(
        skill,
        "SQ011",
        "error",
        `Skill name is ${String(name.length)} characters; the maximum is ${String(NAME_MAX)}.`,
        undefined,
        "Shorten the name to 64 characters or fewer.",
      ),
    );
  }

  if (!NAME_PATTERN.test(name)) {
    findings.push(
      makeFinding(
        skill,
        "SQ012",
        "error",
        `Skill name '${name}' must be lowercase alphanumeric with single hyphens, not starting or ending with a hyphen.`,
        undefined,
        "Use only a-z, 0-9 and single hyphens, e.g. 'pdf-processing'.",
      ),
    );
  }

  const dirName = basename(dirname(skill.path));
  // A root-level SKILL.md (sourceRoot ".") has no dedicated skill directory.
  if (skill.sourceRoot !== "." && name !== dirName) {
    findings.push(
      makeFinding(
        skill,
        "SQ013",
        "error",
        `Skill name '${name}' does not match its directory name '${dirName}'.`,
        undefined,
        `Rename the directory to '${name}' or the 'name:' field to '${dirName}'.`,
      ),
    );
  }
}

function lintDescription(skill: Skill, findings: Finding[]): void {
  const description = skill.frontmatter?.description;
  if (description === undefined || description.trim().length === 0) {
    findings.push(
      makeFinding(
        skill,
        "SQ020",
        "error",
        "Frontmatter is missing a non-empty required 'description' field.",
        undefined,
        "Describe what the skill does and when to use it, with trigger keywords.",
      ),
    );
    return;
  }

  if (description.length > DESCRIPTION_MAX) {
    findings.push(
      makeFinding(
        skill,
        "SQ021",
        "error",
        `Description is ${String(description.length)} characters; the maximum is ${String(DESCRIPTION_MAX)}.`,
        undefined,
        "Trim the description to 1024 characters or fewer.",
      ),
    );
  }

  if (description.length < 40) {
    findings.push(
      makeFinding(
        skill,
        "SQ022",
        "warning",
        "Description is very short, which weakens trigger routing.",
        undefined,
        "Add what the skill does and when to use it, including concrete keywords.",
      ),
    );
  }
}

function lintHiddenUnicode(skill: Skill, findings: Finding[]): void {
  const content = readFileSafe(skill.path);
  if (content === undefined) {
    return;
  }
  const lines = content.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (HIDDEN_UNICODE.test(line)) {
      findings.push(
        makeFinding(
          skill,
          "SQ030",
          "error",
          "Line contains hidden or bidirectional Unicode control characters.",
          index + 1,
          "Remove invisible characters; they can conceal instructions from reviewers.",
        ),
      );
    }
  });
}

function lintBrokenReferences(skill: Skill, findings: Finding[]): void {
  const content = readFileSafe(skill.path);
  if (content === undefined) {
    return;
  }
  const skillDir = dirname(skill.path);
  const bodyStartLine = parseSkillFile(content).bodyStartLine;
  const bodyLines = skill.body.split(/\r?\n/);

  bodyLines.forEach((line, index) => {
    for (const match of line.matchAll(RELATIVE_LINK)) {
      const ref = match[1];
      if (ref === undefined) {
        continue;
      }
      const cleaned = ref.split("#")[0]?.trim();
      if (cleaned === undefined || cleaned.length === 0) {
        continue;
      }
      if (!existsSync(join(skillDir, cleaned))) {
        findings.push(
          makeFinding(
            skill,
            "SQ040",
            "warning",
            `Referenced file '${cleaned}' does not exist in the skill directory.`,
            bodyStartLine + index,
            "Fix the relative path or add the missing file.",
          ),
        );
      }
    }
  });
}

function lintTokenBudget(
  skill: Skill,
  config: ResolvedConfig,
  findings: Finding[],
): void {
  if (skill.tokens > config.maxTokensPerSkill) {
    findings.push(
      makeFinding(
        skill,
        "SQ050",
        "warning",
        `Skill is ~${String(skill.tokens)} tokens, over the per-skill budget of ${String(config.maxTokensPerSkill)}.`,
        undefined,
        "Move detail into references/ files that load on demand.",
      ),
    );
  }
}

function readFileSafe(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** Re-runs the structural parse to surface frontmatter/structure errors. */
function lintStructure(skill: Skill, findings: Finding[]): void {
  const content = readFileSafe(skill.path);
  if (content === undefined) {
    return;
  }
  for (const error of parseSkillFile(content).errors) {
    findings.push(
      makeFinding(
        skill,
        error.ruleId,
        "error",
        error.message,
        error.line,
        "Fix the frontmatter block so it parses as a YAML mapping.",
      ),
    );
  }
}

function lintDuplicateNames(workspace: Workspace, findings: Finding[]): void {
  const byName = new Map<string, Skill[]>();
  for (const skill of workspace.skills) {
    const bucket = byName.get(skill.name) ?? [];
    bucket.push(skill);
    byName.set(skill.name, bucket);
  }

  for (const [name, bucket] of byName) {
    if (bucket.length > 1) {
      for (const skill of bucket) {
        findings.push(
          makeFinding(
            skill,
            "SQ060",
            "error",
            `Duplicate skill name '${name}' found in ${String(bucket.length)} locations; agents cannot disambiguate them.`,
            undefined,
            "Give each skill a unique name across all agent directories.",
          ),
        );
      }
    }
  }
}

function lintTotalBudget(
  workspace: Workspace,
  config: ResolvedConfig,
  findings: Finding[],
): void {
  const total = workspace.skills.reduce((sum, s) => sum + s.tokens, 0);
  if (total > config.maxTotalSkillTokens) {
    findings.push({
      engine: ENGINE,
      engineVersion: VERSION,
      ruleId: "SQ051",
      severity: "warning",
      message: `Installed skills total ~${String(total)} tokens, over the workspace budget of ${String(config.maxTotalSkillTokens)}.`,
      remediation: "Remove unused skills or trim large ones.",
    });
  }
}

/** Runs every native lint rule over a workspace and returns sorted findings. */
export function lintWorkspace(
  workspace: Workspace,
  config: ResolvedConfig,
): Finding[] {
  const findings: Finding[] = [];

  for (const skill of workspace.skills) {
    lintStructure(skill, findings);
    lintName(skill, findings);
    lintDescription(skill, findings);
    lintHiddenUnicode(skill, findings);
    lintBrokenReferences(skill, findings);
    lintTokenBudget(skill, config, findings);
  }

  lintDuplicateNames(workspace, findings);
  lintTotalBudget(workspace, config, findings);

  return findings;
}
