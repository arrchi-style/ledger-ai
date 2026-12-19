// Integration test: real Postgres. Run with `npx nx run api:test-int`.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaExchangeRatesRepository } from './prisma-exchange-rates.repository';

const prisma = new PrismaService();
const repository = new PrismaExchangeRatesRepository(prisma);

afterAll(() => prisma.$disconnect());

describe('PrismaExchangeRatesRepository', () => {
  beforeEach(() => prisma.$executeRaw`TRUNCATE exchange_rates`);

  it('round-trips a day without losing digits or shifting the date', async () => {
    await repository.saveDays(
      new Map([
        [
          '2026-11-14',
          new Map([
            ['USD', '45.3849'],
            ['IDR', '0.0024885'],
            ['XYZ', '0.0000000025'],
          ]),
        ],
      ]),
    );
    const found = await repository.findDays(['2026-11-14', '2026-11-15']);
    expect([...found.keys()]).toEqual(['2026-11-14']);
    expect(Object.fromEntries(found.get('2026-11-14') ?? [])).toEqual({
      USD: '45.3849',
      IDR: '0.0024885',
      XYZ: '0.0000000025',
    });
  });

  it('saving the same day twice is a no-op', async () => {
    const day = new Map([['USD', '45.3849']]);
    await repository.saveDays(new Map([['2026-11-14', day]]));
    await repository.saveDays(
      new Map([['2026-11-14', new Map([['USD', '99']])]]),
    );
    const found = await repository.findDays(['2026-11-14']);
    expect(found.get('2026-11-14')?.get('USD')).toBe('45.3849');
  });

  it('saves a year of days in one call', async () => {
    const days = new Map<string, Map<string, string>>();
    for (let i = 0; i < 365; i++) {
      const day = new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
      days.set(
        day,
        new Map(
          Array.from({ length: 45 }, (_, c) => [
            `C${String(c).padStart(2, '0')}`,
            '1.5',
          ]),
        ),
      );
    }
    await repository.saveDays(days);
    const found = await repository.findDays(['2025-01-01', '2025-12-31']);
    expect(found.get('2025-12-31')?.size).toBe(45);
    expect(found.size).toBe(2);
  });

  it('finds nothing for an empty list', async () => {
    expect((await repository.findDays([])).size).toBe(0);
  });

  it('refuses a non-positive rate (CHECK constraint)', async () => {
    await expect(
      repository.saveDays(new Map([['2026-11-14', new Map([['USD', '0']])]])),
    ).rejects.toThrow();
  });
});
