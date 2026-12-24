import {
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  budgetStatus,
  DISPLAY_CURRENCIES,
  MAX_BUDGET_MINOR,
  type DisplayCurrency,
  type MonthKey,
  type MonthlyBudget,
} from '@ledger-ai/shared/models';
import { MoneyPipe } from '../../../shared/money.pipe';
import { intlLocale } from '../../../shared/intl-locale';
import { parseAmountMinor } from '../cash-form/parse-amount';

/**
 * How the month shown is going against its budget: spent of budget, what is left, and a warning
 * when it is over or on pace to be. The pace (shared `budgetStatus`) is judged only for the
 * current month, in the user's time zone.
 */
@Component({
  selector: 'la-budget-card',
  templateUrl: './budget-card.html',
  styleUrl: './budget-card.scss',
  imports: [MoneyPipe, ReactiveFormsModule],
})
export class BudgetCard {
  readonly month = input.required<MonthKey>();
  /** Spending of the month, in `currency`. */
  readonly spentMinor = input.required<number>();
  /** The month's budget converted to `currency` by the server; null: none, or no rate. */
  readonly budgetMinor = input<number | null>(null);
  readonly currency = input<DisplayCurrency>('UAH');
  /** The budget in force as the user set it: its own amount, currency and first month. */
  readonly budget = input<MonthlyBudget | null>(null);
  /** A category, source or search narrows the sums: they are not the month's whole spending. */
  readonly narrowed = input(false);
  readonly timeZone = input.required<string>();
  /** False for the read-only demo. */
  readonly editable = input(true);
  readonly pending = input(false);
  readonly error = input<string | null>(null);
  readonly saved = output<MonthlyBudget>();
  readonly removed = output<MonthKey>();

  protected readonly currencies = DISPLAY_CURRENCIES;
  protected readonly editing = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly form = inject(NonNullableFormBuilder).group({
    amount: ['', Validators.required],
    currency: 'UAH' as DisplayCurrency,
  });

  protected readonly status = computed(() => {
    const budgetMinor = this.budgetMinor();
    if (budgetMinor === null || this.narrowed()) return null;
    return budgetStatus({
      spentMinor: this.spentMinor(),
      budgetMinor,
      month: this.month(),
      now: new Date(),
      timeZone: this.timeZone(),
    });
  });
  /** The bar never runs past full width; over budget it is full and red. */
  protected readonly barWidth = computed(
    () => Math.min(1, this.status()?.share ?? 0) * 100,
  );

  private readonly monthFormat = new Intl.DateTimeFormat(intlLocale(), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  protected monthLabel(month: MonthKey): string {
    return this.monthFormat.format(new Date(`${month}-01T00:00:00Z`));
  }

  protected startEditing(): void {
    const budget = this.budget();
    this.form.setValue({
      amount: budget ? String(budget.amountMinor / 100) : '',
      currency: budget?.currency ?? this.currency(),
    });
    this.problem.set(null);
    this.editing.set(true);
  }

  protected submit(): void {
    const { amount, currency } = this.form.getRawValue();
    const amountMinor = parseAmountMinor(amount, MAX_BUDGET_MINOR);
    if (amountMinor === null) {
      this.problem.set(
        $localize`Enter an amount above zero, up to 10 000 000, with at most two decimals.`,
      );
      return;
    }
    this.problem.set(null);
    this.editing.set(false);
    this.saved.emit({ fromMonth: this.month(), amountMinor, currency });
  }
}
