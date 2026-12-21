---
paths:
  - '**/*.ts'
---

# TypeScript

- `strict` typing. Never `any`: use `unknown` and narrow it, or a precise type. No `@ts-ignore`;
  `@ts-expect-error` only in a test, with the reason next to it.
- Let inference work where the type is obvious (`const total = 0`); annotate public function
  signatures, exported constants and anything returned across a module boundary.
- Immutable by default: `const`, `readonly` fields, `readonly T[]` / `ReadonlyArray` parameters,
  `as const` for literal tables. Return new objects instead of mutating arguments.
- No non-null assertion `!` unless the invariant is local and obvious; prefer a guard or `??`.
- Model alternatives as discriminated unions (`{ ok: true; value } | { ok: false; reason }`) rather
  than optional fields that must be checked together; `switch` on them with an exhaustive check.
- Money is integer minor units plus a currency code (`Money` from `@ledger-ai/shared/models`),
  never floating point; dates crossing the wire are ISO strings.
- `import type` for imports used only as types, except a class that is injected (see nestjs.md).
- Named exports only; no default exports, no barrel files inside an app (the shared lib's
  `index.ts` is its public API).
- File names are kebab-case and say what is inside (`own-transfers.ts`, `money.pipe.ts`), never
  `utils.ts`, `helpers.ts` or `common.ts`. One concept per file; split a file whose parts share
  no theme.
- Constants that are tuning knobs get a `SCREAMING_CASE` name and a one-line comment on why the
  value is what it is.
- Errors: throw `Error` subclasses with a message a developer can act on; never throw strings.
  Do not swallow an error without a comment saying why that is safe.
