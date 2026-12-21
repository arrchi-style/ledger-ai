# Notes for AI coding agents

Keep command output and file reads small: every line that lands in the context costs tokens.

## Bash output

- Never dump whole files, directories, logs or large command output unless explicitly asked.
- Filter with `head`, `tail`, `grep` or `awk` to the lines that matter. Before a command that
  may print a lot, decide how to limit or filter it.
- To inspect a file, use the Read tool with `offset` and `limit` instead of `cat`.
- Test runs: show the summary and the relevant errors only, not the full output.
- Builds: suppress the noise and report success or failure plus the relevant warnings and errors.
- When debugging needs detailed output, fetch only the relevant sections (save it to a file,
  then `grep` or `tail` it).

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

## Project rules

Code rules live in `.claude/rules/`, one file per area, loaded when matching files are opened:
`typescript.md` (all `.ts`), `angular.md` (`apps/web`), `nestjs.md` (`apps/api`), `testing.md`
(specs and e2e). They follow the current official guidance (angular.dev best practices and style
guide, NestJS agent skills) and apply to new and changed code; existing code that does not match
is refactored in its own commits, not on the side of a feature.

- **Layout.** Nx monorepo: `apps/web` (Angular), `apps/api` (NestJS + Prisma), `apps/web-e2e`
  (Playwright), `libs/shared/models` (types and pure functions both sides use).
- **Boundaries.** Nx tags are enforced by ESLint: web and api import only `scope:shared`, never each
  other. A type both sides need goes to `@ledger-ai/shared/models`, not into a copy.
- **Privacy.** Real bank statements and real rows never enter the repo, tests, logs or prompts:
  fixtures are synthetic. The server logs no row content.
- **Comments** say why, not what: a constraint, a bank quirk, a trade-off. No commented-out code.
- **README.** After a user-facing feature or an architecture change, update the overview and the
  roadmap. No secrets, hosts or real data in it.
- **Commits.** One concern per commit; a refactor never changes behaviour in the same commit.
