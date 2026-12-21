import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse as parseToml } from "smol-toml";
import { z } from "zod";

export const DEFAULT_SKILL_PATHS = [
  ".agents/skills",
  ".claude/skills",
  ".cursor/rules",
  ".github/skills",
] as const;

export const DEFAULT_MCP_CONFIGS = ["mcp.json", ".mcp.json"] as const;

const ConfigSchema = z.object({
  workspace: z
    .object({
      skill_paths: z.array(z.string()).optional(),
      mcp_configs: z.array(z.string()).optional(),
      include_global: z.boolean().optional(),
    })
    .optional(),
  budget: z
    .object({
      max_tokens_per_skill: z.number().int().positive().optional(),
      max_total_skill_tokens: z.number().int().positive().optional(),
    })
    .optional(),
  collision: z
    .object({
      threshold: z.number().min(0).max(1).optional(),
    })
    .optional(),
});

export interface ResolvedConfig {
  skillPaths: string[];
  mcpConfigs: string[];
  includeGlobal: boolean;
  maxTokensPerSkill: number;
  maxTotalSkillTokens: number;
  collisionThreshold: number;
}

export const DEFAULT_CONFIG: ResolvedConfig = {
  skillPaths: [...DEFAULT_SKILL_PATHS],
  mcpConfigs: [...DEFAULT_MCP_CONFIGS],
  includeGlobal: false,
  maxTokensPerSkill: 1500,
  maxTotalSkillTokens: 12000,
  collisionThreshold: 0.35,
};

export const CONFIG_FILENAME = "skillquorum.toml";

/**
 * Loads skillquorum.toml from the workspace root, falling back to defaults for
 * any unset field. A missing config file is not an error. A malformed one is,
 * because a typo should fail loudly rather than silently weaken the gate.
 */
export async function loadConfig(root: string): Promise<ResolvedConfig> {
  let text: string;
  try {
    text = await readFile(join(root, CONFIG_FILENAME), "utf8");
  } catch {
    return { ...DEFAULT_CONFIG };
  }

  const raw: unknown = parseToml(text);
  const parsed = ConfigSchema.parse(raw);

  return {
    skillPaths: parsed.workspace?.skill_paths ?? DEFAULT_CONFIG.skillPaths,
    mcpConfigs: parsed.workspace?.mcp_configs ?? DEFAULT_CONFIG.mcpConfigs,
    includeGlobal:
      parsed.workspace?.include_global ?? DEFAULT_CONFIG.includeGlobal,
    maxTokensPerSkill:
      parsed.budget?.max_tokens_per_skill ?? DEFAULT_CONFIG.maxTokensPerSkill,
    maxTotalSkillTokens:
      parsed.budget?.max_total_skill_tokens ??
      DEFAULT_CONFIG.maxTotalSkillTokens,
    collisionThreshold:
      parsed.collision?.threshold ?? DEFAULT_CONFIG.collisionThreshold,
  };
}
