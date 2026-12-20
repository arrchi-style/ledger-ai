#!/usr/bin/env bash
# Lint, test and typecheck every project, with output trimmed for AI coding agents:
# a short summary when everything passes, only the failing tests and errors otherwise.
# Extra arguments go to nx, e.g. `npm run check:quiet -- --projects=api`.
set -o pipefail
log="$(mktemp -t ledger-check)"
NO_COLOR=1 FORCE_COLOR=0 npx nx run-many -t lint test typecheck --output-style=static "$@" >"$log" 2>&1
code=$?
if [ "$code" -eq 0 ]; then
  grep -E "Successfully ran|tasks succeeded" "$log" | tail -n 3
else
  grep -E "FAIL|Error|error TS|✖|×|failed|Failed tasks|^ +- " "$log" | head -n 60
  echo "Full log: $log"
fi
exit "$code"
