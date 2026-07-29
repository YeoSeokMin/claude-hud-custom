import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../dist/render/index.js';
import { renderSessionLine } from '../dist/render/session-line.js';
import { renderProjectLine } from '../dist/render/project-line.js';
import { renderToolsLine } from '../dist/render/tools-line.js';
import { renderAgentsLine } from '../dist/render/agents-line.js';
import { getContextColor } from '../dist/render/colors.js';

// Some indicators colour only the symbol (e.g. green('^') + count), so an ANSI
// reset lands between the symbol and its number. Strip colour before asserting.
function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return String(text).replace(/\x1b\[[0-9;]*m/g, '');
}

function baseContext() {
  return {
    stdin: {
      model: { display_name: 'Opus' },
      context_window: {
        context_window_size: 200000,
        current_usage: {
          input_tokens: 10000,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
        },
      },
    },
    transcript: { tools: [], agents: [], todos: [] },
    claudeMdCount: 0,
    rulesCount: 0,
    mcpCount: 0,
    mcpNames: [],
    hooksCount: 0,
    sessionDuration: '',
    gitStatus: null,
    usageData: null,
    config: {
      showSeparators: false,
      gitStatus: { enabled: true, showDirty: true, showAheadBehind: true, showFileStats: true },
      display: {
        showModel: true,
        showEffort: true,
        showContextBar: true,
        showDuration: true,
        showTokenBreakdown: true,
        showUsage: true,
        showTools: true,
        showAgents: true,
        showTodos: true,
        autocompactBuffer: 'enabled',
      },
    },
  };
}

// ============================================================================
// Line 1: model, effort, plan badge, flags, project
// ============================================================================

test('renderSessionLine shows the model in a bracket', () => {
  const line = renderSessionLine(baseContext());
  assert.ok(line.includes('[Opus]'));
});

test('renderSessionLine shows the reasoning effort next to the model', () => {
  const ctx = baseContext();
  ctx.stdin.effort = { level: 'xhigh' };
  const line = renderSessionLine(ctx);
  assert.ok(line.includes('[Opus | xhigh]'), `expected effort in bracket, got: ${line}`);
});

test('renderSessionLine omits effort when the model does not report one', () => {
  const line = renderSessionLine(baseContext());
  assert.ok(line.includes('[Opus]'), 'bracket should hold the model alone');
});

test('renderSessionLine hides effort when showEffort is false', () => {
  const ctx = baseContext();
  ctx.stdin.effort = { level: 'xhigh' };
  ctx.config.display.showEffort = false;
  const line = renderSessionLine(ctx);
  assert.ok(!line.includes('xhigh'));
});

test('renderSessionLine shows the plan badge outside the bracket with its tier', () => {
  const ctx = baseContext();
  ctx.stdin.effort = { level: 'xhigh' };
  ctx.usageData = {
    planName: 'Max',
    planTier: '5',
    fiveHour: 23,
    sevenDay: 45,
    fiveHourResetAt: null,
    sevenDayResetAt: null,
  };
  const line = renderSessionLine(ctx).split('\n')[0];
  assert.ok(line.includes('MAX5'), `expected MAX5 badge, got: ${line}`);
  assert.ok(!line.includes('[Opus | xhigh | MAX5]'), 'plan must sit outside the bracket');
});

test('renderSessionLine falls back to the bare plan name without a tier', () => {
  const ctx = baseContext();
  ctx.usageData = {
    planName: 'Pro',
    planTier: null,
    fiveHour: 10,
    sevenDay: 10,
    fiveHourResetAt: null,
    sevenDayResetAt: null,
  };
  assert.ok(renderSessionLine(ctx).includes('PRO'));
});

test('renderSessionLine marks fast mode and disabled thinking', () => {
  const ctx = baseContext();
  ctx.stdin.fast_mode = true;
  ctx.stdin.thinking = { enabled: false };
  const line = renderSessionLine(ctx);
  assert.ok(line.includes('⚡'), 'expected fast mode marker');
  assert.ok(line.includes('사고끔'), 'expected thinking-off marker');
});

test('renderSessionLine shows no flags in the default state', () => {
  const ctx = baseContext();
  ctx.stdin.thinking = { enabled: true };
  const line = renderSessionLine(ctx);
  assert.ok(!line.includes('⚡'));
  assert.ok(!line.includes('사고끔'));
});

test('renderSessionLine hides the model bracket when showModel is false', () => {
  const ctx = baseContext();
  ctx.config.display.showModel = false;
  const line = renderSessionLine(ctx);
  assert.ok(!line.includes('[Opus]'));
});

test('renderSessionLine displays project name from POSIX cwd', () => {
  const ctx = baseContext();
  ctx.stdin.cwd = '/Users/jarrod/my-project';
  const line = renderSessionLine(ctx);
  assert.ok(line.includes('my-project'));
  assert.ok(!line.includes('/Users/jarrod'));
});

test('renderSessionLine displays project name from Windows cwd', { skip: process.platform !== 'win32' }, () => {
  const ctx = baseContext();
  ctx.stdin.cwd = 'C:\\Users\\jarrod\\my-project';
  const line = renderSessionLine(ctx);
  assert.ok(line.includes('my-project'));
  assert.ok(!line.includes('C:\\'));
});

test('renderSessionLine handles root path and missing cwd gracefully', () => {
  const rootCtx = baseContext();
  rootCtx.stdin.cwd = '/';
  assert.ok(renderSessionLine(rootCtx).includes('[Opus]'));

  const noCwd = baseContext();
  noCwd.stdin.cwd = undefined;
  assert.ok(renderSessionLine(noCwd).includes('[Opus]'));
});

// ============================================================================
// Line 2: context
// ============================================================================

test('renderSessionLine renders the context line with tokens and duration', () => {
  const ctx = baseContext();
  ctx.sessionDuration = '1h 30m';
  const contextLine = renderSessionLine(ctx).split('\n')[1];
  assert.ok(contextLine.includes('컨텍스트'));
  assert.ok(contextLine.includes('10k/200k'), `expected token readout, got: ${contextLine}`);
  assert.ok(contextLine.includes('1시간 30분'), 'expected Korean duration');
});

test('renderSessionLine hides duration when showDuration is false', () => {
  const ctx = baseContext();
  ctx.sessionDuration = '1h 30m';
  ctx.config.display.showDuration = false;
  assert.ok(!renderSessionLine(ctx).includes('1시간 30분'));
});

test('renderSessionLine prefers total_input_tokens over current_usage', () => {
  const ctx = baseContext();
  // current_usage sums to 10k, but Claude Code's own total says 85k
  ctx.stdin.context_window.total_input_tokens = 85202;
  const contextLine = renderSessionLine(ctx).split('\n')[1];
  assert.ok(contextLine.includes('85k/200k'), `expected native total, got: ${contextLine}`);
});

test('renderSessionLine prefers the native used_percentage when present', () => {
  const ctx = baseContext();
  ctx.stdin.context_window.used_percentage = 9;
  const contextLine = renderSessionLine(ctx).split('\n')[1];
  assert.ok(contextLine.includes('9%'), `expected native percent, got: ${contextLine}`);
});

test('renderSessionLine uses buffered percent when autocompactBuffer is enabled', () => {
  const ctx = baseContext();
  // 10000 / 200000 = 5% raw, + 22.5% buffer = 28% buffered (rounded)
  ctx.config.display.autocompactBuffer = 'enabled';
  assert.ok(renderSessionLine(ctx).includes('28%'));
});

test('renderSessionLine uses raw percent when autocompactBuffer is disabled', () => {
  const ctx = baseContext();
  ctx.config.display.autocompactBuffer = 'disabled';
  const line = renderSessionLine(ctx);
  assert.ok(line.includes('5%'), `expected raw percent, got: ${line}`);
  assert.ok(!line.includes('28%'));
});

test('renderSessionLine adds a token breakdown when context is high', () => {
  const ctx = baseContext();
  // For 90% buffered: (tokens + 45000) / 200000 = 0.9 → tokens = 135000
  ctx.stdin.context_window.current_usage.input_tokens = 135000;
  const line = renderSessionLine(ctx);
  assert.ok(line.includes('입력:'), 'expected input breakdown');
  assert.ok(line.includes('캐시:'), 'expected cache breakdown');
});

test('renderSessionLine breakdown handles missing token fields', () => {
  const inputOnly = baseContext();
  inputOnly.stdin.context_window.current_usage = { input_tokens: 135000 };
  assert.ok(renderSessionLine(inputOnly).includes('캐시: 0'));

  const cacheOnly = baseContext();
  cacheOnly.stdin.context_window.current_usage = { cache_creation_input_tokens: 135000 };
  const line = renderSessionLine(cacheOnly);
  assert.ok(line.includes('90%'));
  assert.ok(line.includes('입력: 0'));
});

test('renderSessionLine omits the breakdown when showTokenBreakdown is false', () => {
  const ctx = baseContext();
  ctx.stdin.context_window.current_usage.input_tokens = 135000;
  ctx.config.display.showTokenBreakdown = false;
  assert.ok(!renderSessionLine(ctx).includes('입력:'));
});

test('renderSessionLine formats million-scale context windows', () => {
  const ctx = baseContext();
  ctx.stdin.context_window.context_window_size = 1000000;
  ctx.stdin.context_window.total_input_tokens = 805000;
  const contextLine = renderSessionLine(ctx).split('\n')[1];
  assert.ok(contextLine.includes('805k/1.0M'), `got: ${contextLine}`);
});

test('getContextColor returns yellow for warning threshold', () => {
  assert.equal(getContextColor(70), '\x1b[33m');
});

// ============================================================================
// Lines 3-4: usage limits
// ============================================================================

test('renderSessionLine renders both limit windows', () => {
  const ctx = baseContext();
  ctx.usageData = {
    planName: 'Pro',
    planTier: null,
    fiveHour: 6,
    sevenDay: 13,
    fiveHourResetAt: null,
    sevenDayResetAt: null,
  };
  const lines = renderSessionLine(ctx).split('\n');
  assert.ok(lines.some((l) => l.includes('5시간') && l.includes('6%')));
  assert.ok(lines.some((l) => l.includes('주간') && l.includes('13%')));
});

test('renderSessionLine shows reset countdowns in Korean', () => {
  const ctx = baseContext();
  ctx.usageData = {
    planName: 'Pro',
    planTier: null,
    fiveHour: 45,
    sevenDay: 20,
    fiveHourResetAt: new Date(Date.now() + 7200000), // 2h
    sevenDayResetAt: new Date(Date.now() + 115200000), // 1d 8h
  };
  const lines = renderSessionLine(ctx).split('\n');
  assert.ok(lines.some((l) => l.includes('5시간') && l.includes('2시간')));
  assert.ok(lines.some((l) => l.includes('주간') && l.includes('1일')));
});

test('renderSessionLine renders limit lines even without a plan name', () => {
  // Native rate_limits carry percentages; the plan name needs local credentials
  const ctx = baseContext();
  ctx.usageData = {
    planName: null,
    planTier: null,
    fiveHour: 12,
    sevenDay: 30,
    fiveHourResetAt: null,
    sevenDayResetAt: null,
    source: 'native',
  };
  const lines = renderSessionLine(ctx).split('\n');
  assert.ok(lines.some((l) => l.includes('5시간')), 'limit lines should not depend on plan name');
  assert.ok(!lines[0].includes('MAX'), 'no plan badge without a plan name');
});

test('renderSessionLine omits usage lines when usageData is null', () => {
  const ctx = baseContext();
  ctx.usageData = null;
  const line = renderSessionLine(ctx);
  assert.ok(!line.includes('5시간'));
  assert.ok(!line.includes('주간'));
});

test('renderSessionLine warns when the usage API is unavailable', () => {
  const ctx = baseContext();
  ctx.usageData = {
    planName: 'Max',
    planTier: '5',
    fiveHour: null,
    sevenDay: null,
    fiveHourResetAt: null,
    sevenDayResetAt: null,
    apiUnavailable: true,
  };
  const line = renderSessionLine(ctx);
  assert.ok(line.includes('사용량 API 불가'));
  assert.ok(!line.includes('5시간'));
});

test('renderSessionLine hides plan and usage when showUsage is false', () => {
  const ctx = baseContext();
  ctx.usageData = {
    planName: 'Pro',
    planTier: null,
    fiveHour: 25,
    sevenDay: 10,
    fiveHourResetAt: null,
    sevenDayResetAt: null,
  };
  ctx.config.display.showUsage = false;
  const line = renderSessionLine(ctx);
  assert.ok(!line.includes('PRO'), 'plan badge should be hidden');
});

// ============================================================================
// Project line: git, MCP, todos
// ============================================================================

test('renderProjectLine displays the git branch', () => {
  const ctx = baseContext();
  ctx.gitStatus = { branch: 'main', isDirty: false, ahead: 0, behind: 0 };
  const line = renderProjectLine(ctx);
  assert.ok(line.includes('git:('));
  assert.ok(line.includes('main'));
});

test('renderProjectLine keeps slashes in branch names', () => {
  const ctx = baseContext();
  ctx.gitStatus = { branch: 'feature/add-auth', isDirty: false, ahead: 0, behind: 0 };
  assert.ok(renderProjectLine(ctx).includes('feature/add-auth'));
});

test('renderProjectLine returns null without git, MCP or todos', () => {
  assert.equal(renderProjectLine(baseContext()), null);
});

test('renderProjectLine honors showDirty', () => {
  const ctx = baseContext();
  ctx.gitStatus = { branch: 'main', isDirty: true, ahead: 0, behind: 0 };
  assert.ok(renderProjectLine(ctx).includes('*'));

  ctx.config.gitStatus.showDirty = false;
  assert.ok(!renderProjectLine(ctx).includes('*'));
});

test('renderProjectLine honors showAheadBehind', () => {
  const ctx = baseContext();
  ctx.gitStatus = { branch: 'main', isDirty: false, ahead: 2, behind: 1 };
  const shown = stripAnsi(renderProjectLine(ctx));
  assert.ok(shown.includes('^2'), 'expected ahead count');
  assert.ok(shown.includes('v1'), 'expected behind count');

  ctx.config.gitStatus.showAheadBehind = false;
  const hidden = stripAnsi(renderProjectLine(ctx));
  assert.ok(!hidden.includes('^2'));
  assert.ok(!hidden.includes('v1'));
});

test('renderProjectLine honors showFileStats', () => {
  const ctx = baseContext();
  ctx.gitStatus = {
    branch: 'main',
    isDirty: true,
    ahead: 0,
    behind: 0,
    fileStats: { modified: 2, added: 1, deleted: 1, untracked: 3 },
  };
  const shown = stripAnsi(renderProjectLine(ctx));
  assert.ok(shown.includes('+1'), 'expected added count');
  assert.ok(shown.includes('~2'), 'expected modified count');
  assert.ok(shown.includes('-1'), 'expected deleted count');
  assert.ok(shown.includes('?3'), 'expected untracked count');

  ctx.config.gitStatus.showFileStats = false;
  const hidden = stripAnsi(renderProjectLine(ctx));
  assert.ok(!hidden.includes('~2'));
  assert.ok(!hidden.includes('?3'));
});

test('renderProjectLine lists MCP servers', () => {
  const ctx = baseContext();
  ctx.mcpNames = ['github', 'sentry'];
  const line = renderProjectLine(ctx);
  assert.ok(line.includes('MCP:'));
  assert.ok(line.includes('github, sentry'));
});

test('renderProjectLine summarizes todos', () => {
  const ctx = baseContext();
  ctx.transcript.todos = [
    { content: 'First task', status: 'completed' },
    { content: 'Second task', status: 'in_progress' },
  ];
  assert.ok(renderProjectLine(ctx).includes('할일 1/2'));

  ctx.transcript.todos = [{ content: 'First task', status: 'completed' }];
  assert.ok(renderProjectLine(ctx).includes('할일 1/1'));
});

test('renderProjectLine hides todos when showTodos is false', () => {
  const ctx = baseContext();
  ctx.transcript.todos = [{ content: 'First task', status: 'in_progress' }];
  ctx.config.display.showTodos = false;
  assert.equal(renderProjectLine(ctx), null);
});

// ============================================================================
// Tools and agents
// ============================================================================

test('renderToolsLine renders running and completed tools', () => {
  const ctx = baseContext();
  ctx.transcript.tools = [
    {
      id: 'tool-1',
      name: 'Read',
      status: 'completed',
      startTime: new Date(0),
      endTime: new Date(0),
      duration: 0,
    },
    {
      id: 'tool-2',
      name: 'Edit',
      target: '/tmp/very/long/path/to/authentication.ts',
      status: 'running',
      startTime: new Date(0),
    },
  ];

  const line = renderToolsLine(ctx);
  assert.ok(line?.includes('Read'));
  assert.ok(line?.includes('Edit'));
  assert.ok(line?.includes('.../authentication.ts'));
});

test('renderToolsLine truncates long filenames', () => {
  const ctx = baseContext();
  ctx.transcript.tools = [
    {
      id: 'tool-1',
      name: 'Edit',
      target: '/tmp/this-is-a-very-very-long-filename.ts',
      status: 'running',
      startTime: new Date(0),
    },
  ];

  const line = renderToolsLine(ctx);
  assert.ok(line?.includes('...'));
  assert.ok(!line?.includes('/tmp/'));
});

test('renderToolsLine handles trailing slash paths', () => {
  const ctx = baseContext();
  ctx.transcript.tools = [
    {
      id: 'tool-1',
      name: 'Read',
      target: '/tmp/very/long/path/with/trailing/',
      status: 'running',
      startTime: new Date(0),
    },
  ];

  assert.ok(renderToolsLine(ctx)?.includes('...'));
});

test('renderToolsLine preserves short targets and handles missing targets', () => {
  const ctx = baseContext();
  ctx.transcript.tools = [
    {
      id: 'tool-1',
      name: 'Read',
      target: 'short.txt',
      status: 'running',
      startTime: new Date(0),
    },
    {
      id: 'tool-2',
      name: 'Write',
      status: 'running',
      startTime: new Date(0),
    },
  ];

  const line = renderToolsLine(ctx);
  assert.ok(line?.includes('short.txt'));
  assert.ok(line?.includes('Write'));
});

test('renderToolsLine returns null when tools are unrecognized', () => {
  const ctx = baseContext();
  ctx.transcript.tools = [
    {
      id: 'tool-1',
      name: 'WeirdTool',
      status: 'unknown',
      startTime: new Date(0),
    },
  ];

  assert.equal(renderToolsLine(ctx), null);
});

test('renderToolsLine returns null when no tools exist', () => {
  assert.equal(renderToolsLine(baseContext()), null);
});

test('renderAgentsLine returns null when no agents exist', () => {
  assert.equal(renderAgentsLine(baseContext()), null);
});

test('renderAgentsLine renders completed agents', () => {
  const ctx = baseContext();
  ctx.transcript.agents = [
    {
      id: 'agent-1',
      type: 'explore',
      model: 'haiku',
      description: 'Finding auth code',
      status: 'completed',
      startTime: new Date(0),
      endTime: new Date(0),
      elapsed: 0,
    },
  ];

  const line = renderAgentsLine(ctx);
  assert.ok(line?.includes('explore'));
  assert.ok(line?.includes('haiku'));
});

test('renderAgentsLine truncates long descriptions and formats elapsed time', () => {
  const ctx = baseContext();
  ctx.transcript.agents = [
    {
      id: 'agent-1',
      type: 'explore',
      model: 'haiku',
      description: 'A very long description that should be truncated in the HUD output',
      status: 'completed',
      startTime: new Date(0),
      endTime: new Date(1500),
    },
    {
      id: 'agent-2',
      type: 'analyze',
      status: 'completed',
      startTime: new Date(0),
      endTime: new Date(65000),
    },
  ];

  const line = renderAgentsLine(ctx);
  assert.ok(line?.includes('...'));
  assert.ok(line?.includes('2s'));
  assert.ok(line?.includes('1m'));
});

test('renderAgentsLine renders running agents with live elapsed time', () => {
  const ctx = baseContext();
  const originalNow = Date.now;
  Date.now = () => 2000;

  try {
    ctx.transcript.agents = [
      {
        id: 'agent-1',
        type: 'plan',
        status: 'running',
        startTime: new Date(0),
      },
    ];

    const line = renderAgentsLine(ctx);
    assert.ok(line?.includes('◐'));
    assert.ok(line?.includes('2s'));
  } finally {
    Date.now = originalNow;
  }
});

// ============================================================================
// render() coordinator
// ============================================================================

test('render adds separator line when showSeparators is true and activity exists', () => {
  const ctx = baseContext();
  ctx.config.showSeparators = true;
  ctx.transcript.tools = [
    { id: 'tool-1', name: 'Read', status: 'completed', startTime: new Date(0), endTime: new Date(0), duration: 0 },
  ];

  const logs = [];
  const originalLog = console.log;
  console.log = (line) => logs.push(line);
  try {
    render(ctx);
  } finally {
    console.log = originalLog;
  }

  assert.ok(logs.length >= 2, 'should have at least 2 lines');
  assert.ok(logs.some((l) => l.includes('─')), 'should include separator character');
});

test('render omits separator when showSeparators is true but no activity', () => {
  const ctx = baseContext();
  ctx.config.showSeparators = true;

  const logs = [];
  const originalLog = console.log;
  console.log = (line) => logs.push(line);
  try {
    render(ctx);
  } finally {
    console.log = originalLog;
  }

  assert.ok(!logs.some((l) => l.includes('─')), 'should not include separator');
});

test('render replaces spaces with NBSP so column alignment survives', () => {
  const ctx = baseContext();

  const logs = [];
  const originalLog = console.log;
  console.log = (line) => logs.push(line);
  try {
    render(ctx);
  } finally {
    console.log = originalLog;
  }

  assert.ok(logs.length > 0);
  assert.ok(!logs.some((l) => l.includes(' ')), 'no plain spaces should reach stdout');
  assert.ok(logs.some((l) => l.includes('\u00A0')), 'expected NBSP padding');
});
