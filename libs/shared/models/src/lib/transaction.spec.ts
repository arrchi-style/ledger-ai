import { isExpense, toMonthKey, Transaction } from './transaction';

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
