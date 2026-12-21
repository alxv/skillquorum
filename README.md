# SkillQuorum

**One gate for Agent Skills and MCP servers.** SkillQuorum discovers every skill and MCP server in a repository, lints them against the [Agent Skills specification](https://agentskills.io/specification), measures their token cost, and scans the installed roster for trigger collisions — fully offline, with no API keys.

This is the **v0.1 offline core**. Planned next: adapters for existing security scanners and MCP testers, an MCP `2026-07-28` readiness report, and a consensus verdict that reconciles scanners that disagree. None of these exist yet.

> SkillQuorum orchestrates and complements existing engines (Snyk Agent Scan, Cisco skill-scanner, mcp-assert, airlock, …). It does not re-implement their detection logic. The collision scan is a deterministic **lexical proxy** for agent routing, not a model-based guarantee.

## Install

```bash
npx skillquorum test
```

Or add it as a dev dependency:

```bash
npm install -D skillquorum
```

## Usage

```bash
skillquorum test [path]        # lint + token budget + collision scan, gates CI
skillquorum inventory [path]   # list skills, MCP servers, and total token cost
```

### Options

| Flag | Values | Default | Meaning |
|---|---|---|---|
| `--format` | `text`, `json`, `sarif` | `text` | Output format |
| `--output` | file path | stdout | Write the report to a file |
| `--fail-on` | `error`, `warning` | `error` | Severity that makes the run fail |
| `-h`, `--help` | | | Show help |
| `-v`, `--version` | | | Show version |

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Passed (no findings at or above `--fail-on`) |
| `1` | Findings at or above `--fail-on` |
| `2` | Config or usage error |

## What it checks

### Discovery (`SQ001`–`SQ003`)
Finds `SKILL.md` files under `.agents/skills`, `.claude/skills`, `.cursor/rules`, `.github/skills`, and the repo root, plus MCP servers in `mcp.json` / `.mcp.json`. Reports malformed or missing frontmatter.

### Spec lint (`SQ010`–`SQ060`)
| Rule | Severity | Checks |
|---|---|---|
| `SQ010` | error | Missing `name` |
| `SQ011` | error | Name longer than 64 chars |
| `SQ012` | error | Name not lowercase-alphanumeric-with-hyphens |
| `SQ013` | error | Name does not match directory |
| `SQ020` | error | Missing/empty `description` |
| `SQ021` | error | Description longer than 1024 chars |
| `SQ022` | warning | Description very short (weak routing) |
| `SQ030` | error | Hidden/bidirectional Unicode (Trojan-Source) |
| `SQ040` | warning | Broken relative file reference |
| `SQ050` | warning | Over per-skill token budget |
| `SQ051` | warning | Over total workspace token budget |
| `SQ060` | error | Duplicate skill name across directories |

### Collision scan
Pairwise lexical overlap across the installed roster. Reports two numbers per colliding pair:
- **similarity** — idf-weighted cosine over descriptions (roster-relative; used for the threshold gate).
- **worst-victim** — the largest share of either skill's own trigger terms claimed by the other. This is computed per-pair and is **invariant to roster size**, so a skill that fully shadows one victim is still caught in a large roster.

## Configuration

Optional `skillquorum.toml` in the repo root (all fields have defaults):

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

## CI

```yaml
name: SkillQuorum
on: [push, pull_request]
jobs:
  skillquorum:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx skillquorum test --format sarif --output skillquorum.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: skillquorum.sarif
```

## Development

```bash
npm install
npm run typecheck
npm test
npm run lint
npm run build
```

## License

MIT
