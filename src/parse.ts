import { parse as parseYaml } from "yaml";
import {
  PartialSkillFrontmatterSchema,
  type PartialSkillFrontmatter,
} from "./types.js";

export interface ParsedSkillFile {
  /** Raw frontmatter object as parsed from YAML, before schema validation. */
  rawFrontmatter: Record<string, unknown> | undefined;
  /** Frontmatter fields that match the Agent Skills spec, when valid. */
  frontmatter: PartialSkillFrontmatter | undefined;
  /** The Markdown body following the frontmatter block. */
  body: string;
  /** 1-based line where the body begins, for accurate diagnostics. */
  bodyStartLine: number;
  /** Non-fatal problems encountered while parsing (malformed YAML, etc.). */
  errors: ParseError[];
}

export interface ParseError {
  ruleId: string;
  message: string;
  line?: number;
}

const FRONTMATTER_DELIMITER = /^---\s*$/;

/**
 * Splits a SKILL.md into frontmatter and body. Tolerates a missing frontmatter
 * block (reported as an error) rather than throwing, so a single malformed file
 * never aborts a whole-workspace scan.
 */
export function parseSkillFile(content: string): ParsedSkillFile {
  const errors: ParseError[] = [];
  const lines = content.split(/\r?\n/);

  if (lines[0] === undefined || !FRONTMATTER_DELIMITER.test(lines[0])) {
    return {
      rawFrontmatter: undefined,
      frontmatter: undefined,
      body: content,
      bodyStartLine: 1,
      errors: [
        {
          ruleId: "SQ001",
          message: "Missing YAML frontmatter block (expected '---' on line 1).",
          line: 1,
        },
      ],
    };
  }

  let closingIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line !== undefined && FRONTMATTER_DELIMITER.test(line)) {
      closingIndex = i;
      break;
    }
  }

  if (closingIndex === -1) {
    return {
      rawFrontmatter: undefined,
      frontmatter: undefined,
      body: "",
      bodyStartLine: 1,
      errors: [
        {
          ruleId: "SQ002",
          message: "Frontmatter block opened with '---' but never closed.",
          line: 1,
        },
      ],
    };
  }

  const frontmatterText = lines.slice(1, closingIndex).join("\n");
  const body = lines.slice(closingIndex + 1).join("\n");
  const bodyStartLine = closingIndex + 2;

  let rawFrontmatter: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = parseYaml(frontmatterText);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      rawFrontmatter = parsed as Record<string, unknown>;
    } else {
      errors.push({
        ruleId: "SQ003",
        message: "Frontmatter is not a YAML mapping of fields.",
        line: 2,
      });
    }
  } catch (cause) {
    errors.push({
      ruleId: "SQ003",
      message: `Frontmatter is not valid YAML: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
      line: 2,
    });
  }

  let frontmatter: PartialSkillFrontmatter | undefined;
  if (rawFrontmatter !== undefined) {
    const result = PartialSkillFrontmatterSchema.safeParse(rawFrontmatter);
    if (result.success) {
      frontmatter = result.data;
    }
  }

  return { rawFrontmatter, frontmatter, body, bodyStartLine, errors };
}
