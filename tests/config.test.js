import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, getConfigPath } from '../dist/config.js';
import * as path from 'node:path';
import * as os from 'node:os';

test('loadConfig returns valid config structure', async () => {
  const config = await loadConfig();

  // showSeparators must be boolean
  assert.equal(typeof config.showSeparators, 'boolean', 'showSeparators should be boolean');

  // gitStatus object with expected properties
  assert.equal(typeof config.gitStatus, 'object');
  assert.equal(typeof config.gitStatus.enabled, 'boolean');
  assert.equal(typeof config.gitStatus.showDirty, 'boolean');
  assert.equal(typeof config.gitStatus.showAheadBehind, 'boolean');
  assert.equal(typeof config.gitStatus.showFileStats, 'boolean');

  // display object with expected properties
  assert.equal(typeof config.display, 'object');
  assert.equal(typeof config.display.showModel, 'boolean');
  assert.equal(typeof config.display.showEffort, 'boolean');
  assert.equal(typeof config.display.showContextBar, 'boolean');
  assert.equal(typeof config.display.showDuration, 'boolean');
  assert.equal(typeof config.display.showTokenBreakdown, 'boolean');
  assert.equal(typeof config.display.showUsage, 'boolean');
  assert.equal(typeof config.display.showTools, 'boolean');
  assert.equal(typeof config.display.showAgents, 'boolean');
  assert.equal(typeof config.display.showTodos, 'boolean');
  assert.ok(['enabled', 'disabled'].includes(config.display.autocompactBuffer));
});

test('config surface has no keys the renderer ignores', async () => {
  // Guards against re-introducing options that silently do nothing, which is how
  // lineLayout/pathLevels/usageBarEnabled ended up shipping as no-ops.
  const config = await loadConfig();
  const removed = ['lineLayout', 'pathLevels'];
  for (const key of removed) {
    assert.equal(config[key], undefined, `${key} should no longer exist`);
  }
  const removedDisplay = ['usageBarEnabled', 'showConfigCounts', 'usageThreshold', 'environmentThreshold'];
  for (const key of removedDisplay) {
    assert.equal(config.display[key], undefined, `display.${key} should no longer exist`);
  }
});

test('getConfigPath returns correct path', () => {
  const configPath = getConfigPath();
  const homeDir = os.homedir();
  assert.equal(configPath, path.join(homeDir, '.claude', 'plugins', 'claude-hud', 'config.json'));
});
