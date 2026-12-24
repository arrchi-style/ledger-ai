import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  CATEGORIES,
  CATEGORY_IDS,
  wallTimeIn,
  type CategoryId,
  type NewCashTransaction,
} from '@ledger-ai/shared/models';
import { CATEGORY_LABELS } from '../../../shared/labels';
import { parseAmountMinor } from './parse-amount';

/** Cash in the currencies NBU has a rate for; USDT is a Binance balance, not cash. */
export const CASH_CURRENCIES = ['UAH', 'USD', 'EUR'] as const;
type CashCurrency = (typeof CASH_CURRENCIES)[number];

/** Description length the API accepts. */
const MAX_DESCRIPTION = 200;

/**
 * A cash entry typed in by hand. The day is the user's (in their time zone), sent as noon of it:
 * far from midnight, so the row lands on the chosen day whatever the DST.
 */
@Component({
  selector: 'la-cash-form',
  templateUrl: './cash-form.html',
  styleUrl: './cash-form.scss',
  imports: [ReactiveFormsModule],
})
export class CashForm {
  /** Today in the user's zone, 'YYYY-MM-DD': the default day and the latest one allowed. */
  readonly today = input.required<string>();
  readonly timeZone = input.required<string>();
  readonly pending = input(false);
  /** The server's reason the last try failed. */
  readonly error = input<string | null>(null);
  readonly submitted = output<NewCashTransaction>();
  readonly cancelled = output<void>();

  protected readonly categories = CATEGORIES;
  protected readonly categoryLabels = CATEGORY_LABELS;
  /** Own transfers are a flag on bank rows, not something one pays in cash. */
  protected readonly categoryIds = CATEGORY_IDS.filter(
    (id) => id !== 'transfers',
  );
  protected readonly currencies = CASH_CURRENCIES;

  protected readonly form = inject(NonNullableFormBuilder).group({
    kind: 'expense' as 'expense' | 'income',
    amount: ['', Validators.required],
    currency: 'UAH' as CashCurrency,
    day: ['', Validators.required],
    description: [
      '',
      [Validators.required, Validators.maxLength(MAX_DESCRIPTION)],
    ],
    category: 'other' as CategoryId,
  });

  /** What is wrong with the form, shown on submit; null when it can go. */
  protected readonly problem = signal<string | null>(null);

  private readonly amountInput =
    viewChild.required<ElementRef<HTMLInputElement>>('amountInput');

  constructor() {
    afterNextRender(() => {
      this.form.controls.day.setValue(this.today());
      this.amountInput().nativeElement.focus();
    });
    // Income has its own category; switching back leaves the user's choice alone.
    this.form.controls.kind.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((kind) => {
        const category = this.form.controls.category;
        if (kind === 'income') category.setValue('income');
        else if (category.value === 'income') category.setValue('other');
      });
  }

  protected submit(): void {
    const v = this.form.getRawValue();
    const minor = parseAmountMinor(v.amount);
    const description = v.description.trim();
    const problem =
      minor === null
        ? $localize`Enter an amount above zero, up to 100 000, with at most two decimals.`
        : !v.day || v.day > this.today()
          ? $localize`Pick a day, today or earlier.`
          : !description
            ? $localize`Describe what it was, for example "Market".`
            : null;
    this.problem.set(problem);
    if (problem !== null || minor === null) return;

    this.submitted.emit({
      bookedAt: wallTimeIn(v.day, 12, this.timeZone()).toISOString(),
      description,
      amount: {
        amountMinor: v.kind === 'expense' ? -minor : minor,
        currency: v.currency,
      },
      category: v.category,
    });
  }
}
