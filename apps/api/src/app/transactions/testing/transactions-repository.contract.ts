import { beforeEach, describe, expect, it } from 'vitest';
import type { Transaction } from '@ledger-ai/shared/models';
import type {
  NewTransaction,
  TransactionQuery,
  TransactionsRepository,
} from '../transactions.repository';

const noFilter = { sources: [], category: 'all', query: '' } as const;

/** The repository as seen by one user: every call carries their id. */
function asUser(repo: TransactionsRepository, userId: string) {
  return {
    create: (data: NewTransaction) => repo.create(userId, data),
    search: (
      s: Omit<Parameters<TransactionsRepository['search']>[0], 'userId'>,
    ) => repo.search({ ...s, userId }),
    findById: (id: string) => repo.findById(userId, id),
    update: (
      id: string,
      patch: Parameters<TransactionsRepository['update']>[2],
    ) => repo.update(userId, id, patch),
    delete: (id: string) => repo.delete(userId, id),
    markTransfers: (ids: readonly string[]) => repo.markTransfers(userId, ids),
    suggestMerchants: (term: string, limit: number) =>
      repo.suggestMerchants(userId, term, limit),
    uncategorizedDescriptions: (limit: number) =>
      repo.uncategorizedDescriptions(userId, limit),
    spendingByCategory: (q: Partial<Omit<TransactionQuery, 'userId'>> = {}) =>
      repo.spendingByCategory({ ...noFilter, ...q, userId }),
    spendingByMonth: (q: Partial<Omit<TransactionQuery, 'userId'>> = {}) =>
      repo.spendingByMonth({ ...noFilter, ...q, userId }),
    months: (timeZone?: string) => repo.months(userId, timeZone),
    bookingDays: (q: Partial<Omit<TransactionQuery, 'userId'>> = {}) =>
      repo.bookingDays({ ...noFilter, ...q, userId }),
    countByDescription: (description: string) =>
      repo.countByDescription(userId, description),
    existingImportHashes: (hashes: readonly string[]) =>
      repo.existingImportHashes(userId, hashes),
    findByAmount: (
      search: Parameters<TransactionsRepository['findByAmount']>[1],
    ) => repo.findByAmount(userId, search),
    createImported: (
      rows: Parameters<TransactionsRepository['createImported']>[1],
    ) => repo.createImported(userId, rows),
    walletsOfImported: (hashes: readonly string[]) =>
      repo.walletsOfImported(userId, hashes),
    assignWallet: (
      rows: Parameters<TransactionsRepository['assignWallet']>[1],
      walletId: string,
    ) => repo.assignWallet(userId, rows, walletId),
    balancesAround: (
      walletIds: readonly string[],
      currency: string,
      window: { from: string; to: string },
    ) => repo.balancesAround(userId, walletIds, currency, window),
    findUnmarked: (
      search: Parameters<TransactionsRepository['findUnmarked']>[1],
    ) => repo.findUnmarked(userId, search),
    listRules: () => repo.listRules(userId),
    saveRule: (
      description: string,
      effect: Parameters<TransactionsRepository['saveRule']>[2],
    ) => repo.saveRule(userId, description, effect),
    deleteRule: (id: string) => repo.deleteRule(userId, id),
  };
}

/**
 * Contract tests: the same cases run against every TransactionsRepository implementation.
 * In-memory runs with the unit tests, Prisma against a real Postgres (`nx run api:test-int`),
 * so the fake used by service tests is proven to behave like the database.
 *
 * Dates use the `.000Z` form, because that is what Postgres hands back via toISOString().
 */

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

function tx(overrides: Partial<NewTransaction> = {}): NewTransaction {
  return {
    source: 'monobank',
    bookedAt: '2026-11-15T12:00:00.000Z',
    description: 'Silpo',
    amount: { amountMinor: -10_000, currency: 'UAH' },
    amountUahMinor: -10_000,
    category: 'groceries',
    isTransfer: false,
    returned: false,
    mcc: 5411,
    walletId: null,
    ...overrides,
  };
}

const ids = (items: Transaction[]) => items.map((t) => t.id);

export function transactionsRepositoryContract(
  name: string,
  /**
   * An empty store, the ids of two existing users, two wallets of the first one, and a way to
   * put rates in the NBU rate cache (currency → day → UAH per unit), the table the display
   * currency reads.
   */
  makeRepository: () => Promise<{
    repository: TransactionsRepository;
    userIds: readonly [string, string];
    walletIds: readonly [string, string];
    addRates: (
      currency: string,
      byDay: Readonly<Record<string, string>>,
    ) => Promise<void>;
  }>,
): void {
  describe(`${name} (TransactionsRepository contract)`, () => {
    /** Alice: most tests act as her. */
    let repo: ReturnType<typeof asUser>;
    /** Bob: another user, to prove rows never cross between users. */
    let other: ReturnType<typeof asUser>;
    let addRates: Awaited<ReturnType<typeof makeRepository>>['addRates'];
    let black: string;
    let white: string;

    beforeEach(async () => {
      const made = await makeRepository();
      const { repository, userIds } = made;
      addRates = made.addRates;
      [black, white] = made.walletIds;
      repo = asUser(repository, userIds[0]);
      other = asUser(repository, userIds[1]);
    });

    const all = {
      sources: [],
      category: 'all',
      query: '',
      skip: 0,
      take: 100,
    } as const;

    describe('create / findById / update / delete', () => {
      it('round-trips every field and assigns an id', async () => {
        const input = tx({
          source: 'wise',
          amount: { amountMinor: -1_099, currency: 'USD' },
          amountUahMinor: -45_609,
          category: 'subscriptions',
        });
        const created = await repo.create(input);
        expect(created).toEqual({ id: expect.any(String), ...input });
        await expect(repo.findById(created.id)).resolves.toEqual(created);
      });

      it('keeps any currency and amounts past 2^31 minor units (a Bali card payment)', async () => {
        // 30 000 000 IDR = 3·10⁹ minor units: an INT column would overflow here.
        const input = tx({
          description: 'Villa rent',
          amount: { amountMinor: -3_000_000_000, currency: 'IDR' },
          amountUahMinor: -7_830_000,
          category: 'travel',
          mcc: 7011,
        });
        const created = await repo.create(input);
        await expect(repo.findById(created.id)).resolves.toEqual({
          id: created.id,
          ...input,
        });
      });

      it('stores a null MCC for cash entries', async () => {
        const created = await repo.create(tx({ source: 'cash', mcc: null }));
        await expect(repo.findById(created.id)).resolves.toMatchObject({
          mcc: null,
        });
      });

      it('returns null for an unknown id', async () => {
        await expect(repo.findById(UNKNOWN_ID)).resolves.toBeNull();
        await expect(
          repo.update(UNKNOWN_ID, { category: 'other' }),
        ).resolves.toBeNull();
      });

      it('updates category and isTransfer, nothing else', async () => {
        const created = await repo.create(tx());
        const updated = await repo.update(created.id, {
          category: 'transfers',
          isTransfer: true,
        });
        expect(updated).toEqual({
          ...created,
          category: 'transfers',
          isTransfer: true,
        });
        await expect(repo.findById(created.id)).resolves.toEqual(updated);
      });

      it('deletes', async () => {
        const created = await repo.create(tx());
        await repo.delete(created.id);
        await expect(repo.findById(created.id)).resolves.toBeNull();
      });
    });

    describe('search', () => {
      it('takes a month as [1st 00:00, next 1st 00:00) in UTC', async () => {
        const first = await repo.create(
          tx({ bookedAt: '2026-11-01T00:00:00.000Z' }),
        );
        const last = await repo.create(
          tx({ bookedAt: '2026-11-30T23:59:59.999Z' }),
        );
        await repo.create(tx({ bookedAt: '2026-10-31T23:59:59.999Z' }));
        await repo.create(tx({ bookedAt: '2026-12-01T00:00:00.000Z' }));

        const { items, total } = await repo.search({
          ...all,
          period: { from: '2026-11', to: '2026-11' },
        });
        expect(total).toBe(2);
        expect(ids(items)).toEqual([last.id, first.id]);
      });

      it('combines source, category and a case-insensitive text filter', async () => {
        const match = await repo.create(
          tx({ source: 'cash', description: 'СІЛЬПО Київ' }),
        );
        await repo.create(tx({ source: 'monobank', description: 'Сільпо' })); // other source
        await repo.create(
          tx({ source: 'wise', description: 'Сільпо', category: 'other' }),
        );
        await repo.create(tx({ source: 'cash', description: 'ATB' }));

        const { items, total } = await repo.search({
          ...all,
          sources: ['cash', 'wise'],
          category: 'groceries',
          query: '  сільпо ',
        });
        expect(total).toBe(1);
        expect(ids(items)).toEqual([match.id]);
      });

      it('pages newest first, with a stable order for equal dates', async () => {
        const newest = await repo.create(
          tx({ bookedAt: '2026-11-20T12:00:00.000Z' }),
        );
        for (let i = 0; i < 5; i++) await repo.create(tx()); // same bookedAt

        const pages: Transaction[] = [];
        for (let skip = 0; skip < 6; skip += 2) {
          const page = await repo.search({ ...all, skip, take: 2 });
          expect(page.total).toBe(6);
          pages.push(...page.items);
        }
        expect(pages[0].id).toBe(newest.id);
        expect(new Set(ids(pages)).size).toBe(6); // no row repeated or skipped across pages
      });
    });

    describe('uncategorizedDescriptions', () => {
      it('lists only the user\'s own spending still in "other", most frequent first', async () => {
        const uncategorized = { category: 'other', mcc: null } as const;
        for (const description of [
          'Warung B',
          'Warung A',
          'Pepito',
          'Pepito',
        ]) {
          await repo.create(tx({ ...uncategorized, description }));
        }
        await repo.create(
          tx({ ...uncategorized, description: 'Zeta', isTransfer: true }),
        );
        await repo.create(
          tx({
            ...uncategorized,
            description: 'Refund',
            amount: { amountMinor: 5_000, currency: 'UAH' },
            amountUahMinor: 5_000,
          }),
        );
        await repo.create(tx({ description: 'Silpo' }));

        await other.create(tx({ ...uncategorized, description: 'Bob only' }));

        await expect(repo.uncategorizedDescriptions(10)).resolves.toEqual([
          'Pepito',
          'Warung A',
          'Warung B',
        ]);
        await expect(repo.uncategorizedDescriptions(2)).resolves.toEqual([
          'Pepito',
          'Warung A',
        ]);
      });
    });

    describe('suggestMerchants', () => {
      it('returns distinct matching descriptions, alphabetical, up to the limit', async () => {
        for (const description of [
          'Silpo',
          'Silpo',
          'Sushi Silpo',
          'ATB',
          'Bolt',
          'Silk Way',
        ]) {
          await repo.create(tx({ description }));
        }
        await expect(repo.suggestMerchants(' SIL', 10)).resolves.toEqual([
          'Silk Way',
          'Silpo',
          'Sushi Silpo',
        ]);
        await expect(repo.suggestMerchants('sil', 2)).resolves.toEqual([
          'Silk Way',
          'Silpo',
        ]);
      });
    });

    describe('spendingByCategory', () => {
      it('sums money out per category, without transfers and income, biggest first', async () => {
        await repo.create(
          tx({ category: 'groceries', amountUahMinor: -10_000 }),
        );
        await repo.create(
          tx({ category: 'groceries', amountUahMinor: -5_000 }),
        );
        await repo.create(tx({ category: 'travel', amountUahMinor: -90_000 }));
        await repo.create(
          tx({
            category: 'transfers',
            amountUahMinor: -40_000,
            isTransfer: true,
          }),
        );
        await repo.create(tx({ category: 'income', amountUahMinor: 100_000 }));
        await repo.create(
          tx({ category: 'health', bookedAt: '2026-12-02T12:00:00.000Z' }),
        );

        await expect(
          repo.spendingByCategory({
            period: { from: '2026-11', to: '2026-11' },
          }),
        ).resolves.toEqual([
          { category: 'travel', spentMinor: 90_000, count: 1 },
          { category: 'groceries', spentMinor: 15_000, count: 2 },
        ]);
        const allTime = await repo.spendingByCategory();
        expect(allTime.map((r) => r.category)).toEqual([
          'travel',
          'groceries',
          'health',
        ]);
      });
    });

    describe('display currency', () => {
      // Synthetic rows; 40 and 50 UAH per dollar keep the arithmetic readable.
      beforeEach(async () => {
        await addRates('USD', { '2026-11-15': '40', '2026-12-01': '50' });
        await repo.create(tx({ description: 'uah', amountUahMinor: -40_000 }));
        await repo.create(
          tx({
            description: 'usd',
            category: 'restaurants',
            amount: { amountMinor: -700, currency: 'USD' },
            amountUahMinor: -28_001,
          }),
        );
        await repo.create(
          tx({
            description: 'usdt',
            category: 'travel',
            amount: { amountMinor: -300, currency: 'USDT' },
            amountUahMinor: -12_000,
          }),
        );
        // No rate cached for 20 November: the latest earlier one (15th) applies.
        await repo.create(
          tx({
            description: 'no-rate-day',
            bookedAt: '2026-11-20T12:00:00.000Z',
            amountUahMinor: -40_020,
          }),
        );
        // 22:30 UTC on 30 November is already 1 December in Kyiv: December's rate, November's month.
        await repo.create(
          tx({
            description: 'kyiv-day',
            category: 'travel',
            bookedAt: '2026-11-30T22:30:00.000Z',
            amountUahMinor: -50_000,
          }),
        );
      });

      const shown = async (displayCurrency?: 'UAH' | 'USD') => {
        const { items } = await repo.search({ ...all, displayCurrency });
        return Object.fromEntries(items.map((t) => [t.description, t.display]));
      };

      it('shows the stored hryvnias by default', async () => {
        expect((await shown())['usd']).toEqual({
          amountMinor: -28_001,
          currency: 'UAH',
        });
      });

      it('converts at the rate of the Kyiv booking day; dollars and stablecoins stay exact', async () => {
        const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
        expect(await shown('USD')).toEqual({
          uah: usd(-1_000),
          usd: usd(-700),
          usdt: usd(-300),
          'no-rate-day': usd(-1_001), // 400.20 / 40 = 10.005: the half rounds away from zero
          'kyiv-day': usd(-1_000),
        });
      });

      it('sums the summary in the display currency, row by row', async () => {
        await expect(
          repo.spendingByCategory({ displayCurrency: 'USD' }),
        ).resolves.toEqual([
          { category: 'groceries', spentMinor: 2_001, count: 2 },
          { category: 'travel', spentMinor: 1_300, count: 2 },
          { category: 'restaurants', spentMinor: 700, count: 1 },
        ]);
        await expect(
          repo.spendingByMonth({ displayCurrency: 'USD' }),
        ).resolves.toEqual([{ month: '2026-11', spentMinor: 4_001 }]);
      });

      it('lists the Kyiv booking days of the matching rows only', async () => {
        await other.create(tx({ bookedAt: '2026-10-01T12:00:00.000Z' }));
        await expect(repo.bookingDays()).resolves.toEqual([
          '2026-11-15',
          '2026-11-20',
          '2026-12-01',
        ]);
        await expect(
          repo.bookingDays({ category: 'restaurants' }),
        ).resolves.toEqual(['2026-11-15']);
      });
    });

    describe('periods and the summary filter', () => {
      const spend = (bookedAt: string, amountUahMinor: number, more = {}) =>
        repo.create(tx({ bookedAt, amountUahMinor, ...more }));

      it('takes a period across a new year, both months included', async () => {
        const dec = await spend('2025-12-01T00:00:00.000Z', -100);
        const feb = await spend('2026-02-28T23:59:59.999Z', -100);
        await spend('2025-11-30T23:59:59.999Z', -100);
        await spend('2026-03-01T00:00:00.000Z', -100);
        const { items } = await repo.search({
          ...all,
          period: { from: '2025-12', to: '2026-02' },
        });
        expect(ids(items)).toEqual([feb.id, dec.id]);
      });

      it('sums spending per month, oldest first, without transfers and income', async () => {
        await spend('2025-12-10T10:00:00.000Z', -10_000);
        await spend('2025-12-20T10:00:00.000Z', -5_000);
        await spend('2026-02-10T10:00:00.000Z', -7_000);
        await spend('2026-02-11T10:00:00.000Z', -99_000, {
          isTransfer: true,
          category: 'transfers',
        });
        await spend('2026-02-12T10:00:00.000Z', 50_000, { category: 'income' });
        await spend('2026-04-01T10:00:00.000Z', -1_000); // outside the period

        await expect(
          repo.spendingByMonth({ period: { from: '2025-12', to: '2026-03' } }),
        ).resolves.toEqual([
          { month: '2025-12', spentMinor: 15_000 },
          { month: '2026-02', spentMinor: 7_000 },
        ]);
        expect((await repo.spendingByMonth()).map((m) => m.month)).toEqual([
          '2025-12',
          '2026-02',
          '2026-04',
        ]);
      });

      it('narrows both summaries by source, category and text, like the feed', async () => {
        await spend('2026-11-10T10:00:00.000Z', -10_000, {
          source: 'wise',
          description: 'Warung Sari',
          category: 'restaurants',
        });
        await spend('2026-11-11T10:00:00.000Z', -20_000, {
          source: 'monobank',
          description: 'Warung Sari',
          category: 'restaurants',
        });
        await spend('2026-11-12T10:00:00.000Z', -40_000, {
          source: 'wise',
          description: 'Bintang Market',
          category: 'groceries',
        });
        const narrow = {
          sources: ['wise'] as const,
          category: 'restaurants' as const,
          query: 'warung',
        };
        await expect(repo.spendingByCategory(narrow)).resolves.toEqual([
          { category: 'restaurants', spentMinor: 10_000, count: 1 },
        ]);
        await expect(repo.spendingByMonth(narrow)).resolves.toEqual([
          { month: '2026-11', spentMinor: 10_000 },
        ]);
      });

      it('reads % and _ in the search text as letters, in the feed and the summary', async () => {
        await spend('2026-11-10T10:00:00.000Z', -10_000, {
          description: '100% Arabica',
        });
        await spend('2026-11-11T10:00:00.000Z', -20_000, {
          description: 'Silpo',
        });
        expect((await repo.search({ ...all, query: '%' })).total).toBe(1);
        await expect(repo.spendingByMonth({ query: '%' })).resolves.toEqual([
          { month: '2026-11', spentMinor: 10_000 },
        ]);
        await expect(repo.spendingByMonth({ query: '_' })).resolves.toEqual([]);
      });

      it("cuts months at midnight in the user's zone, not in UTC", async () => {
        // 00:30 on 1 December in Bali (UTC+8) is 16:30 on 30 November in UTC.
        const balinese = await spend('2026-11-30T16:30:00.000Z', -100);
        // 23:30 on 30 November in Bali.
        await spend('2026-11-30T15:30:00.000Z', -40);
        const bali = 'Asia/Makassar';
        const { items } = await repo.search({
          ...all,
          period: { from: '2026-12', to: '2026-12' },
          timeZone: bali,
        });
        expect(ids(items)).toEqual([balinese.id]);
        await expect(
          repo.spendingByMonth({
            period: { from: '2026-11', to: '2026-12' },
            timeZone: bali,
          }),
        ).resolves.toEqual([
          { month: '2026-11', spentMinor: 40 },
          { month: '2026-12', spentMinor: 100 },
        ]);
        // In UTC both are November, as before zones.
        await expect(repo.spendingByMonth()).resolves.toEqual([
          { month: '2026-11', spentMinor: 140 },
        ]);
        await expect(repo.months(bali)).resolves.toEqual([
          '2026-12',
          '2026-11',
        ]);
        await expect(repo.months()).resolves.toEqual(['2026-11']);
      });

      it('lists the months that have rows, newest first, and counts rows by exact description', async () => {
        await spend('2026-02-10T10:00:00.000Z', -1, { description: 'Silpo' });
        await spend('2025-12-10T10:00:00.000Z', 5, { description: 'Silpo' });
        await spend('2026-02-11T10:00:00.000Z', -1, { description: 'silpo' });
        await other.create(tx({ bookedAt: '2024-01-10T10:00:00.000Z' }));
        await expect(repo.months()).resolves.toEqual(['2026-02', '2025-12']);
        await expect(repo.countByDescription('Silpo')).resolves.toBe(2);
        await expect(repo.countByDescription('Sil')).resolves.toBe(0);
      });
    });

    describe('findUnmarked', () => {
      it("returns the source's rows in the window that are not transfers, with their hash, oldest first", async () => {
        await repo.createImported([
          { ...tx({ bookedAt: '2026-11-15T12:00:05.000Z' }), importHash: 'b' },
          { ...tx({ bookedAt: '2026-11-15T12:00:00.000Z' }), importHash: 'a' },
          {
            ...tx({ bookedAt: '2026-11-15T12:00:01.000Z', isTransfer: true }),
            importHash: 'marked',
          },
          {
            ...tx({ bookedAt: '2026-11-15T12:00:02.000Z', source: 'wise' }),
            importHash: 'wise',
          },
          {
            ...tx({ bookedAt: '2026-11-15T12:10:00.000Z' }),
            importHash: 'late',
          },
        ]);
        const cash = await repo.create(
          tx({ bookedAt: '2026-11-15T12:00:03.000Z' }),
        );
        await other.createImported([{ ...tx(), importHash: 'other' }]);

        const found = await repo.findUnmarked({
          source: 'monobank',
          from: '2026-11-15T12:00:00.000Z',
          to: '2026-11-15T12:00:05.000Z',
        });
        expect(found.map((t) => t.importHash)).toEqual(['a', null, 'b']);
        expect(found[1].id).toBe(cash.id);
      });
    });

    describe('markTransfers', () => {
      it('marks the given rows as own transfers in one call and leaves the rest', async () => {
        const a = await repo.create(tx({ description: 'To white card' }));
        const b = await repo.create(tx({ description: 'From black card' }));
        const untouched = await repo.create(tx({ description: 'Silpo' }));

        await expect(repo.markTransfers([a.id, b.id])).resolves.toBe(2);

        for (const id of [a.id, b.id])
          await expect(repo.findById(id)).resolves.toMatchObject({
            isTransfer: true,
            category: 'transfers',
          });
        await expect(repo.findById(untouched.id)).resolves.toEqual(untouched);
      });

      it("does nothing for an empty list, unknown ids or another user's rows", async () => {
        const mine = await repo.create(tx());
        await expect(repo.markTransfers([])).resolves.toBe(0);
        await expect(other.markTransfers([mine.id])).resolves.toBe(0);
        await expect(repo.findById(mine.id)).resolves.toEqual(mine);
      });
    });

    describe('isolation between users', () => {
      it("never returns, changes or deletes another user's row", async () => {
        const mine = await repo.create(tx({ description: 'Silpo' }));

        await expect(other.findById(mine.id)).resolves.toBeNull();
        await expect(
          other.update(mine.id, { category: 'other' }),
        ).resolves.toBeNull();
        await other.delete(mine.id);
        await expect(repo.findById(mine.id)).resolves.toEqual(mine);
      });

      it("keeps search, suggestions and totals to the user's own rows", async () => {
        await repo.create(
          tx({ description: 'Silpo', amountUahMinor: -10_000 }),
        );
        await other.create(
          tx({ description: 'Silk Way', amountUahMinor: -99_000 }),
        );

        expect((await repo.search(all)).total).toBe(1);
        await expect(repo.suggestMerchants('sil', 10)).resolves.toEqual([
          'Silpo',
        ]);
        await expect(repo.spendingByCategory()).resolves.toEqual([
          { category: 'groceries', spentMinor: 10_000, count: 1 },
        ]);
      });

      it('lets two users import the same statement row', async () => {
        await expect(
          repo.createImported([{ ...tx(), importHash: 'same' }]),
        ).resolves.toBe(1);
        await expect(other.existingImportHashes(['same'])).resolves.toEqual(
          new Set(),
        );
        await expect(
          other.createImported([{ ...tx(), importHash: 'same' }]),
        ).resolves.toBe(1);
      });
    });

    describe('imports', () => {
      const imported = (
        hash: string,
        overrides: Partial<NewTransaction> = {},
      ) => ({
        ...tx(overrides),
        importHash: hash,
      });

      it('inserts new rows and reports their hashes as existing', async () => {
        await expect(
          repo.createImported([
            imported('a'),
            imported('b', { description: 'ATB' }),
          ]),
        ).resolves.toBe(2);
        await expect(
          repo.existingImportHashes(['a', 'b', 'c']),
        ).resolves.toEqual(new Set(['a', 'b']));
        const { total } = await repo.search(all);
        expect(total).toBe(2);
      });

      it('skips rows already stored and repeats inside one call: re-import is a no-op', async () => {
        await repo.createImported([imported('a')]);
        await expect(
          repo.createImported([imported('a'), imported('b'), imported('b')]),
        ).resolves.toBe(1);
        await expect(
          repo.createImported([imported('a'), imported('b')]),
        ).resolves.toBe(0);
        expect((await repo.search(all)).total).toBe(2);
      });

      it('treats manual entries as having no hash', async () => {
        await repo.create(tx({ source: 'cash' }));
        await expect(repo.existingImportHashes(['a'])).resolves.toEqual(
          new Set(),
        );
        await expect(repo.existingImportHashes([])).resolves.toEqual(new Set());
      });

      it('frees the hash when the row is deleted', async () => {
        await repo.createImported([imported('a')]);
        const [row] = (await repo.search(all)).items;
        await repo.delete(row.id);
        await expect(repo.createImported([imported('a')])).resolves.toBe(1);
      });
    });

    describe('wallets', () => {
      const at = (day: number) =>
        `2026-11-${String(day).padStart(2, '0')}T12:00:00.000Z`;
      const row = (
        hash: string,
        day: number,
        balanceMinor: number | null,
        overrides: Partial<NewTransaction> = {},
      ) => ({
        ...tx({ bookedAt: at(day), ...overrides }),
        importHash: hash,
        balanceMinor,
      });

      it('stores the wallet of imported rows and tells which wallets a file’s rows are in', async () => {
        await repo.createImported([
          row('a', 1, 100, { walletId: black }),
          row('b', 2, 90, { walletId: black }),
          row('c', 3, 80),
        ]);
        const { items } = await repo.search(all);
        expect(items.map((t) => t.walletId).sort()).toEqual(
          [black, black, null].sort(),
        );
        await expect(repo.walletsOfImported(['a', 'b', 'x'])).resolves.toEqual(
          new Set([black]),
        );
        await expect(repo.walletsOfImported(['a', 'c'])).resolves.toEqual(
          new Set([black, null]),
        );
        await expect(repo.walletsOfImported([])).resolves.toEqual(new Set());
      });

      it('moves stored rows to a wallet, counting only those that changed, and fills a missing balance', async () => {
        await repo.createImported([
          row('a', 1, null),
          row('b', 2, 90, { walletId: black }),
          row('c', 3, 80, { walletId: white }),
        ]);
        await expect(
          repo.assignWallet(
            [
              { importHash: 'a', balanceMinor: 100 },
              { importHash: 'b', balanceMinor: 12345 },
              { importHash: 'c', balanceMinor: null },
              { importHash: 'missing', balanceMinor: 1 },
            ],
            white,
          ),
        ).resolves.toBe(2);
        await expect(repo.walletsOfImported(['a', 'b', 'c'])).resolves.toEqual(
          new Set([white]),
        );
        // 'a' got the file's balance; 'b' kept its own (the file's never overwrites it).
        const [{ before }] = await repo.balancesAround([white], 'UAH', {
          from: at(2),
          to: at(2),
        });
        expect(before).toEqual({ balanceMinor: 100 });
        const [{ after }] = await repo.balancesAround([white], 'UAH', {
          from: at(1),
          to: at(1),
        });
        expect(after?.balanceMinor).toBe(90);
        await expect(
          other.assignWallet([{ importHash: 'a', balanceMinor: 1 }], black),
        ).resolves.toBe(0);
      });

      it('finds the rows with a balance right before and after a window, per wallet', async () => {
        await repo.createImported([
          row('a', 1, 1_000, { walletId: black }),
          row('b', 2, 900, { walletId: black }),
          row('n', 3, null, { walletId: black }),
          row('in', 5, 700, { walletId: black }),
          row('c', 8, 500, {
            walletId: black,
            amount: { amountMinor: -100, currency: 'UAH' },
            amountUahMinor: -100,
          }),
          row('d', 9, 400, { walletId: black }),
          row('w', 4, 5, { walletId: white }),
        ]);
        await expect(
          repo.balancesAround([black, white], 'UAH', {
            from: at(5),
            to: at(5),
          }),
        ).resolves.toEqual([
          {
            walletId: black,
            before: { balanceMinor: 900 },
            after: { balanceMinor: 500, amountMinor: -100 },
          },
          { walletId: white, before: { balanceMinor: 5 }, after: null },
        ]);
        await expect(
          other.balancesAround([black], 'UAH', { from: at(5), to: at(5) }),
        ).resolves.toEqual([{ walletId: black, before: null, after: null }]);
      });

      it('narrows the feed and the summary to the wallets asked for', async () => {
        await repo.createImported([
          row('a', 1, null, { walletId: black, amountUahMinor: -100 }),
          row('b', 2, null, { walletId: white, amountUahMinor: -20 }),
          row('c', 3, null, { amountUahMinor: -3 }),
        ]);
        const onlyBlack = { wallets: [black] };
        expect((await repo.search({ ...all, ...onlyBlack })).total).toBe(1);
        expect(
          (await repo.search({ ...all, wallets: [black, white] })).total,
        ).toBe(2);
        expect((await repo.search({ ...all, wallets: [] })).total).toBe(3);
        await expect(repo.spendingByCategory(onlyBlack)).resolves.toEqual([
          { category: 'groceries', spentMinor: 100, count: 1 },
        ]);
        await expect(repo.spendingByMonth(onlyBlack)).resolves.toEqual([
          { month: '2026-11', spentMinor: 100 },
        ]);
      });

      it('knows the amount in a foreign-currency wallet only when the row was in it', async () => {
        await repo.createImported([
          row('usd', 2, 5_000, {
            walletId: black,
            amount: { amountMinor: -1_000, currency: 'USD' },
            amountUahMinor: -40_000,
          }),
          row('idr', 3, 4_000, {
            walletId: white,
            amount: { amountMinor: -6_000_000, currency: 'IDR' },
            amountUahMinor: -40_000,
          }),
        ]);
        await expect(
          repo.balancesAround([black, white], 'USD', {
            from: at(1),
            to: at(1),
          }),
        ).resolves.toEqual([
          {
            walletId: black,
            before: null,
            after: { balanceMinor: 5_000, amountMinor: -1_000 },
          },
          {
            walletId: white,
            before: null,
            after: { balanceMinor: 4_000, amountMinor: null },
          },
        ]);
      });
    });

    describe('findByAmount', () => {
      const usdIn = (bookedAt: string, amountMinor = 40_600) =>
        tx({
          source: 'wise',
          bookedAt,
          amount: { amountMinor, currency: 'USD' },
          amountUahMinor: amountMinor * 40,
          category: 'income',
          mcc: null,
        });
      const window = {
        currency: 'USD',
        amountMinor: 40_600,
        from: '2026-12-16T03:00:00.000Z',
        to: '2026-12-16T06:00:00.000Z',
      };

      it('finds exactly that amount and currency inside the window, oldest first', async () => {
        const later = await repo.create(usdIn('2026-12-16T05:00:00.000Z'));
        const edge = await repo.create(usdIn('2026-12-16T03:00:00.000Z'));
        await repo.create(usdIn('2026-12-16T04:00:00.000Z', -40_600)); // money out
        await repo.create(usdIn('2026-12-16T04:00:00.000Z', 40_601));
        await repo.create(usdIn('2026-12-16T06:00:00.001Z')); // just past the window
        await repo.create(
          tx({
            bookedAt: '2026-12-16T04:00:00.000Z',
            amount: { amountMinor: 40_600, currency: 'UAH' },
          }),
        );
        expect(ids(await repo.findByAmount(window))).toEqual([
          edge.id,
          later.id,
        ]);
      });

      it("never finds another user's rows", async () => {
        await other.create(usdIn('2026-12-16T04:00:00.000Z'));
        await expect(repo.findByAmount(window)).resolves.toEqual([]);
      });
    });

    describe('rules', () => {
      it('applies a new rule to every row with that exact description, and only those', async () => {
        const jar1 = await repo.create(
          tx({ description: 'To my jar', category: 'transfers' }),
        );
        const jar2 = await repo.create(
          tx({ description: 'To my jar', category: 'transfers' }),
        );
        const other = await repo.create(tx({ description: 'To my jar 2' }));

        const { rule, updated } = await repo.saveRule('To my jar', {
          isTransfer: true,
        });

        expect(updated).toBe(2);
        expect(rule).toEqual({
          id: expect.any(String),
          description: 'To my jar',
          category: null,
          isTransfer: true,
          createdAt: expect.any(String),
        });
        for (const id of [jar1.id, jar2.id]) {
          await expect(repo.findById(id)).resolves.toMatchObject({
            isTransfer: true,
            category: 'transfers', // the rule leaves the category alone
          });
        }
        await expect(repo.findById(other.id)).resolves.toMatchObject({
          isTransfer: false,
        });
      });

      it('leaves the own-transfer flag of a returned payment alone', async () => {
        const paid = await repo.create(
          tx({ description: 'Sent money to Shop', category: 'other' }),
        );
        const back = await repo.create(
          tx({
            description: 'Sent money to Shop',
            category: 'other',
            isTransfer: true,
            returned: true,
          }),
        );

        const { updated } = await repo.saveRule('Sent money to Shop', {
          category: 'groceries',
          isTransfer: false,
        });

        expect(updated).toBe(2);
        await expect(repo.findById(back.id)).resolves.toMatchObject({
          category: 'groceries',
          isTransfer: true,
          returned: true,
        });
        await expect(repo.findById(paid.id)).resolves.toMatchObject({
          category: 'groceries',
          isTransfer: false,
          returned: false,
        });
      });

      it('merges a second save into the same rule and re-applies all of it', async () => {
        const row = await repo.create(
          tx({ description: 'Ketut', category: 'transfers' }),
        );
        const first = await repo.saveRule('Ketut', { category: 'transport' });
        // A row imported after the first save, before the second.
        const later = await repo.create(
          tx({ description: 'Ketut', category: 'transfers' }),
        );

        const second = await repo.saveRule('Ketut', { isTransfer: false });

        expect(second.rule).toMatchObject({
          id: first.rule.id,
          category: 'transport',
          isTransfer: false,
        });
        expect(second.updated).toBe(2);
        await expect(repo.findById(later.id)).resolves.toMatchObject({
          category: 'transport',
        });
        await expect(repo.findById(row.id)).resolves.toMatchObject({
          category: 'transport',
        });
        await expect(repo.listRules()).resolves.toHaveLength(1);
      });

      it('lists rules by description and deletes them without touching rows', async () => {
        const row = await repo.create(tx({ description: 'Silpo' }));
        await repo.saveRule('Silpo', { category: 'restaurants' });
        await repo.saveRule('ATB', { category: 'groceries' });

        const rules = await repo.listRules();
        expect(rules.map((r) => r.description)).toEqual(['ATB', 'Silpo']);

        await expect(repo.deleteRule(rules[1].id)).resolves.toBe(true);
        await expect(repo.deleteRule(rules[1].id)).resolves.toBe(false);
        await expect(repo.listRules()).resolves.toHaveLength(1);
        await expect(repo.findById(row.id)).resolves.toMatchObject({
          category: 'restaurants',
        });
      });

      it("keeps users' rules and rows apart", async () => {
        const bobs = await other.create(tx({ description: 'To my jar' }));
        const { rule, updated } = await repo.saveRule('To my jar', {
          isTransfer: true,
        });

        expect(updated).toBe(0);
        await expect(other.findById(bobs.id)).resolves.toMatchObject({
          isTransfer: false,
        });
        await expect(other.listRules()).resolves.toEqual([]);
        await expect(other.deleteRule(rule.id)).resolves.toBe(false);
        await expect(repo.listRules()).resolves.toHaveLength(1);
        // Bob may have a rule with the same description: unique per user, not globally.
        await expect(
          other.saveRule('To my jar', { isTransfer: false }),
        ).resolves.toMatchObject({
          updated: 1,
        });
      });
    });
  });
}
