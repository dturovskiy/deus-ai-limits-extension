# Deus AI Limits

Chrome extension popup for Codex and Claude usage limits.

## Features

- Direct background refresh from usage endpoints.
- No usage tabs required.
- Codex 5-hour and weekly limits.
- Claude session and weekly limits.
- Claude display toggle: `left` or `used`.
- Dark / light / system theme toggle.
- Provider header click opens the full official usage page.

## Permissions

```json
{
  "permissions": ["storage"],
  "host_permissions": [
    "https://chatgpt.com/*",
    "https://claude.ai/*"
  ]
}
```

The extension uses host permissions only to request the same authenticated usage endpoints that the official pages use.

## Claude organization setup

The extension tries to discover your Claude organization ID automatically.

If that fails:

1. Open the extension options page.
2. Paste either your Claude organization UUID or the full Claude `/usage` request URL from DevTools Network.
3. Save.

The organization ID is stored locally in Chrome extension storage. It is not a password, token, or cookie.

## Security model

- No external server.
- No analytics.
- No remote code.
- No token/cookie persistence.
- ChatGPT access token is requested from the local ChatGPT session endpoint and used only in memory for the Codex usage request.
- Claude organization ID is stored locally only because Claude usage URLs are organization-scoped.

## Local install

1. Open `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this extension folder.
5. Pin the extension.

You must be logged in to ChatGPT/Codex and Claude in the same Chrome profile.

## Development check

```bash
npm run smoke
```
