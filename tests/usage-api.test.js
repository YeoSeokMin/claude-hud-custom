import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getUsage, clearCache } from '../dist/usage-api.js';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

let tempHome = null;

async function createTempHome() {
  return await mkdtemp(path.join(tmpdir(), 'claude-hud-usage-'));
}

async function writeCredentials(homeDir, credentials) {
  const credDir = path.join(homeDir, '.claude');
  await mkdir(credDir, { recursive: true });
  await writeFile(path.join(credDir, '.credentials.json'), JSON.stringify(credentials), 'utf8');
}

function buildCredentials(overrides = {}) {
  return {
    claudeAiOauth: {
      accessToken: 'test-token',
      subscriptionType: 'claude_pro_2024',
      expiresAt: Date.now() + 3600000, // 1 hour from now
      ...overrides,
    },
  };
}

function buildApiResponse(overrides = {}) {
  return {
    five_hour: {
      utilization: 25,
      resets_at: '2026-01-06T15:00:00Z',
    },
    seven_day: {
      utilization: 10,
      resets_at: '2026-01-13T00:00:00Z',
    },
    ...overrides,
  };
}

describe('getUsage', () => {
  beforeEach(async () => {
    tempHome = await createTempHome();
    clearCache(tempHome);
  });

  afterEach(async () => {
    if (tempHome) {
      await rm(tempHome, { recursive: true, force: true });
      tempHome = null;
    }
  });

  test('returns null when credentials file does not exist', async () => {
    let fetchCalls = 0;
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async () => {
        fetchCalls += 1;
        return { ok: false, rateLimited: false };
      },
      now: () => 1000,
      readKeychain: () => null, // Disable Keychain for tests
    });

    assert.equal(result, null);
    assert.equal(fetchCalls, 0);
  });

  test('returns null when claudeAiOauth is missing', async () => {
    await writeCredentials(tempHome, {});
    let fetchCalls = 0;
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async () => {
        fetchCalls += 1;
        return { ok: true, data: buildApiResponse() };
      },
      now: () => 1000,
      readKeychain: () => null,
    });

    assert.equal(result, null);
    assert.equal(fetchCalls, 0);
  });

  test('returns null when token is expired', async () => {
    await writeCredentials(tempHome, buildCredentials({ expiresAt: 500 }));
    let fetchCalls = 0;
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async () => {
        fetchCalls += 1;
        return { ok: true, data: buildApiResponse() };
      },
      now: () => 1000,
      readKeychain: () => null,
    });

    assert.equal(result, null);
    assert.equal(fetchCalls, 0);
  });

  test('returns null for API users (no subscriptionType)', async () => {
    await writeCredentials(tempHome, buildCredentials({ subscriptionType: 'api' }));
    let fetchCalls = 0;
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async () => {
        fetchCalls += 1;
        return { ok: true, data: buildApiResponse() };
      },
      now: () => 1000,
      readKeychain: () => null,
    });

    assert.equal(result, null);
    assert.equal(fetchCalls, 0);
  });

  test('uses complete keychain credentials without falling back to file', async () => {
    // No file credentials - keychain should be sufficient
    let usedToken = null;
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async (token) => {
        usedToken = token;
        return { ok: true, data: buildApiResponse() };
      },
      now: () => 1000,
      readKeychain: () => ({ accessToken: 'keychain-token', subscriptionType: 'claude_max_2024' }),
    });

    assert.equal(usedToken, 'keychain-token');
    assert.equal(result?.planName, 'Max');
  });

  test('uses keychain token with file subscriptionType when keychain lacks subscriptionType', async () => {
    await writeCredentials(tempHome, buildCredentials({
      accessToken: 'old-file-token',
      subscriptionType: 'claude_pro_2024',
    }));
    let usedToken = null;
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async (token) => {
        usedToken = token;
        return { ok: true, data: buildApiResponse() };
      },
      now: () => 1000,
      readKeychain: () => ({ accessToken: 'keychain-token', subscriptionType: '' }),
    });

    // Must use keychain token (authoritative), but can use file's subscriptionType
    assert.equal(usedToken, 'keychain-token', 'should use keychain token, not file token');
    assert.equal(result?.planName, 'Pro');
  });

  test('returns null when keychain has token but no subscriptionType anywhere', async () => {
    // No file credentials, keychain has no subscriptionType
    // This user is treated as an API user (no usage limits)
    let fetchCalls = 0;
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async () => {
        fetchCalls += 1;
        return { ok: true, data: buildApiResponse() };
      },
      now: () => 1000,
      readKeychain: () => ({ accessToken: 'keychain-token', subscriptionType: '' }),
    });

    // No subscriptionType means API user, returns null without calling API
    assert.equal(result, null);
    assert.equal(fetchCalls, 0);
  });

  test('parses plan name and usage data', async () => {
    await writeCredentials(tempHome, buildCredentials({ subscriptionType: 'claude_pro_2024' }));
    let fetchCalls = 0;
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async () => {
        fetchCalls += 1;
        return { ok: true, data: buildApiResponse() };
      },
      now: () => 1000,
      readKeychain: () => null,
    });

    assert.equal(fetchCalls, 1);
    assert.equal(result?.planName, 'Pro');
    assert.equal(result?.fiveHour, 25);
    assert.equal(result?.sevenDay, 10);
  });

  test('parses Team plan name', async () => {
    await writeCredentials(tempHome, buildCredentials({ subscriptionType: 'claude_team_2024' }));
    const result = await getUsage({
      homeDir: () => tempHome,
      fetchApi: async () => buildApiResponse(),
      now: () => 1000,
      readKeychain: () => null,
    });

    assert.equal(result?.planName, 'Team');
  });

  test('returns apiUnavailable and caches failures for 2 minutes', async () => {
    await writeCredentials(tempHome, buildCredentials());
    let fetchCalls = 0;
    let nowValue = 1000;
    const fetchApi = async () => {
      fetchCalls += 1;
      return { ok: false, rateLimited: false };
    };

    const first = await getUsage({
      homeDir: () => tempHome,
      fetchApi,
      now: () => nowValue,
      readKeychain: () => null,
    });
    assert.equal(first?.apiUnavailable, true);
    assert.equal(fetchCalls, 1);

    // Still cached at 60s
    nowValue += 60_000;
    const cached = await getUsage({
      homeDir: () => tempHome,
      fetchApi,
      now: () => nowValue,
      readKeychain: () => null,
    });
    assert.equal(cached?.apiUnavailable, true);
    assert.equal(fetchCalls, 1);

    // Expired after 2 minutes total
    nowValue += 61_000;
    const second = await getUsage({
      homeDir: () => tempHome,
      fetchApi,
      now: () => nowValue,
      readKeychain: () => null,
    });
    assert.equal(second?.apiUnavailable, true);
    assert.equal(fetchCalls, 2);
  });

  test('caches rate-limited (429) failures for 10 minutes', async () => {
    await writeCredentials(tempHome, buildCredentials());
    let fetchCalls = 0;
    let nowValue = 1000;
    const fetchApi = async () => {
      fetchCalls += 1;
      return { ok: false, rateLimited: true };
    };

    const first = await getUsage({
      homeDir: () => tempHome,
      fetchApi,
      now: () => nowValue,
      readKeychain: () => null,
    });
    assert.equal(first?.apiUnavailable, true);
    assert.equal(fetchCalls, 1);

    // Still cached at 5 minutes
    nowValue += 300_000;
    await getUsage({
      homeDir: () => tempHome,
      fetchApi,
      now: () => nowValue,
      readKeychain: () => null,
    });
    assert.equal(fetchCalls, 1);

    // Still cached at 9 minutes
    nowValue += 240_000;
    await getUsage({
      homeDir: () => tempHome,
      fetchApi,
      now: () => nowValue,
      readKeychain: () => null,
    });
    assert.equal(fetchCalls, 1);

    // Expired after 10 minutes total
    nowValue += 61_000;
    await getUsage({
      homeDir: () => tempHome,
      fetchApi,
      now: () => nowValue,
      readKeychain: () => null,
    });
    assert.equal(fetchCalls, 2);
  });
});

describe('getUsage caching behavior', () => {
  beforeEach(async () => {
    tempHome = await createTempHome();
    clearCache(tempHome);
  });

  afterEach(async () => {
    if (tempHome) {
      await rm(tempHome, { recursive: true, force: true });
      tempHome = null;
    }
  });

  test('cache expires after 3 minutes for success', async () => {
    await writeCredentials(tempHome, buildCredentials());
    let fetchCalls = 0;
    let nowValue = 1000;
    const fetchApi = async () => {
      fetchCalls += 1;
      return { ok: true, data: buildApiResponse() };
    };

    await getUsage({ homeDir: () => tempHome, fetchApi, now: () => nowValue, readKeychain: () => null });
    assert.equal(fetchCalls, 1);

    nowValue += 90_000;
    await getUsage({ homeDir: () => tempHome, fetchApi, now: () => nowValue, readKeychain: () => null });
    assert.equal(fetchCalls, 1);

    nowValue += 91_000;
    await getUsage({ homeDir: () => tempHome, fetchApi, now: () => nowValue, readKeychain: () => null });
    assert.equal(fetchCalls, 2);
  });

  test('cache expires after 2 minutes for failures', async () => {
    await writeCredentials(tempHome, buildCredentials());
    let fetchCalls = 0;
    let nowValue = 1000;
    const fetchApi = async () => {
      fetchCalls += 1;
      return { ok: false, rateLimited: false };
    };

    await getUsage({ homeDir: () => tempHome, fetchApi, now: () => nowValue, readKeychain: () => null });
    assert.equal(fetchCalls, 1);

    nowValue += 60_000;
    await getUsage({ homeDir: () => tempHome, fetchApi, now: () => nowValue, readKeychain: () => null });
    assert.equal(fetchCalls, 1);

    nowValue += 61_000;
    await getUsage({ homeDir: () => tempHome, fetchApi, now: () => nowValue, readKeychain: () => null });
    assert.equal(fetchCalls, 2);
  });

  test('clearCache removes file-based cache', async () => {
    await writeCredentials(tempHome, buildCredentials());
    let fetchCalls = 0;
    const fetchApi = async () => {
      fetchCalls += 1;
      return { ok: true, data: buildApiResponse() };
    };

    await getUsage({ homeDir: () => tempHome, fetchApi, now: () => 1000, readKeychain: () => null });
    assert.equal(fetchCalls, 1);

    clearCache(tempHome);
    await getUsage({ homeDir: () => tempHome, fetchApi, now: () => 2000, readKeychain: () => null });
    assert.equal(fetchCalls, 2);
  });
});

describe('isLimitReached', () => {
  test('returns true when fiveHour is 100', async () => {
    // Import from types since isLimitReached is exported there
    const { isLimitReached } = await import('../dist/types.js');

    const data = {
      planName: 'Pro',
      fiveHour: 100,
      sevenDay: 50,
      fiveHourResetAt: null,
      sevenDayResetAt: null,
    };

    assert.equal(isLimitReached(data), true);
  });

  test('returns true when sevenDay is 100', async () => {
    const { isLimitReached } = await import('../dist/types.js');

    const data = {
      planName: 'Pro',
      fiveHour: 50,
      sevenDay: 100,
      fiveHourResetAt: null,
      sevenDayResetAt: null,
    };

    assert.equal(isLimitReached(data), true);
  });

  test('returns false when both are below 100', async () => {
    const { isLimitReached } = await import('../dist/types.js');

    const data = {
      planName: 'Pro',
      fiveHour: 50,
      sevenDay: 50,
      fiveHourResetAt: null,
      sevenDayResetAt: null,
    };

    assert.equal(isLimitReached(data), false);
  });

  test('handles null values correctly', async () => {
    const { isLimitReached } = await import('../dist/types.js');

    const data = {
      planName: 'Pro',
      fiveHour: null,
      sevenDay: null,
      fiveHourResetAt: null,
      sevenDayResetAt: null,
    };

    // null !== 100, so should return false
    assert.equal(isLimitReached(data), false);
  });

  test('returns true when sevenDay is 100 but fiveHour is null', async () => {
    const { isLimitReached } = await import('../dist/types.js');

    const data = {
      planName: 'Pro',
      fiveHour: null,
      sevenDay: 100,
      fiveHourResetAt: null,
      sevenDayResetAt: null,
    };

    assert.equal(isLimitReached(data), true);
  });
});

describe('getUsageFromStdin (native rate_limits)', () => {
  let nativeHome = null;

  beforeEach(async () => {
    nativeHome = await createTempHome();
  });

  afterEach(async () => {
    if (nativeHome) {
      await rm(nativeHome, { recursive: true, force: true });
      nativeHome = null;
    }
  });

  function deps(now = Date.now()) {
    return { homeDir: () => nativeHome, now: () => now, readKeychain: () => null };
  }

  test('returns null when Claude Code sends no rate_limits', async () => {
    const { getUsageFromStdin } = await import('../dist/usage-api.js');
    assert.equal(getUsageFromStdin({}, deps()), null);
    assert.equal(getUsageFromStdin({ rate_limits: {} }, deps()), null);
  });

  test('reads both windows without touching the network', async () => {
    const { getUsageFromStdin } = await import('../dist/usage-api.js');
    const result = getUsageFromStdin(
      {
        rate_limits: {
          five_hour: { used_percentage: 3, resets_at: 1785343800 },
          seven_day: { used_percentage: 25, resets_at: 1785441600 },
        },
      },
      deps()
    );

    assert.equal(result.fiveHour, 3);
    assert.equal(result.sevenDay, 25);
    assert.equal(result.source, 'native');
    // resets_at is Unix SECONDS, so it must be scaled to milliseconds
    assert.equal(result.fiveHourResetAt.getTime(), 1785343800 * 1000);
    assert.equal(result.sevenDayResetAt.getTime(), 1785441600 * 1000);
  });

  test('handles a single window and a missing resets_at', async () => {
    const { getUsageFromStdin } = await import('../dist/usage-api.js');
    const result = getUsageFromStdin(
      { rate_limits: { five_hour: { used_percentage: 42 } } },
      deps()
    );

    assert.equal(result.fiveHour, 42);
    assert.equal(result.sevenDay, null);
    assert.equal(result.fiveHourResetAt, null);
  });

  test('reads plan name and tier from local credentials', async () => {
    const { getUsageFromStdin } = await import('../dist/usage-api.js');
    await writeCredentials(
      nativeHome,
      buildCredentials({ subscriptionType: 'max', rateLimitTier: 'default_claude_max_5x' })
    );

    const result = getUsageFromStdin(
      { rate_limits: { five_hour: { used_percentage: 1 } } },
      deps()
    );

    assert.equal(result.planName, 'Max');
    assert.equal(result.planTier, '5');
  });

  test('parses a 20x tier and tolerates a tier-less plan', async () => {
    const { getUsageFromStdin } = await import('../dist/usage-api.js');
    await writeCredentials(
      nativeHome,
      buildCredentials({ subscriptionType: 'max', rateLimitTier: 'default_claude_max_20x' })
    );
    const twentyX = getUsageFromStdin({ rate_limits: { five_hour: { used_percentage: 1 } } }, deps());
    assert.equal(twentyX.planTier, '20');

    await writeCredentials(nativeHome, buildCredentials({ subscriptionType: 'claude_pro_2024' }));
    const pro = getUsageFromStdin({ rate_limits: { five_hour: { used_percentage: 1 } } }, deps());
    assert.equal(pro.planName, 'Pro');
    assert.equal(pro.planTier, null);
  });

  test('still reports percentages when credentials are unreadable', async () => {
    const { getUsageFromStdin } = await import('../dist/usage-api.js');
    const result = getUsageFromStdin(
      { rate_limits: { seven_day: { used_percentage: 60 } } },
      deps()
    );

    assert.equal(result.planName, null);
    assert.equal(result.sevenDay, 60);
  });
});

describe('getUsage fetch lock ownership', () => {
  let lockHome = null;

  beforeEach(async () => {
    lockHome = await createTempHome();
    clearCache(lockHome);
  });

  afterEach(async () => {
    if (lockHome) {
      await rm(lockHome, { recursive: true, force: true });
      lockHome = null;
    }
  });

  test('leaves another process lock in place on a cold start', async () => {
    const { existsSync, readFileSync } = await import('node:fs');
    const now = Date.now();
    const lockPath = path.join(lockHome, '.claude', 'plugins', 'claude-hud', '.usage-fetch.lock');
    await mkdir(path.dirname(lockPath), { recursive: true });
    // Another live process holds the lock, and there is no cache to serve
    await writeFile(lockPath, String(now), 'utf8');
    await writeCredentials(lockHome, buildCredentials());

    const result = await getUsage({
      homeDir: () => lockHome,
      now: () => now,
      readKeychain: () => null,
      fetchApi: async () => ({ ok: true, data: buildApiResponse() }),
    });

    assert.equal(result.fiveHour, 25, 'cold start should still produce data');
    assert.ok(existsSync(lockPath), 'must not delete a lock owned by another process');
    assert.equal(readFileSync(lockPath, 'utf8'), String(now), 'lock content must be untouched');
  });

  test('releases the lock it acquired itself', async () => {
    const { existsSync } = await import('node:fs');
    const now = Date.now();
    const lockPath = path.join(lockHome, '.claude', 'plugins', 'claude-hud', '.usage-fetch.lock');
    await writeCredentials(lockHome, buildCredentials());

    await getUsage({
      homeDir: () => lockHome,
      now: () => now,
      readKeychain: () => null,
      fetchApi: async () => ({ ok: true, data: buildApiResponse() }),
    });

    assert.ok(!existsSync(lockPath), 'own lock should be released');
  });

  test('creates no lock file when the user is logged out', async () => {
    const { existsSync } = await import('node:fs');
    const lockPath = path.join(lockHome, '.claude', 'plugins', 'claude-hud', '.usage-fetch.lock');
    let fetchCalls = 0;

    const result = await getUsage({
      homeDir: () => lockHome,
      now: () => Date.now(),
      readKeychain: () => null,
      fetchApi: async () => {
        fetchCalls += 1;
        return { ok: true, data: buildApiResponse() };
      },
    });

    assert.equal(result, null);
    assert.equal(fetchCalls, 0);
    assert.ok(!existsSync(lockPath), 'logged-out renders must not churn a lock file');
  });
});
