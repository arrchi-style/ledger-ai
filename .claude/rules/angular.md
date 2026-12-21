---
paths:
  - 'apps/web/**'
---

# Angular (apps/web)

Angular 22. Based on angular.dev's best-practices file and style guide, plus project decisions
(marked **project**). Check angular.dev for the installed version before relying on memory.

## Files and folders

- **project:** every component is three files with one base name: `filter-bar.ts`,
  `filter-bar.html`, `filter-bar.scss`, plus `filter-bar.spec.ts`. No inline `template:` or
  `styles:`, however small the component. A component with no styles still has an empty `.scss`.
- Names are kebab-case with no type suffix (`filter-bar.ts`, class `FilterBar`); services, stores,
  pipes, guards and interceptors keep a short suffix that says what they are (`auth.service.ts`,
  `transactions.store.ts`, `money.pipe.ts`, `auth.guard.ts`).
- Organise by feature, never by type: no `components/`, `services/` or `models/` folders.
- **project:** each component lives in its own folder named after it:

  ```
  src/app/
    app.ts | app.html | app.scss | app.routes.ts | app.config.ts
    core/<concern>/        app-wide singletons: auth, http, data, locale, pwa, layout
    shared/<name>/         reusable UI, pipes and pure helpers with no feature knowledge
    features/<feature>/
      <feature>-page/      the routed component, loaded lazily
      <child>/             components used only by this feature
      <feature>.store.ts   feature state and logic sit at the feature level
  ```

- Tests sit next to the file they test. Split a folder when it gets hard to scan.
- A component over ~200 lines of template or ~150 of class is doing too much: extract children.

## Components

- Standalone. Do not write `standalone: true` or `changeDetection: ChangeDetectionStrategy.OnPush`:
  both are the default in v22.
- Selector prefix `la-` (enforced by ESLint).
- `input()`, `input.required()`, `output()`, `model()` for two-way binding, `viewChild()` /
  `contentChild()` for queries. Never the `@Input`/`@Output`/`@ViewChild` decorators. Fields
  Angular initialises are `readonly`.
- Members read only by the template are `protected`; `public` is the component's API.
- Order: injected dependencies, inputs, outputs, queries, then state, computed values, methods.
- Name handlers after what they do (`saveRule()`, `applyFilter()`), not the event (`onClick()`).
- Keep UI code in the component; validation, parsing and data transforms go to plain functions or
  the store, where they are tested without TestBed.
- Lifecycle hooks are short, call named methods and implement their interface (`OnInit`). Prefer
  `effect()` / `afterRenderEffect()` or `computed()` over hooks when reacting to signals.
- Host bindings and listeners go in the `host: {}` object of the decorator, never
  `@HostBinding` / `@HostListener`.
- `NgOptimizedImage` for static images (not inline base64).

## State

- Signals for local and feature state; `computed()` for derived values, `linkedSignal()` for state
  that resets when a source changes. Change with `set()` / `update()`, never mutate in place.
- Feature state shared by several components lives in `<feature>.store.ts`, an NgRx
  `signalStore` (`withState`, `withComputed`, `withMethods`, `rxMethod` for request flows) provided
  by the page component so it lives and dies with the page. Dependencies are `inject()`ed as
  default parameters of `withMethods`, the SignalStore idiom.
- RxJS only at the edges (HTTP, router events); convert with `toSignal()` / `rxResource` /
  `httpResource`, and clean up with `takeUntilDestroyed()`.

## Templates

- Built-in control flow `@if`, `@for` (always with `track`), `@switch`, `@let`. No `*ngIf`,
  `*ngFor`, `ngSwitch`.
- `[class.x]` / `[style.x]` bindings, never `ngClass` / `ngStyle`. Do not import `CommonModule`.
- Keep expressions simple; anything with logic becomes a `computed()`. No arrow functions,
  `new Date()` or other globals in templates.
- Self-closing tags for components without content (`<la-filter-bar />`).

## Services and DI

- `inject()`, never constructor parameters.
- New app-wide singletons use `@Service()` (v22) rather than `@Injectable({ providedIn: 'root' })`.
- Components depend on abstractions where the data source can change (`TransactionsRepository`);
  `app.config.ts` binds the implementation, tests pass a fake.

## Routing and forms

- Every feature route is lazy (`loadComponent`); guards are functional (`CanActivateFn`).
- New forms use Signal Forms; existing Reactive forms stay until a refactor touches them. No
  template-driven forms.

## Accessibility and i18n

- Must pass AXE with no violations and meet WCAG AA: labelled controls, visible focus, contrast,
  keyboard access, `aria-*` only where native semantics are not enough. Touch targets ≥ 44px.
- Every user-facing string has `i18n` (or `$localize` in code) and a Ukrainian translation in
  `src/locale/messages.uk.xlf`. Numbers, money and dates are formatted for the active locale.

## Styles

- SCSS, scoped to the component. Colours, spacing and radii come from the CSS variables in
  `src/styles.scss` (`--ink`, `--muted`, `--line`, `--surface`, `--page`, `--accent`, `--positive`, `--negative`); no hard-coded colours.
- Mobile first: base styles for a phone, `min-width` media queries for larger screens. Respect
  `env(safe-area-inset-*)` (installed PWA) and `prefers-reduced-motion`.
