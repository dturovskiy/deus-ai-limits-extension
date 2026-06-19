# Security

## Data handling

- No remote code execution.
- No `eval`.
- No external analytics.
- No external backend.
- No token persistence.

ChatGPT access tokens, when needed for Codex usage, are used only in memory by the background service worker.

## Reporting issues

Open a GitHub issue with reproduction steps. Do not include cookies, authorization headers, session tokens, or raw browser profile data.
