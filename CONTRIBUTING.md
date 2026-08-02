# Contributing

## Development

```powershell
cd D:\Codex-Aggregation-Lite
npm install
npm run typecheck
npm test
npm run build
```

Keep provider credentials out of source files, tests, logs, issues, and pull requests. Use environment variables for local upstream API keys.

## Pull requests

- Keep changes focused and explain the user-visible behavior.
- Add or update tests for protocol, routing, configuration, or security changes.
- Run typecheck, tests, and build before opening a pull request.
- Do not commit `data/`, `.env`, `node_modules/`, `dist/`, or log files.
