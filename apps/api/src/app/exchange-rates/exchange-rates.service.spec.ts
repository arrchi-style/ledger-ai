import { ServiceUnavailableException } from '@nestjs/common';
import { DayRates } from './exchange-rates.repository';
import { ExchangeRatesService } from './exchange-rates.service';
import { InMemoryExchangeRatesRepository } from './in-memory-exchange-rates.repository';
import { RateSource, RateSourceError } from './rate-source';
import { FakeRateSource } from './testing/fake-rate-source';

const NOV_14 = { USD: '45.3849', IDR: '0.0024885' };
const NOV_16 = { USD: '45.4274' };

describe('ExchangeRatesService', () => {
  let repository: InMemoryExchangeRatesRepository;
  let source: FakeRateSource;
  let service: ExchangeRatesService;

  beforeEach(() => {
    repository = new InMemoryExchangeRatesRepository();
    source = new FakeRateSource({ '2026-11-14': NOV_14, '2026-11-16': NOV_16 });
    service = new ExchangeRatesService(repository, source);
  });

  const usd = (bookedAt: string, amountMinor: number) => ({
    bookedAt,
    amount: { amountMinor, currency: 'USD' },
  });

  it('converts at the booking day rate, in input order', async () => {
    const result = await service.toUah([
      usd('2026-11-16T10:00:00.000Z', -10_000),
      usd('2026-11-14T10:00:00.000Z', -10_000),
      {
        bookedAt: '2026-11-14T11:00:00.000Z',
        amount: { amountMinor: -16_500_000, currency: 'IDR' },
      },
    ]);
    expect(result).toEqual([
      { ok: true, amountUahMinor: -454_274 },
      { ok: true, amountUahMinor: -453_849 },
      { ok: true, amountUahMinor: -41_060 },
    ]);
  });

  it('fetches each day once, then serves it from the cache', async () => {
    await service.toUah([
      usd('2026-11-14T10:00:00.000Z', -100),
      usd('2026-11-14T18:00:00.000Z', -200),
    ]);
    await service.toUah([usd('2026-11-14T12:00:00.000Z', -300)]);
    expect(source.asked).toEqual(['2026-11-14']);
    expect(repository.days.get('2026-11-14')?.get('USD')).toBe('45.3849');
  });

  it('needs no rate for UAH', async () => {
    const result = await service.toUah([
      {
        bookedAt: '2026-11-14T10:00:00.000Z',
        amount: { amountMinor: -500, currency: 'UAH' },
      },
    ]);
    expect(result).toEqual([{ ok: true, amountUahMinor: -500 }]);
    expect(source.asked).toEqual([]);
  });

  it('prices dollar stablecoins as USD', async () => {
    const [result] = await service.toUah([
      {
        bookedAt: '2026-11-14T10:00:00.000Z',
        amount: { amountMinor: -10_000, currency: 'USDT' },
      },
    ]);
    expect(result).toEqual({ ok: true, amountUahMinor: -453_849 });
  });

  it('fails only the row whose currency NBU does not quote', async () => {
    const result = await service.toUah([
      {
        bookedAt: '2026-11-14T10:00:00.000Z',
        amount: { amountMinor: -100, currency: 'BTC' },
      },
      usd('2026-11-14T10:00:00.000Z', -100),
    ]);
    expect(result[0]).toEqual({
      ok: false,
      code: 'nbu-no-rate',
      params: { currency: 'BTC' },
    });
    expect(result[1].ok).toBe(true);
  });

  it('does not cache a day that is not published yet', async () => {
    const [result] = await service.toUah([
      usd('2026-12-20T10:00:00.000Z', -100),
    ]);
    expect(result).toEqual({
      ok: false,
      code: 'nbu-rate-not-published',
      params: { day: '2026-12-20' },
    });
    await service.toUah([usd('2026-12-20T10:00:00.000Z', -100)]);
    expect(source.asked).toEqual(['2026-12-20', '2026-12-20']);
    expect(repository.days.has('2026-12-20')).toBe(false);
  });

  it('answers 503 when NBU is down, converting nothing', async () => {
    source.failing = true;
    await expect(
      service.toUah([usd('2026-11-14T10:00:00.000Z', -100)]),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  const yearOfDays = (year: number) =>
    Array.from({ length: 365 }, (_, i) =>
      usd(new Date(Date.UTC(year, 0, 1 + i, 10)).toISOString(), -100),
    );

  it('prices a year on an empty cache with one range request', async () => {
    source = new FakeRateSource({}, { USD: '45' });
    service = new ExchangeRatesService(repository, source);
    const result = await service.toUah(yearOfDays(2026));
    expect(result.every((r) => r.ok)).toBe(true);
    expect(source.rangesAsked).toEqual([['2026-01-01', '2026-12-31']]);
    expect(source.asked).toEqual([]);
    expect(repository.days.size).toBe(365);
  });

  it('asks only for the days the cache lacks', async () => {
    source = new FakeRateSource({}, { USD: '45' });
    service = new ExchangeRatesService(repository, source);
    await service.toUah(yearOfDays(2026).slice(0, 100)); // 1 Jan … 10 Apr
    await service.toUah(yearOfDays(2026).slice(0, 200)); // … 19 Jul
    expect(source.rangesAsked).toEqual([
      ['2026-01-01', '2026-04-10'],
      ['2026-04-11', '2026-07-19'],
    ]);
  });

  it('splits days far apart into requests of at most a year', async () => {
    source = new FakeRateSource({}, { USD: '45' });
    service = new ExchangeRatesService(repository, source);
    await service.toUah([
      ...yearOfDays(2024).slice(0, 4),
      ...yearOfDays(2026).slice(0, 4),
    ]);
    expect(source.rangesAsked).toEqual([
      ['2024-01-01', '2024-01-04'],
      ['2026-01-01', '2026-01-04'],
    ]);
  });

  it('fetches a few days one by one, without a range request', async () => {
    source = new FakeRateSource({}, { USD: '45' });
    service = new ExchangeRatesService(repository, source);
    await service.toUah(yearOfDays(2026).slice(0, 3));
    expect(source.rangesAsked).toEqual([]);
    expect(source.asked).toEqual(['2026-01-01', '2026-01-02', '2026-01-03']);
  });

  it('asks day by day for what the range did not have, and caches none of it unpublished', async () => {
    // The range knows 14 and 16 November only; the 15th and a future day are not published.
    const days = ['2026-11-14', '2026-11-15', '2026-11-16', '2026-12-20'];
    const result = await service.toUah(
      days.map((d) => usd(`${d}T10:00:00.000Z`, -100)),
    );
    expect(source.rangesAsked).toEqual([['2026-11-14', '2026-12-20']]);
    expect(source.asked).toEqual(['2026-11-15', '2026-12-20']);
    expect(result.map((r) => r.ok)).toEqual([true, false, true, false]);
    expect([...repository.days.keys()].sort()).toEqual([
      '2026-11-14',
      '2026-11-16',
    ]);
  });

  it('falls back to day by day when the range endpoint fails', async () => {
    source = new FakeRateSource({}, { USD: '45' });
    source.failingRange = true;
    service = new ExchangeRatesService(repository, source);
    const result = await service.toUah(yearOfDays(2026).slice(0, 5));
    expect(result.every((r) => r.ok)).toBe(true);
    expect(source.asked).toHaveLength(5);
  });

  it('answers 503 when both endpoints are down', async () => {
    source.failing = true;
    await expect(service.toUah(yearOfDays(2026).slice(0, 5))).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('fetches many days with a bounded pool when the range is unavailable', async () => {
    let active = 0;
    let peak = 0;
    const slow = new (class extends RateSource {
      async fetchDay(): Promise<DayRates> {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
        return new Map([['USD', '45']]);
      }
      async fetchRange(): Promise<Map<string, DayRates>> {
        throw new RateSourceError('down');
      }
    })();
    service = new ExchangeRatesService(repository, slow);
    const items = Array.from({ length: 20 }, (_, i) =>
      usd(`2026-10-${String(i + 1).padStart(2, '0')}T10:00:00.000Z`, -100),
    );
    const result = await service.toUah(items);
    expect(result.every((r) => r.ok)).toBe(true);
    expect(repository.days.size).toBe(20);
    expect(peak).toBe(4);
  });

  describe('backfill', () => {
    it('caches the missing days oldest first, at most maxDays per call, in range requests', async () => {
      source = new FakeRateSource({}, { USD: '45' });
      service = new ExchangeRatesService(repository, source);
      await service.toUah(yearOfDays(2026).slice(9, 10)); // 10 Jan cached (a daily request)

      await expect(
        service.backfill('2026-01-01', '2026-01-31', 20),
      ).resolves.toEqual({ cached: 20, missing: 10 });
      expect(source.rangesAsked).toEqual([['2026-01-01', '2026-01-21']]);

      await expect(
        service.backfill('2026-01-01', '2026-01-31', 20),
      ).resolves.toEqual({ cached: 10, missing: 0 });
      await expect(
        service.backfill('2026-01-01', '2026-01-31', 20),
      ).resolves.toEqual({ cached: 0, missing: 0 });
      expect(source.rangesAsked).toHaveLength(2); // nothing asked once full
      expect(source.asked).toEqual(['2026-01-10']);
    });

    it('leaves a day NBU has not published yet for the next run', async () => {
      source = new FakeRateSource({ '2026-01-01': { USD: '45' } });
      service = new ExchangeRatesService(repository, source);
      await expect(
        service.backfill('2026-01-01', '2026-01-02', 10),
      ).resolves.toEqual({ cached: 1, missing: 1 });
    });
  });
});
