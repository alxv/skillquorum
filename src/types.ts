import { z } from "zod";

/**
 * The normalized finding schema is versioned so downstream CI integrations do
 * not silently break between SkillQuorum releases. Bumped to 0.2.0 when the
 * MCP readiness section was added to the report.
 */
export const SCHEMA_VERSION = "0.2.0" as const;

export const SeveritySchema = z.enum(["error", "warning", "info"]);
export type Severity = z.infer<typeof SeveritySchema>;

/** Ordered worst-to-least so severity comparisons are a simple index lookup. */
export const SEVERITY_ORDER: readonly Severity[] = ["error", "warning", "info"];

export function isAtLeastAsSevere(a: Severity, b: Severity): boolean {
  return SEVERITY_ORDER.indexOf(a) <= SEVERITY_ORDER.indexOf(b);
}

export const SourceLocationSchema = z.object({
  file: z.string(),
  line: z.number().int().positive().optional(),
  column: z.number().int().positive().optional(),
});
export type SourceLocation = z.infer<typeof SourceLocationSchema>;

export const FindingSchema = z.object({
  /** Which engine produced this finding. The native layer uses "skillquorum". */
  engine: z.string(),
  engineVersion: z.string(),
  ruleId: z.string(),
  severity: SeveritySchema,
  message: z.string(),
  /** The skill name or MCP server id this finding is about, when applicable. */
  target: z.string().optional(),
  location: SourceLocationSchema.optional(),
  /** A concrete, actionable remediation hint. */
  remediation: z.string().optional(),
});
export type Finding = z.infer<typeof FindingSchema>;

export const SkillFrontmatterSchema = z.object({
  name: z.string(),
  description: z.string(),
  license: z.string().optional(),
  compatibility: z.string().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  "allowed-tools": z.string().optional(),
});
export type SkillFrontmatter = z.infer<typeof SkillFrontmatterSchema>;

/** Frontmatter where every field may be absent (a partially valid SKILL.md). */
export const PartialSkillFrontmatterSchema = SkillFrontmatterSchema.partial();
export type PartialSkillFrontmatter = z.infer<
  typeof PartialSkillFrontmatterSchema
>;

export const SkillSchema = z.object({
  /** Declared name from frontmatter, or the directory name when unparseable. */
  name: z.string(),
  /** Absolute path to the SKILL.md file. */
  path: z.string(),
  /** The agent directory this skill was discovered under, e.g. ".claude/skills". */
  sourceRoot: z.string(),
  frontmatter: PartialSkillFrontmatterSchema.optional(),
  rawFrontmatter: z.record(z.string(), z.unknown()).optional(),
  body: z.string(),
  /** Estimated token cost of the full SKILL.md (frontmatter + body). */
  tokens: z.number().int().nonnegative(),
});
export type Skill = z.infer<typeof SkillSchema>;

export const McpServerSchema = z.object({
  id: z.string(),
  /** Absolute path to the mcp config file this server was declared in. */
  configPath: z.string(),
  command: z.string().optional(),
  url: z.string().optional(),
  transport: z.enum(["stdio", "http", "sse", "unknown"]),
});
export type McpServer = z.infer<typeof McpServerSchema>;

export const WorkspaceSchema = z.object({
  root: z.string(),
  skills: z.array(SkillSchema),
  mcpServers: z.array(McpServerSchema),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

export const CollisionPairSchema = z.object({
  a: z.string(),
  b: z.string(),
  /** Symmetric lexical similarity in [0, 1]. */
  similarity: z.number().min(0).max(1),
  /**
   * Roster-size-invariant worst-victim score: the largest share of either
   * skill's own trigger terms claimed by the other.
   */
  worstVictim: z.number().min(0).max(1),
  sharedTerms: z.array(z.string()),
});
export type CollisionPair = z.infer<typeof CollisionPairSchema>;

export const McpReadinessVerdictSchema = z.enum([
  "ready",
  "not-ready",
  "partial",
  "not-applicable",
]);
export type McpReadinessVerdict = z.infer<typeof McpReadinessVerdictSchema>;

export const McpReadinessSchema = z.object({
  /** Whether the repository appears to contain MCP server source at all. */
  detected: z.boolean(),
  verdict: McpReadinessVerdictSchema,
  /** The spec revision this readiness check targets. */
  targetSpec: z.literal("2026-07-28"),
  /** Count of references to removed/replaced methods or headers. */
  removedSignalCount: z.number().int().nonnegative(),
  /** Count of references to features the new spec requires or introduces. */
  modernSignalCount: z.number().int().nonnegative(),
  /** A one-line, human-readable explanation of the verdict. */
  summary: z.string(),
});
export type McpReadiness = z.infer<typeof McpReadinessSchema>;

export const ReportSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  tool: z.object({
    name: z.literal("skillquorum"),
    version: z.string(),
  }),
  workspace: z.object({
    root: z.string(),
    skillCount: z.number().int().nonnegative(),
    mcpServerCount: z.number().int().nonnegative(),
    totalSkillTokens: z.number().int().nonnegative(),
  }),
  findings: z.array(FindingSchema),
  collisions: z.array(CollisionPairSchema),
  mcpReadiness: McpReadinessSchema,
  summary: z.object({
    errors: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative(),
    infos: z.number().int().nonnegative(),
  }),
});
export type Report = z.infer<typeof ReportSchema>;
