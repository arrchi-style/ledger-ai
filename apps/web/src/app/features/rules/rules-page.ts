import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import { CATEGORIES, type TransactionRule } from '@ledger-ai/shared/models';
import { RulesApi } from '../../core/data/rules-api';
import { CATEGORY_LABELS } from '../../shared/labels';

type State =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'loaded'; readonly rules: readonly TransactionRule[] };

/** The user's description rules, with a way to delete them. Rules are created from a row's editor. */
@Component({
  selector: 'la-rules-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 i18n>Rules</h1>
    <p class="intro" i18n>
      A rule applies to every transaction with exactly this description, now and
      in future imports. Create one from a transaction: ✎ → “Apply to all”.
      Deleting a rule keeps the transactions as they are.
    </p>

    @switch (state().status) {
      @case ('error') {
        <p class="card" role="alert">
          <ng-container i18n>Could not load the rules.</ng-container>
          <button type="button" (click)="load()" i18n>Try again</button>
        </p>
      }
      @case ('loading') {
        <p class="card" aria-busy="true" i18n>Loading…</p>
      }
      @default {
        @let rules = loadedRules();
        @if (rules.length === 0) {
          <p class="card empty" i18n>No rules yet.</p>
        } @else {
          <ul class="card">
            @for (rule of rules; track rule.id) {
              <li>
                <span class="description">{{ rule.description }}</span>
                <span class="effect">{{ effect(rule) }}</span>
                <button
                  type="button"
                  [attr.aria-label]="deleteLabel(rule)"
                  (click)="remove(rule)"
                  i18n
                >
                  Delete
                </button>
              </li>
            }
          </ul>
        }
      }
    }
    <p class="status" role="status">{{ message() }}</p>
  `,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
    h1 {
      margin: 0;
      font-size: 1.5rem;
    }
    .intro {
      margin: 0;
      color: var(--muted);
      max-width: 40rem;
    }
    .card {
      margin: 0;
      padding: 1rem;
      border: 1px solid var(--line);
      border-radius: 0.75rem;
      background: var(--surface);
    }
    ul {
      list-style: none;
      padding: 0 !important;
    }
    li {
      display: grid;
      grid-template-columns: 1fr auto auto;
      gap: 0.75rem;
      align-items: center;
      padding: 0.7rem 0.9rem;
    }
    li + li {
      border-top: 1px solid var(--line);
    }
    .description {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .effect {
      font-size: 0.85rem;
      color: var(--muted);
    }
    .empty {
      color: var(--muted);
      text-align: center;
    }
    .status {
      margin: 0;
      font-size: 0.85rem;
      color: var(--muted);
    }
  `,
})
export class RulesPage {
  private readonly api = inject(RulesApi);

  protected readonly state = signal<State>({ status: 'loading' });
  protected readonly message = signal('');

  constructor() {
    this.load();
  }

  protected loadedRules(): readonly TransactionRule[] {
    const s = this.state();
    return s.status === 'loaded' ? s.rules : [];
  }

  protected load(): void {
    this.state.set({ status: 'loading' });
    this.api.list().subscribe({
      next: (rules) => this.state.set({ status: 'loaded', rules }),
      error: () => this.state.set({ status: 'error' }),
    });
  }

  protected remove(rule: TransactionRule): void {
    this.api.remove(rule.id).subscribe({
      next: () => {
        this.state.update((s) =>
          s.status === 'loaded'
            ? { ...s, rules: s.rules.filter((r) => r.id !== rule.id) }
            : s,
        );
        this.message.set(
          $localize`Rule for “${rule.description}:description:” deleted.`,
        );
      },
      error: () => this.message.set($localize`Could not delete the rule.`),
    });
  }

  protected deleteLabel(rule: TransactionRule): string {
    return $localize`Delete the rule for ${rule.description}:description:`;
  }

  protected effect(rule: TransactionRule): string {
    const parts: string[] = [];
    if (rule.isTransfer !== null)
      parts.push(
        rule.isTransfer ? $localize`own transfer` : $localize`spending`,
      );
    if (rule.category !== null) {
      const c = CATEGORIES[rule.category];
      parts.push(`${c.icon} ${CATEGORY_LABELS[rule.category]}`);
    }
    return parts.join(' · ');
  }
}
