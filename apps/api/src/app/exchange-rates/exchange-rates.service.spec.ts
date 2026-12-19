import { ServiceUnavailableException } from '@nestjs/common';
import { DayRates } from './exchange-rates.repository';
import { ExchangeRatesService } from './exchange-rates.service';
import { InMemoryExchangeRatesRepository } from './in-memory-exchange-rates.repository';
import { RateSource } from './rate-source';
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
    expect(result[0]).toEqual({ ok: false, reason: 'NBU has no rate for BTC' });
    expect(result[1].ok).toBe(true);
  });

  it('does not cache a day that is not published yet', async () => {
    const [result] = await service.toUah([
      usd('2026-12-20T10:00:00.000Z', -100),
    ]);
    expect(result).toEqual({
      ok: false,
      reason: 'no NBU rate published for 2026-12-20 yet',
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

  it('fetches many days with a bounded pool', async () => {
    let active = 0;
    let peak = 0;
    const slow = new (class extends RateSource {
      async fetchDay(): Promise<DayRates> {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
        return new Map([['USD', '45']]);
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
});
