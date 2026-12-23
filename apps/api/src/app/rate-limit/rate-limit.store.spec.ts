import { InMemoryRateLimitStore, windowStart } from './rate-limit.store';

const minute = 60_000;

describe('windowStart', () => {
  it('is the start of the fixed window, the same for any time inside it', () => {
    expect(windowStart(new Date('2026-12-23T10:00:59.999Z'), minute)).toEqual(
      new Date('2026-12-23T10:00:00.000Z'),
    );
  });
});

describe('InMemoryRateLimitStore', () => {
  it('counts per key and window, and purges old windows', async () => {
    const store = new InMemoryRateLimitStore();
    const now = new Date('2026-12-23T10:00:30.000Z');
    await store.hit('a', minute, now);
    await expect(store.hit('a', minute, now)).resolves.toEqual({
      count: 2,
      resetAt: new Date('2026-12-23T10:01:00.000Z'),
    });
    await expect(store.hit('b', minute, now)).resolves.toMatchObject({
      count: 1,
    });
    await expect(
      store.purge(new Date('2026-12-23T10:01:00.000Z')),
    ).resolves.toBe(2);
    await expect(store.hit('a', minute, now)).resolves.toMatchObject({
      count: 1,
    });
  });
});
