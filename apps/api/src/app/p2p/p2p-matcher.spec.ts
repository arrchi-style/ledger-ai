import type { NewTransaction } from '../transactions/transactions.repository';
import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { InMemoryP2pOrdersRepository } from './in-memory-p2p-orders.repository';
import { P2pMatcher } from './p2p-matcher';
import { order } from './testing/p2p-orders-repository.contract';

const USER = 'alice';
/** The order in `order()` was opened at 03:48:30 UTC on 16 December. */
const OPENED = Date.parse('2026-12-16T03:48:30.000Z');
const minutesAfter = (m: number) => new Date(OPENED + m * 60_000).toISOString();

describe('P2pMatcher', () => {
  let transactions: InMemoryTransactionsRepository;
  let orders: InMemoryP2pOrdersRepository;
  let matcher: P2pMatcher;

  beforeEach(() => {
    transactions = new InMemoryTransactionsRepository();
    orders = new InMemoryP2pOrdersRepository();
    matcher = new P2pMatcher(transactions, orders);
  });

  const row = (overrides: Partial<NewTransaction>) =>
    transactions.create(USER, {
      source: 'wise',
      bookedAt: minutesAfter(30),
      description: 'Received money from a buyer',
      amount: { amountMinor: 40_600, currency: 'USD' },
      amountUahMinor: 1_624_000,
      category: 'income',
      isTransfer: false,
      mcc: null,
      ...overrides,
    });

  it('matches a sale with the Wise credit of exactly its total and makes it an own transfer', async () => {
    const credit = await row({});
    await orders.save(USER, [order('1')]);

    await expect(matcher.linkAll(USER)).resolves.toBe(1);
    expect(await transactions.findById(USER, credit.id)).toMatchObject({
      isTransfer: true,
      category: 'transfers',
    });
    expect((await orders.find(USER, ['1'])).get('1')?.transactionId).toBe(
      credit.id,
    );
  });

  it('matches a purchase with money out', async () => {
    const paid = await row({
      source: 'monobank',
      amount: { amountMinor: -420_000, currency: 'UAH' },
      amountUahMinor: -420_000,
      category: 'other',
    });
    await orders.save(USER, [
      order('1', {
        side: 'buy',
        fiat: { amountMinor: 420_000, currency: 'UAH' },
      }),
    ]);
    await matcher.linkAll(USER);
    expect((await transactions.findById(USER, paid.id))?.isTransfer).toBe(true);
  });

  it.each([
    ['another amount', { amount: { amountMinor: 40_500, currency: 'USD' } }],
    ['another currency', { amount: { amountMinor: 40_600, currency: 'EUR' } }],
    [
      'money out for a sale',
      { amount: { amountMinor: -40_600, currency: 'USD' } },
    ],
    ['more than 15 minutes before the order', { bookedAt: minutesAfter(-16) }],
    ['more than 3 hours after it', { bookedAt: minutesAfter(181) }],
    ['the Binance side itself', { source: 'binance' as const }],
  ])('leaves alone a payment with %s', async (_, overrides) => {
    const other = await row(overrides);
    await orders.save(USER, [order('1')]);
    await expect(matcher.linkAll(USER)).resolves.toBe(0);
    expect((await transactions.findById(USER, other.id))?.isTransfer).toBe(
      false,
    );
  });

  it('picks the closest payment, and gives two equal trades two different payments', async () => {
    const far = await row({ bookedAt: minutesAfter(150) });
    const near = await row({ bookedAt: minutesAfter(5) });
    await orders.save(USER, [
      order('first'),
      order('second', { orderedAt: minutesAfter(60) }),
    ]);
    await expect(matcher.linkAll(USER)).resolves.toBe(2);
    const found = await orders.find(USER, ['first', 'second']);
    expect(found.get('first')?.transactionId).toBe(near.id);
    expect(found.get('second')?.transactionId).toBe(far.id);
  });

  it('works whichever file came first: orders wait for their statement', async () => {
    await orders.save(USER, [order('1')]);
    await expect(matcher.linkAll(USER)).resolves.toBe(0);
    await row({});
    await expect(matcher.linkAll(USER)).resolves.toBe(1);
  });

  it('runs again without changing anything, and keeps what the user changed since', async () => {
    const credit = await row({});
    await orders.save(USER, [order('1')]);
    await matcher.linkAll(USER);
    await transactions.update(USER, credit.id, {
      isTransfer: false,
      category: 'income',
    });
    await expect(matcher.linkAll(USER)).resolves.toBe(0);
    expect((await transactions.findById(USER, credit.id))?.isTransfer).toBe(
      false,
    );
  });

  it('previews without writing', async () => {
    const credit = await row({});
    const found = await matcher.findPayments(USER, [order('1')]);
    expect(found.get('1')?.id).toBe(credit.id);
    expect((await transactions.findById(USER, credit.id))?.isTransfer).toBe(
      false,
    );
  });
});
