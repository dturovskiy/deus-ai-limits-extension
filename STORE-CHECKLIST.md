# Chrome Web Store checklist

Before submitting:

- [ ] Confirm permissions are limited to `storage`, `chatgpt.com`, and `claude.ai`.
- [ ] Confirm no user-specific Claude organization ID is hardcoded.
- [ ] Confirm privacy policy URL is available.
- [ ] Prepare screenshots in dark and light themes.
- [ ] Explain that the extension reads usage limits from the user's authenticated sessions.
- [ ] State that no data is sent to third-party servers.
- [ ] Test logged-out behavior for both providers.
- [ ] Test Claude organization autodiscovery and manual options fallback.
