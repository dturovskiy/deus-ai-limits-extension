const STORAGE_KEY = 'claudeOrganizationId';
const input = document.getElementById('claudeOrg');
const statusEl = document.getElementById('status');
const saveBtn = document.getElementById('save');
const clearBtn = document.getElementById('clear');
const discoverBtn = document.getElementById('discover');

init();

saveBtn.addEventListener('click', save);
clearBtn.addEventListener('click', clearValue);
discoverBtn.addEventListener('click', discover);

async function init() {
  const data = await chrome.storage.local.get([STORAGE_KEY]);
  input.value = data[STORAGE_KEY] || '';
  setStatus(input.value ? 'Saved Claude organization ID loaded.' : 'No Claude organization ID saved yet.');
}

async function save() {
  const id = extractOrganizationId(input.value);
  if (!id) {
    setStatus('Paste a valid Claude organization UUID or full /usage URL.');
    return;
  }
  await chrome.storage.local.set({ [STORAGE_KEY]: id });
  input.value = id;
  setStatus('Saved. Reopen the popup or press refresh there.');
}

async function clearValue() {
  await chrome.storage.local.remove([STORAGE_KEY]);
  input.value = '';
  setStatus('Cleared. The extension will try autodiscovery again.');
}

async function discover() {
  setStatus('Trying Claude organization autodiscovery...');
  try {
    const response = await chrome.runtime.sendMessage({ type: 'DISCOVER_CLAUDE_ORG' });
    if (!response || response.ok === false) throw new Error(response?.error?.message || 'Autodiscovery failed.');
    const id = response.result?.organizationId;
    if (!id) throw new Error('No organization ID returned.');
    input.value = id;
    setStatus(`Found and saved: ${id}`);
  } catch (error) {
    setStatus(`Autodiscovery failed: ${error?.message || String(error)}\nOpen Claude usage once, copy the organization UUID from the usage request URL, then paste it here.`);
  }
}

function extractOrganizationId(value) {
  const match = String(value || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0].toLowerCase() : '';
}

function setStatus(message) {
  statusEl.textContent = message;
}
