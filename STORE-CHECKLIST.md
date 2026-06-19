# Chrome Web Store Checklist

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

- Prepare 128x128 icon and promotional screenshots.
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
