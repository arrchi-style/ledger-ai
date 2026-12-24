import { Component, computed, inject } from '@angular/core';
import { Spinner } from '../../../shared/spinner/spinner';
import { CategorySuggestionsStore } from './category-suggestions.store';

/**
 * The compact entry point beside "Other" in the spending summary: ✨, a badge with the
 * suggestions waiting, a spinner while the AI answers. The explanation is its hover text (and
 * its accessible description); the panel repeats it for touch screens.
 */
@Component({
  selector: 'la-ai-suggest-button',
  imports: [Spinner],
  template: `
    @if (store.enabled()) {
      <button
        type="button"
        class="ai"
        [class.active]="store.open()"
        [attr.aria-label]="label()"
        [attr.aria-expanded]="store.open()"
        aria-controls="ai-suggestions"
        [title]="hint()"
        [disabled]="store.asking()"
        (click)="store.toggle()"
      >
        @if (store.asking()) {
          <la-spinner />
        } @else {
          <span aria-hidden="true">✨</span>
        }
        @if (store.items().length > 0) {
          <span class="badge">{{ store.items().length }}</span>
        }
      </button>
    }
  `,
  styleUrl: './ai-suggest-button.scss',
})
export class AiSuggestButton {
  protected readonly store = inject(CategorySuggestionsStore);

  protected readonly label = computed(() => {
    const waiting = this.store.items().length;
    return waiting > 0
      ? $localize`AI suggestions for “Other”: ${waiting}:count: to review`
      : $localize`Suggest categories for “Other” with AI`;
  });

  protected readonly hint = computed(
    () =>
      $localize`AI suggests categories for names in “Other”. Only the names go to ${this.store.providerName()}:provider:, never amounts or dates. Nothing changes until you accept.`,
  );
}
