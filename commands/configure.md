---
description: Configure HUD display options (display elements, git style, context percent)
allowed-tools: Read, Write, AskUserQuestion
---

# Configure Claude HUD

**FIRST**: Use the Read tool to load `~/.claude/plugins/claude-hud/config.json` if it exists.

Store current values and note whether config exists (determines which flow to use).

## Fixed Layout

This build renders one layout - a header block plus conditional activity lines:

```
[Opus 5 (1M context) | xhigh] MAX5 my-project
컨텍스트   9% █░░░░░░░░░ 85k/1.0M 12분
5시간      3% ░░░░░░░░░░ 4시간 46분
주간      25% ███░░░░░░░ 1일 7시간 56분
git:(main*) ~3 | MCP: github | > 할일 2/5
◐ Edit: auth.ts | ✓ Read ×3
◐ explore [haiku]: Finding auth code (2m 15s)
```

There is no layout switch. `MAX5` is the subscription plan (Max 5x) and `xhigh`
is the reasoning effort - the plan is constant, the effort is what tracks model
performance.

---

## Two Flows Based on Config State

### Flow A: New User (no config)
Questions: **Preset → Turn Off → Turn On**

### Flow B: Update Config (config exists)
Questions: **Turn Off → Turn On → Git Style** (3 questions max)

---

## Flow A: New User (3 Questions)

### Q1: Preset
- header: "Preset"
- question: "Choose a starting configuration:"
- multiSelect: false
- options:
  - "Full" - Everything enabled (Recommended)
  - "Essential" - Activity + git, no usage limits
  - "Minimal" - Core only (model, context bar)

### Q2: Turn Off (based on chosen preset)
- header: "Turn Off"
- question: "Disable any of these? (enabled by your preset)"
- multiSelect: true
- options: **ONLY items that are ON in the chosen preset** (max 4)
  - "Tools activity" - ◐ Edit: file.ts | ✓ Read ×3
  - "Agents status" - ◐ explore [haiku]: Finding code
  - "Todo progress" - > 할일 2/5
  - "Git status" - git:(main*) branch indicator
  - "Reasoning effort" - the `| xhigh` segment in the model bracket
  - "Token breakdown" - (입력: 45k, 캐시: 12k) at 85%+
  - "Usage limits" - MAX5 badge plus the 5시간/주간 lines
  - "Session duration" - 12분 on the context line

### Q3: Turn On (based on chosen preset)
- header: "Turn On"
- question: "Enable any of these? (disabled by your preset)"
- multiSelect: true
- options: **ONLY items that are OFF in the chosen preset** (max 4)
  - (same list as above, filtered to OFF items)

**Note:** If preset has all items ON (Full), Q3 shows "Nothing to enable - Full preset has everything!"
If preset has all items OFF (Minimal), Q2 shows "Nothing to disable - Minimal preset is already minimal!"

---

## Flow B: Update Config (3 Questions)

### Q1: Turn Off
- header: "Turn Off"
- question: "What do you want to DISABLE? (currently enabled)"
- multiSelect: true
- options: **ONLY items currently ON** (max 4, prioritize Activity first)

### Q2: Turn On
- header: "Turn On"
- question: "What do you want to ENABLE? (currently disabled)"
- multiSelect: true
- options: **ONLY items currently OFF** (max 4)

### Q3: Git Style (only if Git is currently enabled)
- header: "Git Style"
- question: "How much git info to show?"
- multiSelect: false
- options:
  - "Branch only" - git:(main)
  - "Branch + dirty" - git:(main*) shows uncommitted changes
  - "Full details" - git:(main* ^2 v1) includes ahead/behind
  - "Everything" - git:(main*) ^2 v1 +1 ~2 ?3 including file stats

**Skip Q3 if Git is OFF.**

---

## Preset Definitions

**Full** (everything ON):
- Activity: Tools ON, Agents ON, Todos ON
- Info: Effort ON, Tokens ON, Usage ON, Duration ON
- Git: ON (dirty + ahead/behind + file stats)

**Essential** (activity + git):
- Activity: Tools ON, Agents ON, Todos ON
- Info: Effort ON, Tokens OFF, Usage OFF, Duration ON
- Git: ON (dirty only)

**Minimal** (core only):
- Activity: Tools OFF, Agents OFF, Todos OFF
- Info: Effort OFF, Tokens OFF, Usage OFF, Duration OFF
- Git: OFF

---

## Git Style Mapping

| Option | Config |
|--------|--------|
| Branch only | `gitStatus: { enabled: true, showDirty: false, showAheadBehind: false, showFileStats: false }` |
| Branch + dirty | `gitStatus: { enabled: true, showDirty: true, showAheadBehind: false, showFileStats: false }` |
| Full details | `gitStatus: { enabled: true, showDirty: true, showAheadBehind: true, showFileStats: false }` |
| Everything | `gitStatus: { enabled: true, showDirty: true, showAheadBehind: true, showFileStats: true }` |

---

## Element Mapping

| Element | Config Key |
|---------|------------|
| Tools activity | `display.showTools` |
| Agents status | `display.showAgents` |
| Todo progress | `display.showTodos` |
| Git status | `gitStatus.enabled` |
| Reasoning effort | `display.showEffort` |
| Token breakdown | `display.showTokenBreakdown` |
| Usage limits | `display.showUsage` |
| Session duration | `display.showDuration` |
| Model bracket | `display.showModel` |
| Context bar | `display.showContextBar` |

**Advanced (not in the question flow, preserve on write):**
- `display.autocompactBuffer` - `"disabled"` shows the raw context percent instead
  of the autocompact-adjusted one
- `showSeparators` - draws a separator between the header block and activity lines

---

## Processing Logic

### For New Users (Flow A):
1. Apply chosen preset as base
2. Apply Turn Off selections (set those items to OFF)
3. Apply Turn On selections (set those items to ON)

### For Returning Users (Flow B):
1. Start from current config
2. Apply Turn Off selections
3. Apply Turn On selections
4. Apply Git Style selection (if shown)

---

## Before Writing - Validate & Preview

**GUARDS - Do NOT write config if:**
- User cancels (Esc) → say "Configuration cancelled."
- No changes from current config → say "No changes needed - config unchanged."

**Show preview before saving:**

1. **Summary of changes:**
```
Git style: Branch + dirty → Everything
Changes:
  - Usage limits: OFF → ON
  - Session duration: ON → OFF
```

2. **Preview of HUD:**
```
[Opus 5 (1M context) | xhigh] MAX5 my-project
컨텍스트   9% █░░░░░░░░░ 85k/1.0M
5시간      3% ░░░░░░░░░░ 4시간 46분
주간      25% ███░░░░░░░ 1일 7시간 56분
git:(main*) ~3
◐ Edit: file.ts | ✓ Read ×3
```

3. **Confirm**: "Save these changes?"

---

## Write Configuration

Write to `~/.claude/plugins/claude-hud/config.json`.

Merge with existing config, preserving the advanced keys listed above. Unknown
keys are ignored on load, so stale options from older versions (`lineLayout`,
`pathLevels`, `usageBarEnabled`, `showConfigCounts`, `usageThreshold`,
`environmentThreshold`) are harmless but should be dropped when rewriting.

**Migration note**: Old configs with `layout: "separators"` are migrated to
`showSeparators: true` on load.

---

## After Writing

Say: "Configuration saved! The HUD will reflect your changes immediately."
