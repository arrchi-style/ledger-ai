import { beforeEach, describe, expect, it } from 'vitest';
import type { CategorySuggestionsRepository } from '../category-suggestions.repository';

/**
 * Contract tests: the same cases against every CategorySuggestionsRepository (in-memory with
 * the unit tests, Prisma against Postgres with `nx run api:test-int`).
 */
export function categorySuggestionsRepositoryContract(
  name: string,
  /** An empty store and the ids of two existing users. */
  make: () => Promise<{
    repository: CategorySuggestionsRepository;
    userIds: readonly [string, string];
  }>,
): void {
  describe(`${name} (CategorySuggestionsRepository contract)`, () => {
    let repository: CategorySuggestionsRepository;
    let alice: string;
    let bob: string;

    beforeEach(async () => {
      ({
        repository,
        userIds: [alice, bob],
      } = await make());
      await repository.save(alice, [
        { description: 'Warung Bu Rah', category: 'restaurants' },
        { description: 'Gojek', category: 'transport' },
        { description: 'PAYPAL *X7K2Q9', category: null },
      ]);
    });

    const sorted = <T extends { description: string }>(rows: T[]) =>
      [...rows].sort((a, b) => a.description.localeCompare(b.description));

    it('knows every stored description, unsure answers included, and only the ones asked about', async () => {
      await expect(
        repository.known(alice, ['Gojek', 'PAYPAL *X7K2Q9', 'New shop']),
      ).resolves.toEqual(new Set(['Gojek', 'PAYPAL *X7K2Q9']));
      await expect(repository.known(alice, [])).resolves.toEqual(new Set());
    });

    it('shows the answers with a category, for the descriptions asked about', async () => {
      await expect(
        repository
          .shown(alice, ['Warung Bu Rah', 'Gojek', 'PAYPAL *X7K2Q9'])
          .then(sorted),
      ).resolves.toEqual([
        { description: 'Gojek', category: 'transport' },
        { description: 'Warung Bu Rah', category: 'restaurants' },
      ]);
      await expect(repository.shown(alice, ['Gojek'])).resolves.toHaveLength(1);
    });

    it('keeps the first answer when a description is saved again', async () => {
      await repository.save(alice, [
        { description: 'Gojek', category: 'travel' },
      ]);
      await expect(repository.shown(alice, ['Gojek'])).resolves.toEqual([
        { description: 'Gojek', category: 'transport' },
      ]);
    });

    it('hides a skipped suggestion but still knows it', async () => {
      await repository.dismiss(alice, 'Gojek');
      await repository.dismiss(alice, 'Never stored'); // no error

      await expect(
        repository.shown(alice, ['Gojek', 'Warung Bu Rah']),
      ).resolves.toEqual([
        { description: 'Warung Bu Rah', category: 'restaurants' },
      ]);
      await expect(repository.known(alice, ['Gojek'])).resolves.toEqual(
        new Set(['Gojek']),
      );
    });

    it("keeps each user's answers apart", async () => {
      await expect(repository.known(bob, ['Gojek'])).resolves.toEqual(
        new Set(),
      );
      await repository.save(bob, [
        { description: 'Gojek', category: 'travel' },
      ]);
      await repository.dismiss(bob, 'Gojek');

      await expect(repository.shown(alice, ['Gojek'])).resolves.toEqual([
        { description: 'Gojek', category: 'transport' },
      ]);
    });
  });
}
