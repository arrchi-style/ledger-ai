import { beforeEach, describe, expect, it } from 'vitest';
import type { SessionsRepository } from '../sessions.repository';

const day = (n: number) => new Date(Date.UTC(2026, 11, n));

/**
 * Contract tests: the same cases against every SessionsRepository (in-memory with the unit
 * tests, Prisma against Postgres with `nx run api:test-int`).
 */
export function sessionsRepositoryContract(
  name: string,
  /** An empty store and the ids of two existing users. */
  make: () => Promise<{
    sessions: SessionsRepository;
    userIds: readonly [string, string];
  }>,
): void {
  describe(`${name} (SessionsRepository contract)`, () => {
    let sessions: SessionsRepository;
    let alice: string;
    let bob: string;

    beforeEach(async () => {
      ({
        sessions,
        userIds: [alice, bob],
      } = await make());
    });

    it('creates a session and finds it by id', async () => {
      const created = await sessions.create({
        userId: alice,
        tokenHash: 'h1',
        expiresAt: day(30),
      });

      expect(await sessions.findById(created.id)).toEqual({
        id: created.id,
        userId: alice,
        tokenHash: 'h1',
        previousHash: null,
        rotatedAt: null,
        expiresAt: day(30),
      });
    });

    it('rotates only from the current hash, keeping the previous one', async () => {
      const { id } = await sessions.create({
        userId: alice,
        tokenHash: 'h1',
        expiresAt: day(30),
      });
      const rotation = { at: day(2), expiresAt: day(31) };

      expect(
        await sessions.rotate(id, {
          ...rotation,
          fromHash: 'h1',
          toHash: 'h2',
        }),
      ).toBe(true);
      // A second refresh with the same old token loses the race.
      expect(
        await sessions.rotate(id, {
          ...rotation,
          fromHash: 'h1',
          toHash: 'h3',
        }),
      ).toBe(false);

      expect(await sessions.findById(id)).toMatchObject({
        tokenHash: 'h2',
        previousHash: 'h1',
        rotatedAt: day(2),
        expiresAt: day(31),
      });
    });

    it('deletes one session, and only the expired ones of one user', async () => {
      const ended = await sessions.create({
        userId: alice,
        tokenHash: 'a1',
        expiresAt: day(30),
      });
      const expired = await sessions.create({
        userId: alice,
        tokenHash: 'a2',
        expiresAt: day(5),
      });
      const live = await sessions.create({
        userId: alice,
        tokenHash: 'a3',
        expiresAt: day(30),
      });
      const bobs = await sessions.create({
        userId: bob,
        tokenHash: 'b1',
        expiresAt: day(5),
      });

      await sessions.delete(ended.id);
      await sessions.deleteExpired(alice, day(10));

      expect(await sessions.findById(ended.id)).toBeNull();
      expect(await sessions.findById(expired.id)).toBeNull();
      expect(await sessions.findById(live.id)).not.toBeNull();
      expect(await sessions.findById(bobs.id)).not.toBeNull();
    });

    it("deletes every session of one user, and only that user's", async () => {
      const a1 = await sessions.create({
        userId: alice,
        tokenHash: 'x1',
        expiresAt: day(30),
      });
      const a2 = await sessions.create({
        userId: alice,
        tokenHash: 'x2',
        expiresAt: day(30),
      });
      const b1 = await sessions.create({
        userId: bob,
        tokenHash: 'y1',
        expiresAt: day(30),
      });

      await sessions.deleteAllForUser(alice);

      expect(await sessions.findById(a1.id)).toBeNull();
      expect(await sessions.findById(a2.id)).toBeNull();
      expect(await sessions.findById(b1.id)).not.toBeNull();
    });
  });
}
