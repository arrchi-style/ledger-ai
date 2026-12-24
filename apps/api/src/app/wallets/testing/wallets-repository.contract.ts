import { beforeEach, describe, expect, it } from 'vitest';
import {
  WalletNameTakenError,
  type WalletsRepository,
} from '../wallets.repository';

const black = {
  source: 'monobank',
  currency: 'UAH',
  name: 'Mono Black',
} as const;
const white = {
  source: 'monobank',
  currency: 'UAH',
  name: 'Mono White',
} as const;

/** One behaviour for every implementation: the in-memory one and Postgres. */
export function walletsRepositoryContract(
  name: string,
  setup: () => Promise<{
    repository: WalletsRepository;
    userIds: readonly [string, string];
  }>,
): void {
  describe(`${name} (wallets contract)`, () => {
    let repo: WalletsRepository;
    let alice: string;
    let bob: string;

    beforeEach(async () => {
      const s = await setup();
      repo = s.repository;
      [alice, bob] = s.userIds;
    });

    it('creates wallets and lists them by name', async () => {
      const w = await repo.create(alice, white);
      const b = await repo.create(alice, black);
      const cash = await repo.create(alice, {
        source: 'cash',
        currency: null,
        name: 'Cash',
      });
      expect(w).toEqual({ id: expect.any(String), ...white });
      expect(await repo.list(alice)).toEqual([cash, b, w]);
      expect(await repo.findById(alice, b.id)).toEqual(b);
    });

    it('refuses a second wallet with the same name, but not for another user', async () => {
      await repo.create(alice, black);
      await expect(
        repo.create(alice, { ...white, name: black.name }),
      ).rejects.toBeInstanceOf(WalletNameTakenError);
      await expect(repo.create(bob, black)).resolves.toMatchObject(black);
    });

    it('renames, refusing a name another wallet has', async () => {
      const b = await repo.create(alice, black);
      const w = await repo.create(alice, white);
      expect(await repo.rename(alice, b.id, 'Black')).toEqual({
        ...b,
        name: 'Black',
      });
      await expect(repo.rename(alice, w.id, 'Black')).rejects.toBeInstanceOf(
        WalletNameTakenError,
      );
      // Its own name again is no conflict.
      expect(await repo.rename(alice, w.id, white.name)).toEqual(w);
    });

    it('keeps users apart', async () => {
      const b = await repo.create(alice, black);
      expect(await repo.list(bob)).toEqual([]);
      expect(await repo.findById(bob, b.id)).toBeNull();
      expect(await repo.rename(bob, b.id, 'Mine')).toBeNull();
      expect(await repo.delete(bob, b.id)).toBe(false);
      expect(await repo.findById(alice, b.id)).toEqual(b);
    });

    it('deletes', async () => {
      const b = await repo.create(alice, black);
      expect(await repo.delete(alice, b.id)).toBe(true);
      expect(await repo.delete(alice, b.id)).toBe(false);
      expect(await repo.list(alice)).toEqual([]);
    });
  });
}
