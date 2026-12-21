# SkillQuorum

[![npm version](https://img.shields.io/npm/v/skillquorum.svg)](https://www.npmjs.com/package/skillquorum)
[![CI](https://github.com/alxv/skillquorum/actions/workflows/skillquorum.yml/badge.svg)](https://github.com/alxv/skillquorum/actions/workflows/skillquorum.yml)
[![license](https://img.shields.io/npm/l/skillquorum.svg)](LICENSE)
[![node](https://img.shields.io/node/v/skillquorum.svg)](package.json)

**One offline check for the Agent Skills and MCP servers in your repo.**

SkillQuorum finds every `SKILL.md` and MCP server config in a repository, lints each skill against the [Agent Skills specification](https://agentskills.io/specification), estimates its token cost, and flags skills whose descriptions compete for the same triggers. It needs no network and no API keys, produces deterministic output, and emits SARIF for the GitHub Security tab.

```text
$ npx skillquorum test

SkillQuorum v0.2.0
Inventory   3 skills · 2 MCP servers · ~247 tokens
Lint        1 error(s), 1 warning(s)
  ERR  [SQ012] Bad_Name Skill name 'Bad_Name' must be lowercase alphanumeric with single hyphens, not starting or ending with a hyphen. .cursor/rules/Bad_Name/SKILL.md
  WARN [SQ040] Bad_Name Referenced file 'references/NOPE.md' does not exist in the skill directory. .cursor/rules/Bad_Name/SKILL.md:8
Collisions  1 pair(s)
  db-migrator ↔ postgres-tuning  worst-victim 0.61 · sim 0.42 shared: add, index, migration, postgr, postgresql, query
MCP 2026-07-28  no MCP server source detected
```

## Status: v0.1, offline core

| Area | Status |
|---|---|
| Skill discovery, spec lint, hidden-Unicode and broken-link checks | Available |
| Per-skill and workspace token budgets (estimated) | Available |
| Trigger-collision scan (lexical) | Available |
| JSON and SARIF 2.1.0 output, CI exit codes | Available |
| MCP server **discovery and inventory** | Available |
| MCP **`2026-07-28` readiness scan** (static, source-based) | Available |
| MCP server **live testing** (conformance, fuzzing over the wire) | Planned |
| Adapters for existing security scanners and sandboxes | Planned |
| Consensus verdict across scanners that disagree | Planned |

SkillQuorum is **not a security scanner**. It does not detect malicious skills, run skill scripts, or sandbox anything. For that, use a dedicated scanner such as [Snyk Agent Scan](https://github.com/snyk/agent-scan) or [Cisco skill-scanner](https://github.com/cisco-ai-defense/skill-scanner). Planned adapters will run those tools from SkillQuorum rather than re-implement them.

## Install

Requires Node.js 22.12 or newer.

```bash
npx skillquorum test            # run once, no install
npm install -D skillquorum      # or add to a project
```

## Usage

```bash
skillquorum test [path]         # lint + token budget + collision + MCP readiness; gates CI
skillquorum inventory [path]    # list skills, MCP servers, and total token cost
skillquorum mcp [path]          # focused MCP 2026-07-28 readiness report
```

`path` defaults to the current directory.

### Options

| Flag | Values | Default | Meaning |
|---|---|---|---|
| `--format` | `text`, `json`, `sarif` | `text` | Output format |
| `--output` | file path | stdout | Write the report to a file |
| `--fail-on` | `error`, `warning` | `error` | Lowest severity that fails the run |
| `-h`, `--help` | | | Show help |
| `-v`, `--version` | | | Show version |

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Passed (no findings at or above `--fail-on`) |
| `1` | Findings at or above `--fail-on` |
| `2` | Config or usage error (bad flag, malformed `skillquorum.toml`) |

Unknown flags and invalid values fail with exit code 2 instead of being ignored, so a typo in a workflow file can't quietly weaken the gate.

## What it checks

### Where it looks

`SKILL.md` files (recursively) under `.agents/skills`, `.claude/skills`, `.cursor/rules`, `.github/skills`, plus a `SKILL.md` at the repo root. MCP servers are read from `mcp.json` and `.mcp.json` (`mcpServers` or `servers` keys). Other file types, such as Cursor `.mdc` rules, are not scanned. Override the paths in `skillquorum.toml`.

### Rules

| Rule | Severity | Checks |
|---|---|---|
| `SQ001` | error | Missing YAML frontmatter block |
| `SQ002` | error | Frontmatter opened but never closed |
| `SQ003` | error | Frontmatter is not valid YAML or not a mapping |
| `SQ010` | error | Missing `name` |
| `SQ011` | error | Name longer than 64 characters |
| `SQ012` | error | Name is not lowercase alphanumeric with single hyphens |
| `SQ013` | error | Name does not match its directory |
| `SQ020` | error | Missing or empty `description` |
| `SQ021` | error | Description longer than 1024 characters |
| `SQ022` | warning | Description shorter than 40 characters (weak routing) |
| `SQ030` | error | Hidden or bidirectional Unicode control characters |
| `SQ040` | warning | Broken relative file reference |
| `SQ050` | warning | Skill over the per-skill token budget |
| `SQ051` | warning | Installed skills over the total token budget |
| `SQ060` | error | Duplicate skill name across directories |

Rules `SQ010`–`SQ021` follow the [Agent Skills specification](https://agentskills.io/specification). Because a single malformed file never aborts a scan, you get every finding in one run.

### Token estimates

Token counts are a deterministic approximation, not an exact count for any one model. Agents use different tokenizers, so no single number is correct for all of them. The estimate is stable across machines, which makes it safe for budget gates, but treat the absolute value as approximate.

### Collision scan

Compares skill **descriptions** pairwise and reports two numbers per colliding pair:

- **similarity**: TF-IDF cosine over descriptions. Relative to the current roster; it decides whether a pair clears `collision.threshold`.
- **worst-victim**: the largest share of either skill's own trigger terms that the other skill also carries. It is computed from the two skills alone, so it does not shrink as you install more skills.

This is a lexical proxy for how an agent routes prompts. A flagged pair is strong evidence that two descriptions compete for the same words. A clean result is **not** proof of clean routing: two skills that overlap in meaning but share no vocabulary will not be caught. Confirming real routing behavior requires running a live agent, which SkillQuorum does not do.

### MCP 2026-07-28 readiness

The [`2026-07-28` MCP revision](https://modelcontextprotocol.io/specification/2026-07-28/changelog) is the first that is not backwards compatible: it removed the `initialize` handshake, protocol sessions, `ping`, SSE resumability, and more, and made `server/discover` and `resultType` mandatory.

`skillquorum mcp` scans your repository's **source text** for references to the methods and headers the new spec removed or now requires, and returns a verdict:

| Verdict | Meaning |
|---|---|
| `ready` | Implements `server/discover` and `resultType`, with no references to removed features |
| `not-ready` | References one or more removed/replaced methods or headers |
| `partial` | No removed references, but `server/discover` and/or `resultType` were not found (likely still targets `2025-11-25`) |
| `not-applicable` | No MCP server source detected in the repo |

This is a **static heuristic**, not a conformance certificate. It reads source; it does not connect to a running server. A definitive check requires a live conformance test such as [mcp-assert](https://github.com/blackwell-systems/mcp-assert) or [mcp-tester](https://github.com/ar70n/mcp-tester). The verdict always says so.

MCP findings are reported as warnings/info, so `skillquorum test` does **not** fail on them by default; use `--fail-on warning` to gate on them, or `skillquorum mcp`, which exits non-zero on `not-ready`.

| Rule | Severity | Removed/required feature (SEP) |
|---|---|---|
| `MCP001` | warning | `Mcp-Session-Id` header — sessions removed (SEP-2567) |
| `MCP002` | warning | `notifications/initialized` handshake removed (SEP-2575) |
| `MCP003` | info | `ping` method removed (SEP-2575) |
| `MCP004` | warning | `logging/setLevel` removed (SEP-2575) |
| `MCP005` | warning | `notifications/roots/list_changed` removed (SEP-2575) |
| `MCP006` | warning | `resources/subscribe` / `unsubscribe` removed (SEP-2575) |
| `MCP007` | warning | `Last-Event-ID` / SSE resumability removed (SEP-2575) |
| `MCP008` | warning | `tasks/result` / `tasks/list` moved to extension (SEP-2663) |
| `MCP009` | warning | `roots/list` / `sampling/createMessage` / `elicitation/create` replaced by MRTR (SEP-2322) |
| `MCP010` | warning | `notifications/elicitation/complete` / `elicitationId` removed (SEP-2322) |
| `MCP020` | warning | `server/discover` not found — now required (SEP-2575) |
| `MCP021` | info | `resultType` not found — now required (SEP-2322) |

## Configuration

Optional `skillquorum.toml` in the directory you scan. Every field has a default:

```toml
[workspace]
skill_paths = [".agents/skills", ".claude/skills", ".cursor/rules", ".github/skills"]
mcp_configs = ["mcp.json", ".mcp.json"]

[budget]
max_tokens_per_skill = 1500
max_total_skill_tokens = 12000

[collision]
threshold = 0.35
```

A malformed or wrongly typed config file is an error (exit code 2), not silently ignored.

## GitHub Actions

Upload findings to the Security tab as code-scanning alerts:

```yaml
name: SkillQuorum
on: [push, pull_request]

permissions:
  contents: read
  security-events: write

jobs:
  skillquorum:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
      - run: npx skillquorum@0.2.0 test --format sarif --output skillquorum.sarif
      - uses: github/codeql-action/upload-sarif@v4
        if: always()
        with:
          sarif_file: skillquorum.sarif
```

Pin the version (`@0.1.0`) so a future release can't change your gate unexpectedly. SARIF upload needs code scanning enabled for the repository; check GitHub's current availability for private repositories.

## Programmatic use

```ts
import { run, renderSarif } from "skillquorum";

const { report } = await run({ root: "." });
console.log(report.summary, report.collisions);
```

The JSON and SARIF output carries a `schemaVersion` so integrations can detect format changes.

## Related tools

SkillQuorum covers the offline, repo-level checks. Other tools go deeper on specific jobs:

| Job | Tools |
|---|---|
| Security scanning of skills | [Snyk Agent Scan](https://github.com/snyk/agent-scan), [Cisco skill-scanner](https://github.com/cisco-ai-defense/skill-scanner) |
| Live routing probes | [google/skill-reach](https://github.com/google/skill-reach) |
| Behavioral sandboxing | [airlock](https://github.com/MuhammadBilal0021/airlock) |
| MCP server testing | [mcp-assert](https://github.com/blackwell-systems/mcp-assert), [mcp-tester](https://github.com/ar70n/mcp-tester) |
| Spec-parity linting | [skill-check](https://github.com/thedaviddias/skill-check) |

## Development

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

Issues and pull requests are welcome at [github.com/alxv/skillquorum](https://github.com/alxv/skillquorum/issues).

## License

[MIT](LICENSE)
