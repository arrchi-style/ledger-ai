import { Component, inject, signal } from '@angular/core';
import { CATEGORIES, type TransactionRule } from '@ledger-ai/shared/models';
import { RulesApi } from '../../../core/data/rules-api';
import { CATEGORY_LABELS } from '../../../shared/labels';

type State =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'loaded'; readonly rules: readonly TransactionRule[] };

/** The user's description rules, with a way to delete them. Rules are created from a row's editor. */
@Component({
  selector: 'la-rules-page',
  templateUrl: './rules-page.html',
  styleUrl: './rules-page.scss',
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
