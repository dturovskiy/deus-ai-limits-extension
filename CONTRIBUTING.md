# Contributing

Contributions are welcome if they keep the extension small, local-first, and permission-minimal.

## Rules

- Do not add analytics or telemetry.
- Do not add a backend dependency.
- Do not request broad host permissions.
- Do not persist cookies, access tokens, or authorization headers.
- Keep provider-specific account IDs out of source code.
- Run the smoke check before opening a pull request:

```bash
npm run smoke
```

## Development

This project is a plain Chrome MV3 extension. There is no build step for normal development.
