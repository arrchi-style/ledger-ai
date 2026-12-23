import type { NewTransaction } from '../../transactions/transactions.repository';

/** A synthetic card payment the MCC could not categorize. */
export function uncategorizedSpending(description: string): NewTransaction {
  return {
    source: 'wise',
    bookedAt: '2026-12-20T10:00:00.000Z',
    description,
    amount: { amountMinor: -50_000, currency: 'IDR' },
    amountUahMinor: -13_000,
    category: 'other',
    isTransfer: false,
    returned: false,
    mcc: null,
  };
}
