# Active Technical Checklist

This is the single tracker for unfinished technical work in the extension.
Chrome Web Store submission tasks remain in `STORE-CHECKLIST.md`; they are a
separate release procedure and do not implicitly block the work below.

## P1 - Split The Background Service Worker By Responsibility

- [ ] Characterize the current `background.js` behavior with focused fixtures
  for Codex and Claude authentication, organization discovery, HTTP outcomes,
  parsing, normalization, provider errors, and combined refresh orchestration.
- [ ] Record the intended module graph before moving code: keep the service
  worker entry point thin and separate provider integrations, shared HTTP,
  domain/result models, parsing, and normalization by responsibility.
- [ ] Extract one responsibility at a time without changing popup messages,
  stored settings, provider semantics, permissions, host access, or privacy
  behavior.
- [ ] If the worker uses ECMAScript modules, declare the background worker type
  explicitly in `manifest.json` and verify Chrome Manifest V3 startup rather
  than relying on `package.json` module settings.
- [ ] Update packaging and `scripts/smoke-check.mjs` to discover, include, parse,
  and validate the complete background module graph instead of assuming one
  classic `background.js` file.
- [ ] Keep remote code, analytics, token/cookie persistence, and new permissions
  out of the refactor.
- [ ] Validate clean-profile startup, Codex refresh, Claude organization
  autodiscovery, the Options fallback, partial-provider failure, popup refresh,
  and the final packaged archive before marking the decomposition complete.

