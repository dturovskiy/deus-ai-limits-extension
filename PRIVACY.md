# Privacy Policy

Deus AI Limits Extension is a local browser extension for viewing usage-limit information from signed-in ChatGPT/Codex and Claude sessions.

## Data handled by the extension

The extension may read usage-limit data returned by:

- `chatgpt.com`
- `claude.ai`

This can include percentage usage/remaining values and reset times.

## Data not collected

The extension does not collect, sell, share, or transmit user data to any third-party server controlled by this project.

The extension does not include analytics, telemetry, advertising, tracking pixels, or remote logging.

## Authentication data

The extension uses the browser's existing signed-in sessions for ChatGPT/Codex and Claude.

Authentication cookies are managed by Chrome and are not copied into extension storage.

When ChatGPT exposes a session access token to the signed-in browser session, the extension may use that token in memory inside the background service worker to request Codex usage data. The token is not persisted.

## Local storage

The extension uses Chrome extension storage and `localStorage` for local preferences only, such as:

- theme;
- language;
- Claude display mode;
- optional Claude organization override.

## Contact

Open an issue in the GitHub repository for privacy-related questions or removal requests.
