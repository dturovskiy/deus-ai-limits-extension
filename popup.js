const stateEl = document.getElementById('state');
const cardsEl = document.getElementById('cards');
const refreshBtn = document.getElementById('refresh');
const langBtn = document.getElementById('lang');
const themeBtn = document.getElementById('theme');
const footerText = document.getElementById('footerText');

const FULL_PAGES = {
  codex: 'https://chatgpt.com/codex/settings/analytics',
  claude: 'https://claude.ai/new?settings=usage'
};

const I18N = {
  uk: {
    title: 'Залишок лімітів',
    loadingTitle: 'Оновлюю',
    updated: 'Оновлено',
    partial: 'Оновлено частково',
    left: 'left',
    used: 'used',
    reset: 'Reset',
    time: 'Час',
    session: 'Сесія',
    week: 'Тиждень',
    fiveHour: '5 годин',
    fail: 'Не вдалося зчитати usage. Перевір логін.',
    claudeAuthRequired: 'Сесія Claude недоступна. Увійдіть у Claude та оновіть.',
    claudeUsageUnavailable: 'Детальні usage-ліміти зараз недоступні для цього акаунта.',
    claudeUsageError: 'Не вдалося отримати usage Claude.',
    open: 'Відкрити',
    codexMissing: 'Ліміт відсутній у відповіді API.',
    codexDuration: 'Тип window визначено автоматично за тривалістю.',
    codexManualHint: 'Застосовано ручний mapping з Options.',
    codexLegacy: 'Застосовано legacy fallback через відсутню тривалість.',
    codexUnknown: 'Тип window не вдалося безпечно визначити.'
  },
  en: {
    title: 'Limits left',
    loadingTitle: 'Refreshing',
    updated: 'Updated',
    partial: 'Partial refresh',
    left: 'left',
    used: 'used',
    reset: 'Reset',
    time: 'Time',
    session: 'Session',
    week: 'Week',
    fiveHour: '5 hours',
    fail: 'Could not read usage. Check login.',
    claudeAuthRequired: 'Claude session is unavailable. Sign in to Claude and refresh.',
    claudeUsageUnavailable: 'Detailed usage limits are currently unavailable for this account.',
    claudeUsageError: 'Could not retrieve Claude usage.',
    open: 'Open',
    codexMissing: 'Limit is absent from the API response.',
    codexDuration: 'Window type was detected automatically from duration.',
    codexManualHint: 'Manual mapping from Options was applied.',
    codexLegacy: 'Legacy fallback was used because duration was unavailable.',
    codexUnknown: 'Window type could not be determined safely.'
  }
};

let lang = localStorage.getItem('deusLang') || 'uk';
let theme = localStorage.getItem('deusTheme') || 'system';
let claudeMode = localStorage.getItem('deusClaudeMode') || 'left';
let lastSnapshot = null;
let tickTimer = null;

refreshBtn.addEventListener('click', () => refreshNow());

langBtn.addEventListener('click', () => {
  lang = lang === 'uk' ? 'en' : 'uk';
  localStorage.setItem('deusLang', lang);
  location.reload();
});

themeBtn.addEventListener('click', () => {
  theme = theme === 'system' ? 'dark' : theme === 'dark' ? 'light' : 'system';
  localStorage.setItem('deusTheme', theme);
  applyTheme();
});

document.addEventListener('click', (event) => {
  const providerTarget = event.target.closest('[data-open-provider]');
  if (providerTarget) {
    event.preventDefault();
    event.stopPropagation();
    openFullPage(providerTarget.getAttribute('data-open-provider'));
    return;
  }

  const toggleTarget = event.target.closest('[data-toggle-claude-mode]');
  if (toggleTarget) {
    event.preventDefault();
    event.stopPropagation();
    claudeMode = claudeMode === 'left' ? 'used' : 'left';
    localStorage.setItem('deusClaudeMode', claudeMode);
    if (lastSnapshot) renderSnapshot(lastSnapshot);
  }
});

document.addEventListener('DOMContentLoaded', () => {
  applyTheme();
  applyStaticLanguage();
  refreshNow();
});

try {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (theme === 'system') applyTheme();
  });
} catch (_) {}

function t(key) {
  return I18N[lang][key] || I18N.uk[key] || key;
}

function applyTheme() {
  const prefersDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const effective = theme === 'system' ? (prefersDark ? 'dark' : 'light') : theme;
  document.documentElement.setAttribute('data-theme', effective);
  if (themeBtn) {
    themeBtn.textContent = theme === 'system' ? '◐' : theme === 'dark' ? '☾' : '☀';
    themeBtn.title = theme === 'system' ? 'Theme: system' : theme === 'dark' ? 'Theme: dark' : 'Theme: light';
  }
}

function applyStaticLanguage() {
  if (langBtn) langBtn.textContent = lang.toUpperCase();
  const title = document.querySelector('[data-i18n="title"]');
  const loadingTitle = document.querySelector('[data-i18n="loadingTitle"]');
  if (title) title.textContent = t('title');
  if (loadingTitle) loadingTitle.textContent = t('loadingTitle');
}

async function refreshNow() {
  setLoading();
  try {
    const response = await chrome.runtime.sendMessage({ type: 'REFRESH_ALL' });
    if (!response || response.ok === false) throw new Error(response?.error?.message || 'Refresh failed.');
    renderSnapshot(response.result);
  } catch (error) {
    renderError(error);
  }
}

function setLoading() {
  stopTicker();
  cardsEl.hidden = true;
  cardsEl.innerHTML = '';
  stateEl.className = 'state loading';
  stateEl.innerHTML = '<div class="spinner"></div><div><strong>' + t('loadingTitle') + '</strong><span></span></div>';
  if (footerText) footerText.textContent = '';
}

function renderSnapshot(snapshot) {
  lastSnapshot = snapshot;

  const results = snapshot.results || [];
  const codex = results.find((item) => item.provider === 'codex');
  const claude = results.find((item) => item.provider === 'claude');
  const allFresh = [codex, claude].every(isProviderFresh);

  stateEl.className = `state${allFresh ? '' : ' error'}`;
  stateEl.innerHTML = allFresh
    ? `<div>✓</div><div><strong>${t('updated')}</strong><span>${formatDateTime(snapshot.capturedAt)}</span></div>`
    : `<div>!</div><div><strong>${t('partial')}</strong><span></span></div>`;

  cardsEl.innerHTML = [renderProvider(codex, 'codex'), renderProvider(claude, 'claude')].join('');
  cardsEl.hidden = false;
  if (footerText) footerText.textContent = '';
  startTicker();
}

function renderProvider(result, provider) {
  const config = provider === 'codex'
    ? { name: 'Codex', subtitle: 'OpenAI', icon: 'icons/provider-codex.png' }
    : { name: 'Claude', subtitle: 'Anthropic', icon: 'icons/provider-claude.png' };

  const tools = renderCardTools(result, provider);

  if (!result || !result.ok || !result.data) {
    const message = provider === 'claude' ? claudeErrorMessage(result) : (result?.error?.message || t('fail'));
    return `
      <article class="card ${provider}">
        <div class="card-head">
          ${renderBrandButton(provider, config)}
          ${tools}
        </div>
        <div class="fail-box">${escapeHtml(message)}</div>
      </article>`;
  }

  if (provider === 'claude' && getClaudeUsageState(result) === 'unavailable') {
    const planLabel = normalizeDisplayPlanLabel(result.data.claudePlanLabel);
    return `
      <article class="card ${provider}">
        <div class="card-head">
          ${renderBrandButton(provider, config)}
          ${tools}
        </div>
        <div class="info-box">
          ${planLabel ? `<strong>Claude ${escapeHtml(planLabel)}</strong>` : ''}
          <span>${t('claudeUsageUnavailable')}</span>
        </div>
      </article>`;
  }

  const limits = result.data.limits || [];
  const visibleLimits = provider === 'codex'
    ? limits.filter((limit) => !(limit.id === 'codex_5h' && limit.availability === 'missing'))
    : limits;
  const limitHtml = visibleLimits.length
    ? visibleLimits.map((limit) => renderLimit(limit, provider)).join('')
    : '<div class="empty">—</div>';

  return `
    <article class="card ${provider}">
      <div class="card-head">
        ${renderBrandButton(provider, config)}
        ${tools}
      </div>
      <div class="limit-list">${limitHtml}</div>
    </article>`;
}

function renderCardTools(result, provider) {
  const updated = `<div class="updated">${formatShortTime(result?.capturedAt || result?.data?.capturedAt)}</div>`;
  if (provider === 'codex') return `<div class="card-tools">${updated}</div>`;
  if (!hasClaudeNumericUsage(result)) return `<div class="card-tools">${updated}</div>`;

  const modeLabel = claudeMode === 'left' ? t('left') : t('used');
  return `
    <div class="card-tools">
      <button type="button" class="mode-toggle" data-toggle-claude-mode title="Claude: ${modeLabel}">${modeLabel}</button>
      ${updated}
    </div>`;
}

function isProviderFresh(result) {
  if (!result || !result.ok || !result.data) return false;
  if (result.provider !== 'claude') return Boolean(result.data.ok);
  return ['available', 'unavailable'].includes(getClaudeUsageState(result));
}

function getClaudeUsageState(result) {
  const explicit = result?.data?.claudeUsageState;
  if (explicit === 'available' || explicit === 'unavailable') return explicit;
  return result?.data?.ok ? 'available' : 'unavailable';
}

function hasClaudeNumericUsage(result) {
  const limits = result?.data?.limits || [];
  return limits.some((limit) =>
    (limit.usedPercent != null && Number.isFinite(Number(limit.usedPercent))) ||
    (limit.remainingPercent != null && Number.isFinite(Number(limit.remainingPercent)))
  );
}

function claudeErrorMessage(result) {
  if (result?.error?.kind === 'auth_required' || result?.error?.status === 401) return t('claudeAuthRequired');
  return t('claudeUsageError');
}

function normalizeDisplayPlanLabel(value) {
  const text = String(value || '').trim();
  return ['Free', 'Pro', 'Max', 'Team', 'Enterprise'].includes(text) ? text : '';
}

function renderBrandButton(provider, config) {
  return `
    <button type="button" class="brand brand-link" data-open-provider="${provider}" title="${t('open')} ${config.name}">
      <img class="brand-icon" src="${config.icon}" alt="${config.name}" />
      <span class="brand-copy">
        <span class="brand-title">${config.name}</span>
        <span class="brand-subtitle">${config.subtitle}</span>
      </span>
    </button>`;
}

function renderLimit(limit, provider) {
  const isClaude = provider === 'claude';
  const value = isClaude && claudeMode === 'used'
    ? limit.usedPercent
    : limit.remainingPercent;
  const caption = isClaude && claudeMode === 'used'
    ? t('used')
    : t('left');

  const label = localizedLimitLabel(limit);
  const tooltip = provider === 'codex' ? codexLimitTooltip(limit) : '';
  const percent = value == null ? '—' : `${round(value)}%`;
  const barWidth = value == null ? 0 : Math.max(0, Math.min(100, value));

  const resetText = limit.resetRaw || '—';
  const countdown = limit.resetAt ? formatCountdown(limit.resetAt) : '—';
  const exactReset = limit.resetAt ? formatDateTime(limit.resetAt) : resetText;

  return `
    <section class="limit" data-reset-at="${escapeAttr(limit.resetAt || '')}" title="${escapeAttr(tooltip)}">
      <div class="limit-top">
        <div class="limit-label">${escapeHtml(label)}</div>
        <div class="left-wrap"><div class="left-big">${percent}</div><div class="left-caption">${caption}</div></div>
      </div>
      <div class="bar"><i style="width:${barWidth}%"></i></div>
      <div class="detail">
        <span>${t('reset')}: <b>${escapeHtml(exactReset)}</b></span>
        <span>${t('time')}: <b class="countdown">${escapeHtml(countdown)}</b></span>
      </div>
    </section>`;
}

function codexLimitTooltip(limit) {
  if (limit.availability === 'missing') return t('codexMissing');
  if (limit.classificationConfidence === 'duration') return t('codexDuration');
  if (limit.classificationConfidence === 'manual') return t('codexManualHint');
  if (limit.classificationConfidence === 'legacy') return t('codexLegacy');
  return t('codexUnknown');
}

function localizedLimitLabel(limit) {
  if (limit.id.includes('5h')) return t('fiveHour');
  if (limit.id.includes('session')) return t('session');
  if (limit.id.includes('weekly')) return t('week');
  return limit.label;
}

function openFullPage(provider) {
  const url = FULL_PAGES[provider];
  if (!url) return;
  chrome.tabs.create({ url, active: true });
}

function renderError(error) {
  stopTicker();
  cardsEl.hidden = true;
  stateEl.className = 'state error';
  stateEl.innerHTML = `<div>!</div><div><strong>${t('partial')}</strong><span>${escapeHtml(error?.message || String(error))}</span></div>`;
  if (footerText) footerText.textContent = '';
}

function startTicker() {
  stopTicker();
  tickTimer = setInterval(() => {
    document.querySelectorAll('[data-reset-at]').forEach((el) => {
      const resetAt = el.getAttribute('data-reset-at');
      const countdownEl = el.querySelector('.countdown');
      if (resetAt && countdownEl) countdownEl.textContent = formatCountdown(resetAt);
    });
  }, 1000);
}

function stopTicker() {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
}

function formatCountdown(iso) {
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return '—';
  const diff = target - Date.now();
  if (diff <= 0) return 'now';
  const totalMinutes = Math.floor(diff / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '—';
  return new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
}

function formatShortTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(date);
}

function round(value) {
  return Math.round(Number(value));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll('`', '&#096;');
}
