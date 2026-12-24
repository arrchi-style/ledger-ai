import { beforeEach, describe, expect, it } from 'vitest';
import type { BudgetsRepository } from '../budgets.repository';

/** One behaviour for every implementation: the in-memory one and Postgres. */
export function budgetsRepositoryContract(
  name: string,
  setup: () => Promise<{
    repository: BudgetsRepository;
    userIds: readonly [string, string];
  }>,
): void {
  describe(`${name} (budgets contract)`, () => {
    let repo: BudgetsRepository;
    let alice: string;
    let bob: string;

    beforeEach(async () => {
      const s = await setup();
      repo = s.repository;
      [alice, bob] = s.userIds;
    });

    it('lists budgets oldest start first', async () => {
      await repo.save(alice, {
        fromMonth: '2026-11',
        amountMinor: 500_00,
        currency: 'USD',
      });
      await repo.save(alice, {
        fromMonth: '2026-03',
        amountMinor: 20_000_00,
        currency: 'UAH',
      });
      expect(await repo.list(alice)).toEqual([
        { fromMonth: '2026-03', amountMinor: 20_000_00, currency: 'UAH' },
        { fromMonth: '2026-11', amountMinor: 500_00, currency: 'USD' },
      ]);
    });

    it('saving the same month again replaces it', async () => {
      await repo.save(alice, {
        fromMonth: '2026-03',
        amountMinor: 20_000_00,
        currency: 'UAH',
      });
      const saved = await repo.save(alice, {
        fromMonth: '2026-03',
        amountMinor: 600_00,
        currency: 'USD',
      });
      expect(saved).toEqual({
        fromMonth: '2026-03',
        amountMinor: 600_00,
        currency: 'USD',
      });
      expect(await repo.list(alice)).toEqual([saved]);
    });

    it('keeps users apart', async () => {
      await repo.save(alice, {
        fromMonth: '2026-03',
        amountMinor: 20_000_00,
        currency: 'UAH',
      });
      expect(await repo.list(bob)).toEqual([]);
      expect(await repo.delete(bob, '2026-03')).toBe(false);
      expect(await repo.list(alice)).toHaveLength(1);
    });

    it('deletes by starting month', async () => {
      await repo.save(alice, {
        fromMonth: '2026-03',
        amountMinor: 20_000_00,
        currency: 'UAH',
      });
      expect(await repo.delete(alice, '2026-03')).toBe(true);
      expect(await repo.delete(alice, '2026-03')).toBe(false);
      expect(await repo.list(alice)).toEqual([]);
    });
  });
}
