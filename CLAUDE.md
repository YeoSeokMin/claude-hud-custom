# CLAUDE.md

This file provides guidance to Claude Code when working with this repository.

## Project Overview

Claude HUD is a Claude Code plugin that displays a real-time multi-line statusline. It shows context health, tool activity, agent status, and todo progress.

## Build Commands

```bash
npm ci               # Install dependencies
npm run build        # Build TypeScript to dist/

# Test with sample stdin data
echo '{"model":{"display_name":"Opus"},"context_window":{"current_usage":{"input_tokens":45000},"context_window_size":200000}}' | node dist/index.js
```

## Architecture

### Data Flow

```
Claude Code → stdin JSON → parse → render lines → stdout → Claude Code displays
           ↘ transcript_path → parse JSONL → tools/agents/todos
```

**Key insight**: The statusline is invoked every ~300ms by Claude Code. Each invocation:
1. Receives JSON via stdin (model, context, tokens - native accurate data)
2. Parses the transcript JSONL file for tools, agents, and todos
3. Renders multi-line output to stdout
4. Claude Code displays all lines

### Data Sources

**Native from stdin JSON** (accurate, no estimation):
- `model.display_name` - Current model
- `effort.level` - Reasoning effort (`low`/`medium`/`high`/`xhigh`/`max`), absent on models without it
- `thinking.enabled`, `fast_mode` - Model behaviour toggles
- `context_window.total_input_tokens` - Token total the percentage is derived from
- `context_window.current_usage` - Token counts (fallback when the total is absent)
- `context_window.context_window_size` - Max context
- `context_window.used_percentage` - Native context percentage
- `rate_limits.five_hour` / `rate_limits.seven_day` - `used_percentage` + `resets_at`
  (Unix seconds). Present since Claude Code 2.1.x
- `transcript_path` - Path to session transcript

**From transcript JSONL parsing**:
- `tool_use` blocks → tool name, input, start time
- `tool_result` blocks → completion, duration
- Running tools = `tool_use` without matching `tool_result`
- `TodoWrite` calls → todo list
- `Task` calls → agent info

**From config files**:
- MCP count from `~/.claude/settings.json` (mcpServers)
- Hooks count from `~/.claude/settings.json` (hooks)
- Rules count from CLAUDE.md files

**Usage limits** (when `display.showUsage` enabled) - native first:
1. `stdin.rate_limits` (Claude Code 2.1.x+) - preferred. No network call, no cache,
   no lock file, and therefore no 429 rate-limit storms. `usage-api.ts:getUsageFromStdin`
2. `~/.claude/.credentials.json` → `claudeAiOauth.subscriptionType` for the plan name
   (Pro/Max/Team), which the native payload does not carry. Local read, no network
3. `api.anthropic.com/api/oauth/usage` - legacy fallback only for Claude Code versions
   that don't send `rate_limits`. Needs `claudeAiOauth.accessToken`; file-cached
   (3min success / 2min failure / 10min after a 429) and guarded by a fetch lock so
   multiple Claude Code instances don't stampede the API

Note: the plan name (`Max`/`Pro`) is the *subscription tier*. It is constant by design
and is not a model-performance indicator - that's `effort.level`.

### File Structure

```
src/
├── index.ts           # Entry point
├── stdin.ts           # Parse Claude's JSON input
├── transcript.ts      # Parse transcript JSONL
├── config-reader.ts   # Read MCP/rules configs
├── config.ts          # Load/validate user config
├── git.ts             # Git status (branch, dirty, ahead/behind)
├── usage-api.ts       # Fetch usage from Anthropic API
├── types.ts           # TypeScript interfaces
└── render/
    ├── index.ts          # Main render coordinator
    ├── session-line.ts   # Header block: model/effort/plan + 컨텍스트/5시간/주간
    ├── project-line.ts   # Git + MCP + todos (one combined line)
    ├── tools-line.ts     # Tool activity
    ├── agents-line.ts    # Agent status
    └── colors.ts         # ANSI color helpers
```

### Output Format

```
[Opus 5 (1M context) | xhigh] MAX5 my-project
컨텍스트   9% █░░░░░░░░░ 85k/1.0M 12분
5시간      3% ░░░░░░░░░░ 4시간 46분
주간      25% ███░░░░░░░ 1일 7시간 56분
git:(main*) ~3 | MCP: github | > 할일 2/5
◐ Edit: auth.ts | ✓ Read ×3 | ✓ Grep ×2
◐ explore [haiku]: Finding auth code (2m 15s)
```

Header block (always shown):
- Model + reasoning effort in the bracket, plan badge in green outside it,
  then the project name. `⚡` marks fast mode, `사고끔` marks thinking disabled
- 컨텍스트 (red bar), then 5시간 (green) / 주간 (blue) when usage data exists

Activity lines are conditional: project line when git/MCP/todos exist, tools when
tools were used, agents only while agents are active.

Alignment note: `render()` replaces every space with NBSP (` `) before
printing, because Claude Code collapses runs of plain spaces and would otherwise
break the vertical column alignment.

### Context Thresholds

| Threshold | Color | Action |
|-----------|-------|--------|
| <70% | Green | Normal |
| 70-85% | Yellow | Warning |
| >85% | Red | Show token breakdown |

## Plugin Configuration

The plugin manifest is in `.claude-plugin/plugin.json` (metadata only - name, description, version, author).

**StatusLine configuration** must be added to the user's `~/.claude/settings.json` via `/claude-hud:setup`.

The setup command adds an auto-updating command that finds the latest installed version at runtime.

Note: `statusLine` is NOT a valid plugin.json field. It must be configured in settings.json after plugin installation. Updates are automatic - no need to re-run setup.

## Dependencies

- **Runtime**: Node.js 18+ or Bun
- **Build**: TypeScript 5, ES2022 target, NodeNext modules
