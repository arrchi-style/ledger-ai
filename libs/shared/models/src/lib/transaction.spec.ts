import {
  addMonths,
  isExpense,
  isValidPeriod,
  last12Months,
  monthsOf,
  toMonthKey,
  Transaction,
  yearPeriod,
} from './transaction';

const base: Transaction = {
  id: '1',
  source: 'monobank',
  bookedAt: '2026-12-05T10:00:00Z',
  description: 'Silpo',
  amount: { amountMinor: -50_000, currency: 'UAH' },
  amountUahMinor: -50_000,
  category: 'groceries',
  isTransfer: false,
  mcc: 5411,
};

describe('toMonthKey', () => {
  it('takes the year and month from an ISO date', () => {
    expect(toMonthKey('2026-12-05T10:00:00Z')).toBe('2026-12');
  });
});

describe('isExpense', () => {
  it('treats money out as an expense', () => {
    expect(isExpense(base)).toBe(true);
  });

  it('does not count income', () => {
    expect(isExpense({ ...base, amountUahMinor: 100_000 })).toBe(false);
  });

  it('does not count transfers between own accounts', () => {
    expect(isExpense({ ...base, isTransfer: true })).toBe(false);
  });
});

describe('periods', () => {
  it('steps months across years in both directions', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-03', -27)).toBe('2023-12');
  });

  it('lists every month of a period, oldest first', () => {
    expect(monthsOf({ from: '2025-11', to: '2026-02' })).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(monthsOf(yearPeriod(2025))).toHaveLength(12);
    expect(monthsOf({ from: '2026-02', to: '2026-01' })).toEqual([]);
  });

  it('accepts only real months with from not after to', () => {
    expect(isValidPeriod({ from: '2026-01', to: '2026-01' })).toBe(true);
    expect(isValidPeriod({ from: '2026-02', to: '2026-01' })).toBe(false);
    expect(isValidPeriod({ from: '2026-13', to: '2027-01' })).toBe(false);
  });

  it('builds the last twelve months up to a month', () => {
    expect(last12Months('2026-12')).toEqual({ from: '2026-01', to: '2026-12' });
    expect(last12Months('2026-03')).toEqual({ from: '2025-04', to: '2026-03' });
  });
});
