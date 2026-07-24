# Changelog

## 0.18.0

- Detect Codex 5-hour and weekly windows from duration metadata instead of fixed primary/secondary roles.
- Support seconds, minutes, hours, and days duration field variants with tolerant 4–6 hour and 6–8 day ranges.
- Add Auto, Standard, and Swapped Codex mapping modes in Options.
- Keep the weekly Codex row visible, but hide the 5-hour row when OpenAI does not return that limit; it reappears automatically when available.
- Add Codex mapping metadata, unobtrusive tooltips, and parser smoke coverage for single, swapped, approximate, unknown, and reset-only windows.
- Bump snapshot schema version to 18.

## 0.17.0

Initial public-ready release.

- Codex usage limit support.
- Claude usage limit support.
- Direct browser-side refresh.
- Claude organization autodiscovery with Options fallback.
- Dark/light/system theme toggle.
- Claude `left` / `used` display mode.
- Clickable provider headers.
- Local-first privacy model.
- Minimal Chrome permissions.
