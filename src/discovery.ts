import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseSkillFile } from "./parse.js";
import { estimateTokens } from "./tokens.js";
import type { ResolvedConfig } from "./config.js";
import type { McpServer, Skill, Workspace } from "./types.js";

const SKILL_FILENAME = "SKILL.md";
const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "coverage"]);

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

/** Recursively collects every SKILL.md path under a directory. */
async function findSkillFiles(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const found: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) {
        continue;
      }
      found.push(...(await findSkillFiles(join(dir, entry.name))));
    } else if (entry.isFile() && entry.name === SKILL_FILENAME) {
      found.push(join(dir, entry.name));
    }
  }
  return found;
}

async function loadSkill(
  filePath: string,
  sourceRoot: string,
): Promise<Skill> {
  const content = await readFile(filePath, "utf8");
  const parsed = parseSkillFile(content);
  const dirName = basename(dirname(filePath));
  const name =
    typeof parsed.frontmatter?.name === "string" &&
    parsed.frontmatter.name.length > 0
      ? parsed.frontmatter.name
      : dirName;

  return {
    name,
    path: filePath,
    sourceRoot,
    ...(parsed.frontmatter !== undefined
      ? { frontmatter: parsed.frontmatter }
      : {}),
    ...(parsed.rawFrontmatter !== undefined
      ? { rawFrontmatter: parsed.rawFrontmatter }
      : {}),
    body: parsed.body,
    tokens: estimateTokens(content),
  };
}

interface RawMcpConfig {
  mcpServers?: Record<string, unknown>;
  servers?: Record<string, unknown>;
}

function classifyTransport(value: Record<string, unknown>): McpServer["transport"] {
  if (typeof value["command"] === "string") {
    return "stdio";
  }
  const type = value["type"];
  if (type === "http" || type === "streamable-http") {
    return "http";
  }
  if (type === "sse") {
    return "sse";
  }
  if (typeof value["url"] === "string") {
    return "http";
  }
  return "unknown";
}

async function loadMcpServers(configPath: string): Promise<McpServer[]> {
  let raw: RawMcpConfig;
  try {
    raw = JSON.parse(await readFile(configPath, "utf8")) as RawMcpConfig;
  } catch {
    return [];
  }

  const serverMap = raw.mcpServers ?? raw.servers;
  if (serverMap === undefined || typeof serverMap !== "object") {
    return [];
  }

  const servers: McpServer[] = [];
  for (const [id, value] of Object.entries(serverMap)) {
    if (value === null || typeof value !== "object") {
      continue;
    }
    const entry = value as Record<string, unknown>;
    servers.push({
      id,
      configPath,
      transport: classifyTransport(entry),
      ...(typeof entry["command"] === "string"
        ? { command: entry["command"] }
        : {}),
      ...(typeof entry["url"] === "string" ? { url: entry["url"] } : {}),
    });
  }
  return servers;
}

/**
 * Discovers every skill and MCP server in a workspace. Skill names are reported
 * relative to the workspace root in `sourceRoot` so the inventory shows which
 * agent directory each skill came from.
 */
export async function discoverWorkspace(
  rootInput: string,
  config: ResolvedConfig,
): Promise<Workspace> {
  const root = resolve(rootInput);
  const skills: Skill[] = [];

  for (const skillPath of config.skillPaths) {
    const absoluteRoot = join(root, skillPath);
    if (!(await pathExists(absoluteRoot))) {
      continue;
    }
    const files = await findSkillFiles(absoluteRoot);
    for (const file of files) {
      skills.push(await loadSkill(file, skillPath));
    }
  }

  // A root-level SKILL.md is part of the Agent Skills convention too.
  const rootSkill = join(root, SKILL_FILENAME);
  if (await pathExists(rootSkill)) {
    skills.push(await loadSkill(rootSkill, "."));
  }

  const mcpServers: McpServer[] = [];
  for (const configName of config.mcpConfigs) {
    const absolute = join(root, configName);
    if (await pathExists(absolute)) {
      mcpServers.push(...(await loadMcpServers(absolute)));
    }
  }

  skills.sort((a, b) => a.name.localeCompare(b.name));
  mcpServers.sort((a, b) => a.id.localeCompare(b.id));

  return { root, skills, mcpServers };
}

/** Workspace-relative display path for a discovered file. */
export function displayPath(root: string, filePath: string): string {
  return relative(root, filePath) || filePath;
}
