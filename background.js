const CODEX_SESSION_URL = 'https://chatgpt.com/api/auth/session';
const CODEX_USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
const CODEX_WINDOW_MAPPING_STORAGE_KEY = 'codexWindowMappingMode';
const CODEX_WINDOW_MAPPING_MODES = new Set(['auto', 'primary_5h', 'primary_weekly']);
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
    schemaVersion: 19,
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
    const [json, stored] = await Promise.all([
      fetchCodexUsage(),
      chrome.storage.local.get([CODEX_WINDOW_MAPPING_STORAGE_KEY])
    ]);
    const mappingMode = normalizeCodexWindowMappingMode(stored?.[CODEX_WINDOW_MAPPING_STORAGE_KEY]);
    const parsed = parseCodexLimits(json, mappingMode);
    return makeProviderResult('codex', 'Codex', parsed.limits, {
      codexWindowMapping: parsed.metadata
    });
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
  let context;
  try {
    context = await getClaudeOrganizationContext();
  } catch (error) {
    if (error?.status === 401) error.kind = 'auth_required';
    return makeProviderError('claude', 'Claude', error);
  }

  const usageUrl = makeClaudeUsageUrl(context.organizationId);
  try {
    const json = await fetchJson(usageUrl, {
      credentials: 'include',
      headers: { 'accept': 'application/json' }
    });
    const limits = parseClaudeLimits(json);
    const usageAvailable = limits.some((limit) => limit.ok);
    let planLabel = extractClaudePlanLabel(json) || context.planLabel || null;

    if (!usageAvailable) {
      planLabel = await discoverClaudePlanLabelForOrganization(context.organizationId) || planLabel;
    }

    return makeProviderResult('claude', 'Claude', limits, {
      claudeUsageState: usageAvailable ? 'available' : 'unavailable',
      claudePlanLabel: planLabel,
      claudeUsageReason: usageAvailable ? null : 'not_exposed'
    });
  } catch (error) {
    if (error?.status === 401) {
      error.kind = 'auth_required';
      return makeProviderError('claude', 'Claude', error);
    }

    if (isClaudeUsageUnavailableError(error)) {
      const planLabel = context.planLabel || await discoverClaudePlanLabelForOrganization(context.organizationId);
      return makeProviderResult('claude', 'Claude', [], {
        claudeUsageState: 'unavailable',
        claudePlanLabel: planLabel,
        claudeUsageReason: `http_${error.status}`
      });
    }

    error.kind = 'usage_error';
    return makeProviderError('claude', 'Claude', error);
  }
}

async function getClaudeOrganizationContext() {
  const stored = await chrome.storage.local.get([CLAUDE_ORG_STORAGE_KEY]);
  const storedId = normalizeOrganizationId(stored?.[CLAUDE_ORG_STORAGE_KEY]);
  if (storedId) {
    return { organizationId: storedId, planLabel: null, sourceUrl: 'storage' };
  }

  const discovered = await discoverClaudeOrganizationId();
  const organizationId = normalizeOrganizationId(discovered?.organizationId);
  if (!organizationId) {
    throw new Error('Claude organization ID not found. Open extension options and save it manually.');
  }

  await chrome.storage.local.set({ [CLAUDE_ORG_STORAGE_KEY]: organizationId });
  return {
    organizationId,
    planLabel: normalizeClaudePlanLabel(discovered?.planLabel),
    sourceUrl: discovered?.sourceUrl || null
  };
}

async function getClaudeOrganizationId() {
  const context = await getClaudeOrganizationContext();
  return context.organizationId;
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
        return { organizationId, sourceUrl: url, planLabel: extractClaudePlanLabel(json) };
      }
      errors.push(`${url}: no organization id in response`);
    } catch (error) {
      errors.push(`${url}: ${error?.message || String(error)}`);
    }
  }

  throw new Error(`Claude organization autodiscovery failed. ${errors.slice(0, 2).join(' | ')}`);
}

async function discoverClaudePlanLabelForOrganization(organizationId) {
  const expectedId = normalizeOrganizationId(organizationId);
  if (!expectedId) return null;

  for (const url of CLAUDE_DISCOVERY_URLS) {
    try {
      const json = await fetchJson(url, {
        credentials: 'include',
        headers: { 'accept': 'application/json' }
      });
      const planLabel = extractClaudePlanLabelForOrganization(json, expectedId);
      if (planLabel) return planLabel;
    } catch (_) {}
  }

  return null;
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

function extractClaudePlanLabel(value) {
  const planKeys = new Set([
    'plan', 'planname', 'plantype', 'accountplan',
    'subscriptionplan', 'subscriptiontype',
    'billingplan', 'billingtype', 'ratelimittier'
  ]);
  let found = null;

  function visit(node, depth = 0) {
    if (found || !node || typeof node !== 'object' || depth > 5) return;
    for (const [key, child] of Object.entries(node)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (planKeys.has(normalizedKey)) {
        const label = normalizeClaudePlanLabel(child);
        if (label) {
          found = label;
          return;
        }
      }
      if (child && typeof child === 'object') visit(child, depth + 1);
      if (found) return;
    }
  }

  visit(value);
  return found;
}

function normalizeClaudePlanLabel(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (!text) return null;
  const plans = [
    ['enterprise', 'Enterprise'],
    ['team', 'Team'],
    ['max', 'Max'],
    ['pro', 'Pro'],
    ['free', 'Free']
  ];
  for (const [token, label] of plans) {
    const rx = new RegExp(`(^|[^a-z])${token}([^a-z]|$)`);
    if (rx.test(text)) return label;
  }
  return null;
}

function extractClaudePlanLabelForOrganization(value, organizationId) {
  const expectedId = normalizeOrganizationId(organizationId);
  if (!expectedId) return null;
  let found = null;

  function visit(node, depth = 0) {
    if (found || !node || typeof node !== 'object' || depth > 5) return;
    if (!Array.isArray(node)) {
      const nodeIds = [node.uuid, node.id, node.organization_id, node.organizationId]
        .map(normalizeOrganizationId)
        .filter(Boolean);
      if (nodeIds.includes(expectedId)) {
        found = extractClaudePlanLabel(node);
        if (found) return;
      }
    }

    for (const child of Object.values(node)) {
      if (child && typeof child === 'object') visit(child, depth + 1);
      if (found) return;
    }
  }

  visit(value);
  return found;
}

function makeClaudeUsageUrl(organizationId) {
  return `https://claude.ai/api/organizations/${encodeURIComponent(organizationId)}/usage`;
}

function isClaudeUsageUnavailableError(error) {
  const status = Number(error?.status);
  const url = String(error?.url || '');
  return [403, 404].includes(status) && /\/api\/organizations\/[^/]+\/usage(?:$|[?#])/.test(url);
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

function makeProviderResult(provider, providerName, limits, metadata = {}) {
  return {
    provider,
    providerName,
    ok: true,
    capturedAt: new Date().toISOString(),
    data: {
      ok: limits.some((limit) => limit.ok),
      provider,
      capturedAt: new Date().toISOString(),
      limits,
      ...metadata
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

function parseCodexLimits(json, requestedMappingMode = 'auto') {
  const rate = json?.rate_limit || {};
  const mappingMode = normalizeCodexWindowMappingMode(requestedMappingMode);
  const windows = [
    makeCodexWindowDescriptor('primary', rate.primary_window),
    makeCodexWindowDescriptor('secondary', rate.secondary_window)
  ].filter((window) => window.present);
  const assignments = { five_hour: null, weekly: null };

  if (mappingMode === 'auto') {
    for (const window of windows) {
      if (window.detectedClassification === 'unknown') continue;
      window.classification = window.detectedClassification;
      window.classificationConfidence = 'duration';
      if (!assignments[window.classification]) {
        assignments[window.classification] = window;
        window.assignedLimitId = codexLimitIdForClassification(window.classification);
      }
    }

    // When exactly one window is identified by duration and the other has no
    // duration metadata at all, infer the complementary canonical window.
    if (windows.length === 2) {
      const durationAssigned = windows.filter(
        (window) => window.classificationConfidence === 'duration' && window.assignedLimitId
      );
      const unknownWithoutDuration = windows.filter(
        (window) => window.classification === 'unknown' && window.durationSeconds == null
      );

      if (durationAssigned.length === 1 && unknownWithoutDuration.length === 1) {
        const knownClassification = durationAssigned[0].classification;
        const inferredClassification = knownClassification === 'five_hour' ? 'weekly' : 'five_hour';
        const inferredWindow = unknownWithoutDuration[0];

        if (!assignments[inferredClassification]) {
          inferredWindow.classification = inferredClassification;
          inferredWindow.classificationConfidence = 'legacy';
          inferredWindow.assignedLimitId = codexLimitIdForClassification(inferredClassification);
          assignments[inferredClassification] = inferredWindow;
        }
      }

      // Use the historical role mapping only for windows with no duration
      // metadata, and never overwrite a duration-based assignment.
      for (const window of windows) {
        if (window.classification !== 'unknown' || window.durationSeconds != null) continue;
        const legacyClassification = window.windowRole === 'primary' ? 'five_hour' : 'weekly';
        if (assignments[legacyClassification]) continue;
        window.classification = legacyClassification;
        window.classificationConfidence = 'legacy';
        window.assignedLimitId = codexLimitIdForClassification(legacyClassification);
        assignments[legacyClassification] = window;
      }
    }
  } else {
    for (const window of windows) {
      const classification = mappingMode === 'primary_5h'
        ? (window.windowRole === 'primary' ? 'five_hour' : 'weekly')
        : (window.windowRole === 'primary' ? 'weekly' : 'five_hour');
      window.classification = classification;
      window.classificationConfidence = 'manual';
      window.assignedLimitId = codexLimitIdForClassification(classification);
      if (!assignments[classification]) assignments[classification] = window;
    }
  }

  const limits = [
    makeCodexLimit('five_hour', assignments.five_hour, mappingMode),
    makeCodexLimit('weekly', assignments.weekly, mappingMode)
  ];
  const confidences = windows
    .filter((window) => window.assignedLimitId)
    .map((window) => window.classificationConfidence);

  return {
    limits,
    metadata: {
      mode: mappingMode,
      strategy: summarizeCodexMappingStrategy(confidences),
      windows: windows.map(({ raw, present, ...metadata }) => metadata),
      unassignedWindowCount: windows.filter((window) => !window.assignedLimitId).length
    }
  };
}

function normalizeCodexWindowMappingMode(value) {
  return CODEX_WINDOW_MAPPING_MODES.has(value) ? value : 'auto';
}

function makeCodexWindowDescriptor(windowRole, rawWindow) {
  const raw = rawWindow && typeof rawWindow === 'object' ? rawWindow : {};
  const duration = readCodexWindowDuration(raw);
  return {
    windowRole,
    raw,
    present: Object.keys(raw).length > 0,
    durationSeconds: duration.seconds,
    durationField: duration.field,
    detectedClassification: classifyCodexWindowDuration(duration.seconds),
    classification: 'unknown',
    classificationConfidence: 'unknown',
    assignedLimitId: null,
    source: `codex.${windowRole}_window`
  };
}

function readCodexWindowDuration(window) {
  const multipliers = {
    limitwindowseconds: 1,
    limitwindowdurationseconds: 1,
    windowdurationseconds: 1,
    windowsizeseconds: 1,
    windowlengthseconds: 1,
    windowseconds: 1,
    durationseconds: 1,
    limitwindowmins: 60,
    limitwindowminutes: 60,
    limitwindowdurationmins: 60,
    limitwindowdurationminutes: 60,
    windowdurationmins: 60,
    windowdurationminutes: 60,
    windowsizemins: 60,
    windowsizeminutes: 60,
    windowlengthmins: 60,
    windowlengthminutes: 60,
    windowmins: 60,
    windowminutes: 60,
    durationmins: 60,
    durationminutes: 60,
    limitwindowhours: 3600,
    limitwindowdurationhours: 3600,
    windowdurationhours: 3600,
    windowsizehours: 3600,
    windowlengthhours: 3600,
    windowhours: 3600,
    durationhours: 3600,
    limitwindowdays: 86400,
    limitwindowdurationdays: 86400,
    windowdurationdays: 86400,
    windowsizedays: 86400,
    windowlengthdays: 86400,
    windowdays: 86400,
    durationdays: 86400
  };
  const candidates = [];

  function visit(node, path = '', depth = 0) {
    if (!node || typeof node !== 'object' || depth > 3) return;
    for (const [key, value] of Object.entries(node)) {
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      const fieldPath = path ? `${path}.${key}` : key;
      const multiplier = multipliers[normalizedKey];
      if (multiplier) {
        const numeric = numberOrNull(value);
        if (numeric != null && numeric > 0) {
          candidates.push({ seconds: numeric * multiplier, field: fieldPath, depth });
        }
      }
      if (value && typeof value === 'object') visit(value, fieldPath, depth + 1);
    }
  }

  visit(window);
  candidates.sort((a, b) => a.depth - b.depth);
  return candidates[0] || { seconds: null, field: null };
}

function classifyCodexWindowDuration(durationSeconds) {
  const seconds = numberOrNull(durationSeconds);
  if (seconds == null) return 'unknown';
  if (seconds >= 4 * 3600 && seconds <= 6 * 3600) return 'five_hour';
  if (seconds >= 6 * 86400 && seconds <= 8 * 86400) return 'weekly';
  return 'unknown';
}

function codexLimitIdForClassification(classification) {
  return classification === 'five_hour' ? 'codex_5h' : 'codex_weekly';
}

function makeCodexLimit(classification, window, mappingMode) {
  const isFiveHour = classification === 'five_hour';
  const id = isFiveHour ? 'codex_5h' : 'codex_weekly';
  const label = isFiveHour ? '5-hour limit' : 'Weekly limit';

  if (!window) {
    return makeLimit({
      id,
      label,
      usedPercent: null,
      resetAt: null,
      source: `codex.missing.${classification}`,
      availability: 'missing',
      windowRole: null,
      durationSeconds: null,
      durationField: null,
      classification,
      classificationConfidence: 'unknown',
      mappingMode
    });
  }

  return makeLimit({
    id,
    label,
    usedPercent: numberOrNull(window.raw.used_percent),
    resetAt: parseUnixOrRelative(window.raw.reset_at, window.raw.reset_after_seconds),
    source: window.source,
    availability: 'present',
    windowRole: window.windowRole,
    durationSeconds: window.durationSeconds,
    durationField: window.durationField,
    classification,
    classificationConfidence: window.classificationConfidence,
    mappingMode
  });
}

function summarizeCodexMappingStrategy(confidences) {
  const unique = new Set(confidences);
  if (unique.has('manual')) return 'manual';
  if (unique.has('duration') && unique.has('legacy')) return 'mixed';
  if (unique.has('duration')) return 'duration';
  if (unique.has('legacy')) return 'legacy';
  return 'unknown';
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

function makeLimit({ id, label, usedPercent, resetAt, source, ...metadata }) {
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
    source,
    ...metadata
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
    status: error?.status || null,
    kind: error?.kind || null
  };
}
