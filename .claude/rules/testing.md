---
paths:
  - '**/*.spec.ts'
  - 'apps/web-e2e/**'
---

# Tests

- Vitest for unit tests, next to the file under test (`name.spec.ts`). Postgres integration tests
  are `*.int.spec.ts` and run against a real database in CI.
- Test behaviour through the public surface: rendered DOM and emitted outputs for a component,
  returned values and thrown errors for a service. Do not test private methods or signal internals.
- A change in behaviour comes with a test that fails without it. Prefer focused tests over broad
  e2e suites.
- Repositories share one contract suite (`testing/*.contract.ts`) run against the in-memory and the
  Prisma implementation, so the fake the service tests rely on behaves like the database.
- Fakes over mocks: in-memory repositories and fake sources in a `testing/` folder; mock only what
  crosses the process (HTTP, mail, clock).
- Data is synthetic and minimal: build it with small factories, never paste real statement rows.
- Web components: `TestBed` with the real component, `provideHttpClient()` plus
  `provideHttpClientTesting()` or a fake repository; await `fixture.whenStable()`.
- e2e (Playwright) mocks the API in the browser with `page.route`, so it runs without a backend.
  Select by role and accessible name (`getByRole`, `getByLabel`), not by CSS class. Cover a
  phone viewport for layout that changes on mobile.
- e2e runs only when asked; on failure read the error and `error-context.md`, not the trace.
