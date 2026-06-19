const CODEX_SESSION_URL = 'https://chatgpt.com/api/auth/session';
const CODEX_USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
const CLAUDE_ORG_STORAGE_KEY = 'claudeOrganizationId';
const CLAUDE_DISCOVERY_URLS = [
  'https://claude.ai/api/organizations',
  'https://claude.ai/api/organizations?include_deleted=false',
  'https://claude.ai/api/bootstrap'
];

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'REFRESH_ALL') {
    refreshAll()
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({ ok: false, error: serializeError(error) }));
    return true;
  }

  if (message.type === 'DISCOVER_CLAUDE_ORG') {
    discoverClaudeOrganizationId()
      .then(async (result) => {
        if (result?.organizationId) {
          await chrome.storage.local.set({ [CLAUDE_ORG_STORAGE_KEY]: result.organizationId });
        }
        sendResponse({ ok: true, result });
      })
      .catch((error) => sendResponse({ ok: false, error: serializeError(error) }));
    return true;
  }

  return false;
});

async function refreshAll() {
  const startedAt = new Date().toISOString();
  const results = await Promise.all([refreshCodex(), refreshClaude()]);

  const snapshot = {
    schemaVersion: 17,
    source: 'direct-usage-api',
    startedAt,
    capturedAt: new Date().toISOString(),
    results
  };

  await chrome.storage.local.set({ lastSnapshot: snapshot });
  return snapshot;
}

async function refreshCodex() {
  try {
    const json = await fetchCodexUsage();
    const limits = parseCodexLimits(json);
    return makeProviderResult('codex', 'Codex', limits);
  } catch (error) {
    return makeProviderError('codex', 'Codex', error);
  }
}

async function fetchCodexUsage() {
  try {
    return await fetchJson(CODEX_USAGE_URL, {
      credentials: 'include',
      headers: {
        'accept': 'application/json',
        'oai-language': navigator.language || 'en-US'
      }
    });
  } catch (firstError) {
    const status = firstError?.status;
    if (status && ![401, 403].includes(status)) throw firstError;

    const session = await fetchJson(CODEX_SESSION_URL, {
      credentials: 'include',
      headers: { 'accept': 'application/json' }
    });

    const accessToken =
      session?.accessToken ||
      session?.access_token ||
      session?.token ||
      session?.user?.accessToken ||
      null;

    if (!accessToken) {
      throw new Error('Codex auth failed: open chatgpt.com once and make sure you are logged in.');
    }

    return fetchJson(CODEX_USAGE_URL, {
      credentials: 'include',
      headers: {
        'accept': 'application/json',
        'authorization': `Bearer ${accessToken}`,
        'oai-language': navigator.language || 'en-US'
      }
    });
  }
}

async function refreshClaude() {
  try {
    const organizationId = await getClaudeOrganizationId();
    const usageUrl = makeClaudeUsageUrl(organizationId);
    const json = await fetchJson(usageUrl, {
      credentials: 'include',
      headers: { 'accept': 'application/json' }
    });
    const limits = parseClaudeLimits(json);
    return makeProviderResult('claude', 'Claude', limits);
  } catch (error) {
    return makeProviderError('claude', 'Claude', error);
  }
}

async function getClaudeOrganizationId() {
  const stored = await chrome.storage.local.get([CLAUDE_ORG_STORAGE_KEY]);
  const storedId = normalizeOrganizationId(stored?.[CLAUDE_ORG_STORAGE_KEY]);
  if (storedId) return storedId;

  const discovered = await discoverClaudeOrganizationId();
  const organizationId = normalizeOrganizationId(discovered?.organizationId);
  if (!organizationId) {
    throw new Error('Claude organization ID not found. Open extension options and save it manually.');
  }

  await chrome.storage.local.set({ [CLAUDE_ORG_STORAGE_KEY]: organizationId });
  return organizationId;
}

async function discoverClaudeOrganizationId() {
  const errors = [];

  for (const url of CLAUDE_DISCOVERY_URLS) {
    try {
      const json = await fetchJson(url, {
        credentials: 'include',
        headers: { 'accept': 'application/json' }
      });
      const organizationId = extractClaudeOrganizationId(json);
      if (organizationId) {
        return { organizationId, sourceUrl: url };
      }
      errors.push(`${url}: no organization id in response`);
    } catch (error) {
      errors.push(`${url}: ${error?.message || String(error)}`);
    }
  }

  throw new Error(`Claude organization autodiscovery failed. ${errors.slice(0, 2).join(' | ')}`);
}

function extractClaudeOrganizationId(value) {
  const candidates = [];

  function visit(node, path = '') {
    if (!node || typeof node !== 'object') return;

    if (Array.isArray(node)) {
      for (let index = 0; index < node.length; index += 1) visit(node[index], `${path}[${index}]`);
      return;
    }

    const possible = [node.uuid, node.id, node.organization_id, node.organizationId]
      .map(normalizeOrganizationId)
      .filter(Boolean);

    for (const id of possible) {
      const statusText = String(node.status || node.state || node.role || '').toLowerCase();
      const disabled = node.deleted === true || node.disabled === true || statusText.includes('deleted') || statusText.includes('disabled');
      candidates.push({ id, disabled, path });
    }

    for (const [key, child] of Object.entries(node)) visit(child, path ? `${path}.${key}` : key);
  }

  visit(value);
  const active = candidates.find((candidate) => !candidate.disabled);
  return active?.id || candidates[0]?.id || null;
}

function normalizeOrganizationId(value) {
  const text = String(value || '').trim();
  const match = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0].toLowerCase() : null;
}

function makeClaudeUsageUrl(organizationId) {
  return `https://claude.ai/api/organizations/${encodeURIComponent(organizationId)}/usage`;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    method: 'GET',
    cache: 'no-store',
    ...options,
    headers: {
      'accept': 'application/json',
      ...(options.headers || {})
    }
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const error = new Error(`HTTP ${response.status} from ${new URL(url).hostname}${text ? `: ${text.slice(0, 180)}` : ''}`);
    error.status = response.status;
    error.url = url;
    throw error;
  }

  return response.json();
}

function makeProviderResult(provider, providerName, limits) {
  return {
    provider,
    providerName,
    ok: true,
    capturedAt: new Date().toISOString(),
    data: {
      ok: limits.some((limit) => limit.ok),
      provider,
      capturedAt: new Date().toISOString(),
      limits
    }
  };
}

function makeProviderError(provider, providerName, error) {
  return {
    provider,
    providerName,
    ok: false,
    capturedAt: new Date().toISOString(),
    error: serializeError(error)
  };
}

function parseCodexLimits(json) {
  const rate = json?.rate_limit || {};
  const primary = rate.primary_window || {};
  const secondary = rate.secondary_window || {};

  return [
    makeLimit({
      id: 'codex_5h',
      label: '5-hour limit',
      usedPercent: numberOrNull(primary.used_percent),
      resetAt: parseUnixOrRelative(primary.reset_at, primary.reset_after_seconds),
      source: 'codex.primary_window'
    }),
    makeLimit({
      id: 'codex_weekly',
      label: 'Weekly limit',
      usedPercent: numberOrNull(secondary.used_percent),
      resetAt: parseUnixOrRelative(secondary.reset_at, secondary.reset_after_seconds),
      source: 'codex.secondary_window'
    })
  ];
}

function parseClaudeLimits(json) {
  const session = findClaudeLimit(json, 'session', json?.five_hour);
  const weekly = findClaudeLimit(json, 'weekly_all', json?.seven_day);

  return [
    makeLimit({
      id: 'claude_session',
      label: 'Current session',
      usedPercent: session.usedPercent,
      resetAt: parseIsoOrNull(session.resetAt),
      source: 'claude.session'
    }),
    makeLimit({
      id: 'claude_weekly',
      label: 'Weekly limits',
      usedPercent: weekly.usedPercent,
      resetAt: parseIsoOrNull(weekly.resetAt),
      source: 'claude.weekly'
    })
  ];
}

function findClaudeLimit(json, kind, directObject) {
  const fromLimits = Array.isArray(json?.limits)
    ? json.limits.find((item) => item.kind === kind || item.group === kind)
    : null;

  if (fromLimits) {
    return {
      usedPercent: numberOrNull(fromLimits.percent),
      resetAt: fromLimits.resets_at || null
    };
  }

  return {
    usedPercent: numberOrNull(directObject?.utilization),
    resetAt: directObject?.resets_at || null
  };
}

function makeLimit({ id, label, usedPercent, resetAt, source }) {
  const used = clampPercent(usedPercent);
  const remaining = used == null ? null : clampPercent(100 - used);

  return {
    id,
    label,
    ok: used != null || Boolean(resetAt),
    usedPercent: used,
    remainingPercent: remaining,
    percentMode: 'used',
    resetRaw: resetAt || null,
    resetAt: resetAt || null,
    resetConfidence: resetAt ? 'api' : 'none',
    source
  };
}

function parseUnixOrRelative(resetAt, resetAfterSeconds) {
  const unix = numberOrNull(resetAt);
  if (unix != null && unix > 0) {
    const ms = unix > 10_000_000_000 ? unix : unix * 1000;
    return new Date(ms).toISOString();
  }

  const rel = numberOrNull(resetAfterSeconds);
  if (rel != null && rel > 0) {
    return new Date(Date.now() + rel * 1000).toISOString();
  }

  return null;
}

function parseIsoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function clampPercent(value) {
  if (value == null || Number.isNaN(value)) return null;
  return Math.max(0, Math.min(100, Number(value)));
}

function serializeError(error) {
  return {
    name: error?.name || 'Error',
    message: error?.message || String(error || 'Unknown error'),
    status: error?.status || null
  };
}
