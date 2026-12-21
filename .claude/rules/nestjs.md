---
paths:
  - 'apps/api/**'
---

# NestJS (apps/api)

NestJS 12 with Prisma 7. Based on the official NestJS agent skills (github.com/nestjs/agent-skills).
Check the installed `@nestjs/core` version and the docs (docs.nestjs.com/llms.txt, then only the
chapter you need) before relying on memory.

## Structure

- One folder per feature: `<feature>.module.ts`, `<feature>.controller.ts`, `<feature>.service.ts`,
  `<feature>.repository.ts` (abstract) with `prisma-…` and `in-memory-…` implementations, and
  `dto/`. Pure domain logic (parsers, matchers) gets its own files in the feature folder.
- A module shares a provider only through `exports`; never reach into another module's files for
  a provider.
- **Controller:** HTTP only: routes, DTOs, status codes, the current user. No business rules,
  no Prisma.
- **Service:** business rules; depends on the abstract repository, never on `PrismaService`.
- **Repository:** the only place Prisma is used. Prisma types never leave it: map rows to the
  shared models. Filtering, paging and sums run in SQL, not in memory.
- Prefer first-party `@nestjs/*` packages over custom code or third-party libraries.

## Requests and responses

- Every body, query and param is a DTO class validated with class-validator (global
  `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`). Response shapes are the shared
  models.
- `@IsOptional()` lets `null` through. For "may be omitted, never null" use
  `@ValidateIf((_, v) => v !== undefined)`.
- A `POST` that creates nothing (sign-in, an action) has `@HttpCode(200)`.
- Errors are Nest HTTP exceptions with a message safe to show; never leak stack traces, SQL or row
  content. A contract the client relies on (status codes, error bodies) wins over a default.

## DI

- Never `import type` a class that is injected: the decorator metadata disappears and DI fails at
  startup.
- Inject abstractions with an abstract class as the token; bind the implementation in the module.
- Run through the Nest CLI / `tsc`, not `tsx` (no decorator metadata).

## Security

- Every route is behind the JWT guard; `@Public()` opts out explicitly.
- Every query is scoped to the current user's id; never trust an id from the client alone.
- Sign-in and "resend" flows must not reveal whether an email exists, by response or by timing.
- HS256 secrets are at least 32 bytes. Secrets come from validated config (`*.options.ts`), never
  from code, and are never logged.
- Logs carry ids and counts, never statement rows, descriptions or amounts.

## Data

- Schema changes only through `prisma migrate dev` with a named migration; never edit an applied
  migration.
- Writes that must succeed together run in one `$transaction`.
- Database constraints (`CHECK`, unique) back rules that must never break, not only code.
