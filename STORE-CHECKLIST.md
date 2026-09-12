# Chrome Web Store Checklist

This file tracks store submission only. Unfinished architecture and engineering
work is tracked separately in `TECHNICAL-CHECKLIST.md`.

## Ready

- Minimal permissions.
- No remote code.
- No analytics.
- No external backend.
- No token/cookie persistence.
- Local Options fallback for Claude organization setup.
- Smoke check script.
- Privacy policy text in repository.

## Before submission

- Prepare Chrome Web Store upload images from `docs/screenshots/deus-ai-limits-light.png` and `docs/screenshots/deus-ai-limits-dark.png`.
- Fill Chrome Web Store privacy fields.
- Add a public privacy policy URL.
- Use unlisted visibility for the first review if preferred.
- Provide reviewer instructions:
  - sign into ChatGPT/Codex;
  - sign into Claude;
  - open extension popup;
  - use Options if Claude organization autodiscovery fails.

## Store description draft

Deus AI Limits is a lightweight browser-side toolbar popup for checking Codex and Claude usage limits from your signed-in browser sessions.

It runs locally in Chrome, does not use an external backend, and does not send usage data to third-party servers controlled by this project.

This is not an official OpenAI, ChatGPT, Codex, Anthropic, or Claude product.

## Screenshot sources

- `docs/screenshots/deus-ai-limits-light.png`
- `docs/screenshots/deus-ai-limits-dark.png`

These are README/source screenshots. Export final Chrome Web Store upload dimensions separately during Store submission.
