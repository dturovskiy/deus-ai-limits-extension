import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const fail = (message) => {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
};
const test = (name, fn) => {
  try {
    fn();
    console.log(`OK: ${name}`);
  } catch (error) {
    fail(`${name}: ${error?.message || String(error)}`);
  }
};

const manifest = JSON.parse(read('manifest.json'));
const packageJson = JSON.parse(read('package.json'));
if (manifest.manifest_version !== 3) fail('manifest_version must be 3');
if (manifest.version !== '0.18.1') fail('manifest version must be 0.18.1');
if (packageJson.version !== '0.18.1') fail('package version must be 0.18.1');
if (JSON.stringify(manifest.permissions || []) !== JSON.stringify(['storage'])) fail('permissions must be exactly ["storage"]');
for (const host of ['https://chatgpt.com/*', 'https://claude.ai/*']) {
  if (!manifest.host_permissions?.includes(host)) fail(`missing host permission ${host}`);
}

for (const file of ['background.js', 'popup.js', 'options.js']) {
  new vm.Script(read(file), { filename: file });
}

const allText = [
  'manifest.json', 'background.js', 'popup.js', 'popup.css', 'popup.html',
  'options.html', 'options.js', 'options.css', 'README.md', 'PRIVACY.md', 'SECURITY.md'
].map((file) => read(file)).join('\n');

const forbidden = [
  /claude\.ai\/api\/organizations\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/usage/i,
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /user-[A-Za-z0-9_-]{20,}/,
  /\/mnt\/c\/Users\/[A-Za-z0-9._-]+/,
  /C:\\Users\\[A-Za-z0-9._-]+/
];

for (const rx of forbidden) {
  if (rx.test(allText)) fail(`forbidden personal pattern matched: ${rx}`);
}

if (!/api\/organizations\/\$\{encodeURIComponent\(organizationId\)\}\/usage/.test(read('background.js'))) fail('Claude usage URL must be built dynamically');
if (!/schemaVersion:\s*19/.test(read('background.js'))) fail('snapshot schemaVersion must be 19');
if (!read('options.html').includes('codexMapping')) fail('Codex mapping select missing from options');
if (!read('options.js').includes('codexWindowMappingMode')) fail('Codex mapping storage key missing from options');

const backgroundContext = vm.createContext({
  chrome: {
    runtime: { onMessage: { addListener() {} } },
    storage: {
      local: {
        async get() { return {}; },
        async set() {},
        async remove() {}
      }
    }
  },
  navigator: { language: 'en-US' },
  fetch: async () => { throw new Error('Unexpected fetch in parser smoke test'); },
  URL,
  Date,
  Set,
  Promise,
  console
});
vm.runInContext(read('background.js'), backgroundContext, { filename: 'background.js' });

function parseCodex(rateLimit, mode = 'auto') {
  backgroundContext.__rateLimit = rateLimit;
  backgroundContext.__mode = mode;
  const parsed = vm.runInContext('parseCodexLimits({ rate_limit: __rateLimit }, __mode)', backgroundContext);
  return JSON.parse(JSON.stringify(parsed));
}

function limit(parsed, id) {
  return parsed.limits.find((item) => item.id === id);
}

function assertMissing(item) {
  assert.equal(item.availability, 'missing');
  assert.equal(item.usedPercent, null);
  assert.equal(item.remainingPercent, null);
  assert.equal(item.resetAt, null);
}

test('1. standard duration mapping', () => {
  const parsed = parseCodex({
    primary_window: { limit_window_seconds: 18000, used_percent: 20 },
    secondary_window: { limit_window_seconds: 604800, used_percent: 40 }
  });
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 20);
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 40);
  assert.equal(limit(parsed, 'codex_5h').classificationConfidence, 'duration');
  assert.equal(limit(parsed, 'codex_weekly').classificationConfidence, 'duration');
});

test('2. weekly-only primary stays weekly', () => {
  const parsed = parseCodex({
    primary_window: { window_duration_seconds: 604800, used_percent: 35 }
  });
  assertMissing(limit(parsed, 'codex_5h'));
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 35);
  assert.equal(limit(parsed, 'codex_weekly').windowRole, 'primary');
});

test('3. five-hour-only primary stays five-hour', () => {
  const parsed = parseCodex({
    primary_window: { windowDurationSeconds: 18000, used_percent: 15 }
  });
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 15);
  assertMissing(limit(parsed, 'codex_weekly'));
});

test('4. swapped API windows are reordered automatically', () => {
  const parsed = parseCodex({
    primary_window: { limit_window_seconds: 604800, used_percent: 60 },
    secondary_window: { limit_window_seconds: 18000, used_percent: 10 }
  });
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 10);
  assert.equal(limit(parsed, 'codex_5h').windowRole, 'secondary');
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 60);
  assert.equal(limit(parsed, 'codex_weekly').windowRole, 'primary');
});

test('5. manual standard mapping without duration', () => {
  const parsed = parseCodex({
    primary_window: { used_percent: 12 },
    secondary_window: { used_percent: 34 }
  }, 'primary_5h');
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 12);
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 34);
  assert.equal(limit(parsed, 'codex_5h').classificationConfidence, 'manual');
});

test('6. manual swapped mapping without duration', () => {
  const parsed = parseCodex({
    primary_window: { used_percent: 56 },
    secondary_window: { used_percent: 78 }
  }, 'primary_weekly');
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 78);
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 56);
  assert.equal(limit(parsed, 'codex_weekly').classificationConfidence, 'manual');
});

test('7. 299 minutes classifies as five-hour', () => {
  const parsed = parseCodex({
    primary_window: { window_duration_mins: 299, used_percent: 21 }
  });
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 21);
  assert.equal(limit(parsed, 'codex_5h').durationSeconds, 299 * 60);
});

test('8. 10079 minutes classifies as weekly', () => {
  const parsed = parseCodex({
    primary_window: { windowDurationMins: 10079, used_percent: 43 }
  });
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 43);
  assert.equal(limit(parsed, 'codex_weekly').durationSeconds, 10079 * 60);
});

test('9. one-day duration remains unknown', () => {
  const parsed = parseCodex({
    primary_window: { limit_window_seconds: 86400, used_percent: 65 }
  });
  assertMissing(limit(parsed, 'codex_5h'));
  assertMissing(limit(parsed, 'codex_weekly'));
  assert.equal(parsed.metadata.windows[0].classification, 'unknown');
  assert.equal(parsed.metadata.windows[0].classificationConfidence, 'unknown');
  assert.equal(parsed.metadata.unassignedWindowCount, 1);
});

test('10. reset without percent is preserved', () => {
  const parsed = parseCodex({
    primary_window: { limit_window_seconds: 18000, reset_after_seconds: 120 }
  });
  const fiveHour = limit(parsed, 'codex_5h');
  assert.equal(fiveHour.usedPercent, null);
  assert.equal(fiveHour.remainingPercent, null);
  assert.equal(fiveHour.ok, true);
  assert.match(fiveHour.resetAt, /^\d{4}-\d{2}-\d{2}T/);
});

test('auto legacy fallback requires both windows', () => {
  const parsed = parseCodex({
    primary_window: { used_percent: 9 },
    secondary_window: { used_percent: 19 }
  });
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 9);
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 19);
  assert.equal(limit(parsed, 'codex_5h').classificationConfidence, 'legacy');
  assert.equal(parsed.metadata.strategy, 'legacy');
});

test('duration five-hour infers weekly window without duration', () => {
  const parsed = parseCodex({
    primary_window: { used_percent: 61 },
    secondary_window: { limit_window_seconds: 18000, used_percent: 11 }
  });
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 11);
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 61);
  assert.equal(limit(parsed, 'codex_weekly').classificationConfidence, 'legacy');
  assert.equal(parsed.metadata.strategy, 'mixed');
});

test('duration weekly infers five-hour window without duration', () => {
  const parsed = parseCodex({
    primary_window: { limit_window_seconds: 604800, used_percent: 62 },
    secondary_window: { used_percent: 12 }
  });
  assert.equal(limit(parsed, 'codex_5h').usedPercent, 12);
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 62);
  assert.equal(limit(parsed, 'codex_5h').classificationConfidence, 'legacy');
  assert.equal(parsed.metadata.strategy, 'mixed');
});

test('explicit unknown duration is never inferred by legacy fallback', () => {
  const parsed = parseCodex({
    primary_window: { limit_window_seconds: 86400, used_percent: 63 },
    secondary_window: { limit_window_seconds: 604800, used_percent: 13 }
  });
  assertMissing(limit(parsed, 'codex_5h'));
  assert.equal(limit(parsed, 'codex_weekly').usedPercent, 13);
  assert.equal(parsed.metadata.windows[0].classification, 'unknown');
  assert.equal(parsed.metadata.windows[0].classificationConfidence, 'unknown');
  assert.equal(parsed.metadata.unassignedWindowCount, 1);
});

test('Claude plan label is extracted only from explicit plan fields', () => {
  backgroundContext.__claudePlanPayload = {
    organization: {
      uuid: '11111111-1111-4111-8111-111111111111',
      subscription_plan: 'claude_pro'
    }
  };
  assert.equal(vm.runInContext('extractClaudePlanLabel(__claudePlanPayload)', backgroundContext), 'Pro');
  backgroundContext.__claudePlanPayload = { organization: { role: 'pro', tier: 'default' } };
  assert.equal(vm.runInContext('extractClaudePlanLabel(__claudePlanPayload)', backgroundContext), null);
});

test('Claude Free label is accepted only when explicitly exposed', () => {
  backgroundContext.__claudePlanPayload = { account: { plan_name: 'free' } };
  assert.equal(vm.runInContext('extractClaudePlanLabel(__claudePlanPayload)', backgroundContext), 'Free');
});

test('Claude plan lookup is scoped to the matching organization', () => {
  backgroundContext.__claudePlanPayload = {
    user: { uuid: '22222222-2222-4222-8222-222222222222', plan_name: 'pro' },
    organizations: [
      { uuid: '11111111-1111-4111-8111-111111111111', subscription_plan: 'free' }
    ]
  };
  backgroundContext.__claudeOrgId = '11111111-1111-4111-8111-111111111111';
  assert.equal(
    vm.runInContext('extractClaudePlanLabelForOrganization(__claudePlanPayload, __claudeOrgId)', backgroundContext),
    'Free'
  );
});

test('Claude usage 403/404 is treated as unavailable, not signed out', () => {
  backgroundContext.__claudeError = {
    status: 403,
    url: 'https://claude.ai/api/organizations/11111111-1111-4111-8111-111111111111/usage'
  };
  assert.equal(vm.runInContext('isClaudeUsageUnavailableError(__claudeError)', backgroundContext), true);
  backgroundContext.__claudeError = { status: 401, url: backgroundContext.__claudeError.url };
  assert.equal(vm.runInContext('isClaudeUsageUnavailableError(__claudeError)', backgroundContext), false);
});

const popupSource = read('popup.js');
if (popupSource.includes("provider === 'claude' && !result.data.ok")) {
  fail('Claude missing usage must not be treated as a login error');
}
if (!popupSource.includes("getClaudeUsageState(result) === 'unavailable'")) {
  fail('Claude unavailable usage state must render a neutral information state');
}
if (!popupSource.includes('hasClaudeNumericUsage(result)')) {
  fail('Claude left/used toggle must be hidden without numeric usage');
}
if (popupSource.includes('mapping-badge')) {
  fail('Codex mapping badge must not be shown in the popup');
}
if (!popupSource.includes("limit.id === 'codex_5h' && limit.availability === 'missing'")) {
  fail('Missing Codex five-hour limit must be hidden from the popup');
}

if (!process.exitCode) console.log('OK: smoke check passed');
