import { budgetFor, budgetStatus, type MonthlyBudget } from './budget';

const budgets: MonthlyBudget[] = [
  { fromMonth: '2026-09', amountMinor: 3_000_000, currency: 'UAH' },
  { fromMonth: '2026-03', amountMinor: 2_000_000, currency: 'UAH' },
  { fromMonth: '2026-11', amountMinor: 500_00, currency: 'USD' },
];

describe('budgetFor', () => {
  it('is null before the first budget', () => {
    expect(budgetFor(budgets, '2026-02')).toBeNull();
  });

  it('takes the latest budget that started on or before the month, in any order', () => {
    expect(budgetFor(budgets, '2026-03')?.amountMinor).toBe(2_000_000);
    expect(budgetFor(budgets, '2026-08')?.amountMinor).toBe(2_000_000);
    expect(budgetFor(budgets, '2026-10')?.amountMinor).toBe(3_000_000);
    expect(budgetFor(budgets, '2027-05')?.currency).toBe('USD');
  });
});

describe('budgetStatus', () => {
  const base = {
    budgetMinor: 3_000_00,
    month: '2026-02' as const,
    timeZone: 'UTC',
  };

  it('a past month: over or ok, never a pace', () => {
    const now = new Date('2026-05-10T00:00:00Z');
    expect(budgetStatus({ ...base, spentMinor: 2_999_00, now })).toEqual({
      leftMinor: 1_00,
      share: 2_999_00 / 3_000_00,
      state: 'ok',
      projectedMinor: null,
    });
    expect(budgetStatus({ ...base, spentMinor: 3_500_00, now })).toMatchObject({
      leftMinor: -500_00,
      state: 'over',
    });
  });

  it('exactly on budget is not over', () => {
    const now = new Date('2026-05-10T00:00:00Z');
    expect(budgetStatus({ ...base, spentMinor: 3_000_00, now }).state).toBe(
      'ok',
    );
  });

  it('the current month: projects the pace over the month (February has 28 days)', () => {
    // 14 of 28 days passed, half the budget spent: right on pace.
    const half = new Date('2026-02-15T00:00:00Z');
    expect(
      budgetStatus({ ...base, spentMinor: 1_500_00, now: half }),
    ).toMatchObject({
      state: 'ok',
      projectedMinor: 3_000_00,
    });
    expect(
      budgetStatus({ ...base, spentMinor: 1_600_00, now: half }),
    ).toMatchObject({
      state: 'on-pace-to-exceed',
      projectedMinor: 3_200_00,
    });
  });

  it('gives no pace warning in the first three days of a month', () => {
    const early = new Date('2026-02-03T12:00:00Z');
    expect(
      budgetStatus({ ...base, spentMinor: 1_000_00, now: early }).state,
    ).toBe('ok');
    const later = new Date('2026-02-04T00:00:00Z');
    expect(
      budgetStatus({ ...base, spentMinor: 1_000_00, now: later }).state,
    ).toBe('on-pace-to-exceed');
  });

  it('over budget wins over the pace, also in the first days', () => {
    const early = new Date('2026-02-01T10:00:00Z');
    expect(
      budgetStatus({ ...base, spentMinor: 3_100_00, now: early }).state,
    ).toBe('over');
  });

  it('the month is the one in the user time zone', () => {
    // 31 Jan 20:00 UTC is already 1 Feb 04:00 in Bali: February is the current month there.
    const now = new Date('2026-01-31T20:00:00Z');
    expect(
      budgetStatus({
        ...base,
        spentMinor: 100_00,
        now,
        timeZone: 'Asia/Makassar',
      }).projectedMinor,
    ).not.toBeNull();
    expect(
      budgetStatus({ ...base, spentMinor: 100_00, now, timeZone: 'UTC' })
        .projectedMinor,
    ).toBeNull();
  });

  it('a future month is ok', () => {
    const now = new Date('2026-01-10T00:00:00Z');
    expect(budgetStatus({ ...base, spentMinor: 0, now })).toMatchObject({
      state: 'ok',
      leftMinor: 3_000_00,
    });
  });
});
