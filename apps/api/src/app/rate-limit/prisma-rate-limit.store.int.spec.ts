// Integration test: real Postgres. Run with `npx nx run api:test-int`.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaRateLimitStore } from './prisma-rate-limit.store';

const prisma = new PrismaService();
const store = new PrismaRateLimitStore(prisma);
const minute = 60_000;
const at = (iso: string) => new Date(iso);

afterAll(() => prisma.$disconnect());

describe('PrismaRateLimitStore', () => {
  beforeEach(() => prisma.$executeRaw`TRUNCATE rate_limits`);

  it('counts hits per key in the current window and says when it ends', async () => {
    const now = at('2026-12-23T10:00:30.000Z');
    await expect(store.hit('login:1.2.3.4', minute, now)).resolves.toEqual({
      count: 1,
      resetAt: at('2026-12-23T10:01:00.000Z'),
    });
    await expect(
      store.hit('login:1.2.3.4', minute, now),
    ).resolves.toMatchObject({ count: 2 });
    await expect(
      store.hit('login:5.6.7.8', minute, now),
    ).resolves.toMatchObject({ count: 1 });
  });

  it('starts again in the next window', async () => {
    await store.hit('k', minute, at('2026-12-23T10:00:59.000Z'));
    await expect(
      store.hit('k', minute, at('2026-12-23T10:01:00.000Z')),
    ).resolves.toMatchObject({
      count: 1,
    });
  });

  it('loses no hit when many instances count the same key at once', async () => {
    const now = at('2026-12-23T10:00:00.000Z');
    const hits = await Promise.all(
      Array.from({ length: 25 }, () => store.hit('k', minute, now)),
    );
    expect(hits.map((h) => h.count).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 25 }, (_, i) => i + 1),
    );
  });

  it('purges windows that started before the cutoff', async () => {
    await store.hit('old', minute, at('2026-12-21T10:00:00.000Z'));
    await store.hit('new', minute, at('2026-12-23T10:00:00.000Z'));
    await expect(store.purge(at('2026-12-22T10:00:00.000Z'))).resolves.toBe(1);
    await expect(
      store.hit('new', minute, at('2026-12-23T10:00:00.000Z')),
    ).resolves.toMatchObject({
      count: 2,
    });
  });
});
