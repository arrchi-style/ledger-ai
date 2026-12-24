import type { DisplayCurrency } from './money';
import { addMonths, type MonthKey } from './transaction';
import { monthKeyIn, monthStart } from './time-zone';

/**
 * A spending budget "from this month on": it holds for `fromMonth` and every later month, until a
 * budget with a later `fromMonth` replaces it. Changing the amount never rewrites past months.
 */
export interface MonthlyBudget {
  readonly fromMonth: MonthKey;
  /** Positive minor units of `currency`. */
  readonly amountMinor: number;
  /** The currency the user set it in; other display currencies convert at the NBU rate. */
  readonly currency: DisplayCurrency;
}

/** The biggest budget a user can set: 100 000 000 in major units, far above any real month. */
export const MAX_BUDGET_MINOR = 100_000_000_00;

/** The budget in force for a month: the latest one that starts on or before it, or null. */
export function budgetFor(
  budgets: readonly MonthlyBudget[],
  month: MonthKey,
): MonthlyBudget | null {
  let found: MonthlyBudget | null = null;
  for (const b of budgets) {
    if (b.fromMonth <= month && (!found || b.fromMonth > found.fromMonth))
      found = b;
  }
  return found;
}

/**
 * - `ok`: within budget, and (for the current month) not on pace to go over.
 * - `on-pace-to-exceed`: still within budget, but spending at this rate ends the month over it.
 * - `over`: spent more than the budget.
 */
export type BudgetState = 'ok' | 'on-pace-to-exceed' | 'over';

export interface BudgetStatus {
  /** Budget minus spent; negative when over. */
  readonly leftMinor: number;
  /** Spent / budget: 1 is exactly on budget, above 1 is over. */
  readonly share: number;
  readonly state: BudgetState;
  /** For the current month only: what the month ends at if spending keeps this pace; else null. */
  readonly projectedMinor: number | null;
}

/** The pace says nothing in the first days of a month: one rent payment would look like 10×. */
const PACE_GRACE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How a month is going against its budget. The pace is judged only for the month `now` falls in
 * (in the user's time zone): spent so far, divided by the share of the month that has passed.
 */
export function budgetStatus(input: {
  readonly spentMinor: number;
  readonly budgetMinor: number;
  readonly month: MonthKey;
  readonly now: Date;
  readonly timeZone: string;
}): BudgetStatus {
  const { spentMinor, budgetMinor, month, now, timeZone } = input;
  const leftMinor = budgetMinor - spentMinor;
  const share = budgetMinor > 0 ? spentMinor / budgetMinor : 0;
  if (spentMinor > budgetMinor)
    return { leftMinor, share, state: 'over', projectedMinor: null };
  if (monthKeyIn(now, timeZone) !== month)
    return { leftMinor, share, state: 'ok', projectedMinor: null };

  const start = monthStart(month, timeZone).getTime();
  const end = monthStart(addMonths(month, 1), timeZone).getTime();
  const elapsed = now.getTime() - start;
  const projectedMinor = Math.round(spentMinor / (elapsed / (end - start)));
  const onPace =
    elapsed >= PACE_GRACE_DAYS * DAY_MS && projectedMinor > budgetMinor;
  return {
    leftMinor,
    share,
    state: onPace ? 'on-pace-to-exceed' : 'ok',
    projectedMinor,
  };
}
