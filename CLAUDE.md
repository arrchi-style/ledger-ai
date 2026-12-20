# Notes for AI coding agents

Keep command output and file reads small: every line that lands in the context costs tokens.

## Checks

- Run `npm run check:quiet` (lint, test and typecheck for every project). It prints one line
  when everything passes and only the failing tests and errors otherwise, plus the path of the
  full log. Pass nx flags after `--`, e.g. `npm run check:quiet -- --projects=api`.
- Read the full log only when the trimmed output does not show the cause, and then with
  `grep -n -A10 "<test name>"` or `tail`, not the whole file.
- Never add `--output-style=static` to a bare nx command without filtering it: one run is
  about 11 KB of output, against under 100 bytes from `check:quiet`.
- e2e (Playwright) runs only when asked. On a failure read the error and its
  `error-context.md`, not the trace or the HTML report.

## Reading files

- Do not read `node_modules/`, `dist/`, `.nx/`, `.angular/`, `coverage/`, lock files,
  minified bundles or source maps.
- Check a file's size with `wc -l` before reading it. Find what you need with `grep -n` and a
  few lines of context, then read only that range.
- Logs (docker, postgres, dev servers): `docker compose logs --tail 50 <service>` or `grep`,
  never the whole log.
