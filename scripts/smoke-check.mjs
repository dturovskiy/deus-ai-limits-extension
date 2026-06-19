import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const fail = (message) => {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
};

const manifest = JSON.parse(read('manifest.json'));
if (manifest.manifest_version !== 3) fail('manifest_version must be 3');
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

if (!process.exitCode) console.log('OK: smoke check passed');
