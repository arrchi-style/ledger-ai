import { applyRules, type TransactionRule } from './rule';

const rule = (r: Partial<TransactionRule>): TransactionRule => ({
  id: 'r1',
  description: 'To my jar',
  category: null,
  isTransfer: null,
  createdAt: '2026-12-18T00:00:00.000Z',
  ...r,
});
const row = {
  description: 'To my jar',
  category: 'transfers',
  isTransfer: false,
} as const;

describe('applyRules', () => {
  it('changes only the fields the rule sets', () => {
    const rules = new Map([['To my jar', rule({ isTransfer: true })]]);
    expect(applyRules(row, rules)).toEqual({ ...row, isTransfer: true });
  });

  it('can set the category', () => {
    const rules = new Map([['To my jar', rule({ category: 'restaurants' })]]);
    expect(applyRules(row, rules)).toEqual({ ...row, category: 'restaurants' });
  });

  it('keeps a returned payment neutral, while its category still follows the rule', () => {
    const returned = { ...row, isTransfer: true, returned: true };
    const rules = new Map([
      ['To my jar', rule({ category: 'groceries', isTransfer: false })],
    ]);
    expect(applyRules(returned, rules)).toEqual({
      ...returned,
      category: 'groceries',
    });
  });

  it('matches the exact description only', () => {
    const rules = new Map([
      ['to my jar', rule({ description: 'to my jar', isTransfer: true })],
    ]);
    expect(applyRules(row, rules)).toBe(row);
  });
});
