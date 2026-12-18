import { beforeEach, describe, expect, it } from 'vitest';
import type { Transaction } from '@ledger-ai/shared/models';
import type {
  NewTransaction,
  TransactionsRepository,
} from '../transactions.repository';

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
    suggestMerchants: (term: string, limit: number) =>
      repo.suggestMerchants(userId, term, limit),
    spendingByCategory: (
      month?: Parameters<TransactionsRepository['spendingByCategory']>[1],
    ) => repo.spendingByCategory(userId, month),
    existingImportHashes: (hashes: readonly string[]) =>
      repo.existingImportHashes(userId, hashes),
    createImported: (
      rows: Parameters<TransactionsRepository['createImported']>[1],
    ) => repo.createImported(userId, rows),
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
    mcc: 5411,
    ...overrides,
  };
}

const ids = (items: Transaction[]) => items.map((t) => t.id);

export function transactionsRepositoryContract(
  name: string,
  /** An empty store and the ids of two existing users. */
  makeRepository: () => Promise<{
    repository: TransactionsRepository;
    userIds: readonly [string, string];
  }>,
): void {
  describe(`${name} (TransactionsRepository contract)`, () => {
    /** Alice: most tests act as her. */
    let repo: ReturnType<typeof asUser>;
    /** Bob: another user, to prove rows never cross between users. */
    let other: ReturnType<typeof asUser>;

    beforeEach(async () => {
      const { repository, userIds } = await makeRepository();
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
          month: '2026-11',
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

        await expect(repo.spendingByCategory('2026-11')).resolves.toEqual([
          { category: 'travel', spentUahMinor: 90_000, count: 1 },
          { category: 'groceries', spentUahMinor: 15_000, count: 2 },
        ]);
        const allTime = await repo.spendingByCategory();
        expect(allTime.map((r) => r.category)).toEqual([
          'travel',
          'groceries',
          'health',
        ]);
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
          { category: 'groceries', spentUahMinor: 10_000, count: 1 },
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
  });
}
