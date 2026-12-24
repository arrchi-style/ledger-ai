import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { InMemoryExchangeRatesRepository } from '../exchange-rates/in-memory-exchange-rates.repository';
import { FakeRateSource } from '../exchange-rates/testing/fake-rate-source';
import { InMemoryP2pOrdersRepository } from '../p2p/in-memory-p2p-orders.repository';
import { P2pMatcher } from '../p2p/p2p-matcher';
import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { ImportsService } from './imports.service';

// Synthetic statement, never real data.
const fixture = readFileSync(
  join(__dirname, 'parsers/fixtures/monobank-en.csv'),
);
const header = fixture.toString('utf8').split('\n')[0];

const USER = 'alice';

describe('ImportsService', () => {
  let repository: InMemoryTransactionsRepository;
  let service: ImportsService;
  let rates: FakeRateSource;
  let p2pOrders: InMemoryP2pOrdersRepository;

  beforeEach(() => {
    repository = new InMemoryTransactionsRepository();
    p2pOrders = new InMemoryP2pOrdersRepository();
    // Made-up round rates for any day: 1 USD = 40 UAH, 1 IDR = 0.0025 UAH.
    rates = new FakeRateSource({}, { USD: '40', IDR: '0.0025' });
    service = new ImportsService(
      repository,
      new ExchangeRatesService(new InMemoryExchangeRatesRepository(), rates),
      p2pOrders,
      new P2pMatcher(repository, p2pOrders),
    );
  });

  const all = {
    userId: USER,
    sources: [],
    category: 'all',
    query: '',
    skip: 0,
    take: 100,
  } as const;

  it('previews without writing anything', async () => {
    const preview = await service.preview(USER, 'monobank', fixture);
    expect(preview).toMatchObject({
      source: 'monobank',
      newCount: 9,
      duplicateCount: 0,
      errors: [],
    });
    expect(preview.rows[0]).toEqual({
      line: 2,
      bookedAt: '2026-11-14T17:42:10.000Z',
      description: 'Warung Makan Sari',
      amount: { amountMinor: -16_500_000, currency: 'IDR' },
      amountUahMinor: -41_250,
      category: 'restaurants',
      isTransfer: false,
      returned: false,
      duplicate: false,
    });
    expect((await repository.search(all)).total).toBe(0);
  });

  it('imports new rows with source, MCC and no transfer flag', async () => {
    await expect(service.commit(USER, 'monobank', fixture)).resolves.toEqual({
      inserted: 9,
      duplicates: 0,
      errors: [],
    });
    const { items } = await repository.search({ ...all, query: 'Villa' });
    expect(items[0]).toMatchObject({
      source: 'monobank',
      mcc: 7011,
      category: 'travel',
      isTransfer: false,
      amount: { amountMinor: -3_000_000_000, currency: 'IDR' },
    });
  });

  it("applies the user's rules in the preview and on import", async () => {
    await repository.saveRule(USER, 'Top-up from Wise', { isTransfer: true });
    await repository.saveRule('someone-else', 'Warung Makan Sari', {
      category: 'other',
    });

    const preview = await service.preview(USER, 'monobank', fixture);
    const topUp = preview.rows.find(
      (r) => r.description === 'Top-up from Wise',
    );
    expect(topUp).toMatchObject({ isTransfer: true, category: 'transfers' });
    // Another user's rule does not apply.
    expect(preview.rows[0]).toMatchObject({ category: 'restaurants' });

    await service.commit(USER, 'monobank', fixture);
    const { items } = await repository.search({ ...all, query: 'Top-up' });
    expect(items).toEqual([expect.objectContaining({ isTransfer: true })]);
  });

  it('makes a second import of the same file a no-op and the preview says so', async () => {
    await service.commit(USER, 'monobank', fixture);
    await expect(
      service.preview(USER, 'monobank', fixture),
    ).resolves.toMatchObject({
      newCount: 0,
      duplicateCount: 9,
    });
    await expect(
      service.commit(USER, 'monobank', fixture),
    ).resolves.toMatchObject({
      inserted: 0,
      duplicates: 9,
    });
    expect((await repository.search(all)).total).toBe(9);
  });

  it('imports only the new tail of an overlapping statement', async () => {
    const lines = fixture.toString('utf8').trim().split('\n');
    // First import: the older half. Second: the whole month.
    await service.commit(
      USER,
      'monobank',
      Buffer.from([header, ...lines.slice(5)].join('\n')),
    );
    const preview = await service.preview(USER, 'monobank', fixture);
    expect(preview).toMatchObject({ newCount: 4, duplicateCount: 5 });
    expect(preview.rows.filter((r) => !r.duplicate).map((r) => r.line)).toEqual(
      [2, 3, 4, 5],
    );
  });

  it('marks a repeated line inside one file as a duplicate', async () => {
    const line = fixture.toString('utf8').split('\n')[1];
    const preview = await service.preview(
      USER,
      'monobank',
      Buffer.from([header, line, line].join('\n')),
    );
    expect(preview.rows.map((r) => r.duplicate)).toEqual([false, true]);
  });

  it('passes line errors through and still imports the good rows', async () => {
    const text = `${header}\n"31.02.2026 10:00:00","X","5411","-1.00","-1.00","UAH","—","—","—","1.00"\n${fixture.toString('utf8').split('\n')[1]}`;
    await expect(
      service.commit(USER, 'monobank', Buffer.from(text)),
    ).resolves.toEqual({
      inserted: 1,
      duplicates: 0,
      errors: [{ line: 2, code: 'invalid-date', reason: 'invalid date' }],
    });
  });

  it('refuses a commit with nothing to import', async () => {
    await expect(
      service.commit(USER, 'monobank', Buffer.from('a,b\n1,2')),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('rejects a file that is not UTF-8 text', async () => {
    const latin1 = Buffer.from([0x63, 0x61, 0x66, 0xe9]); // "café" in Windows-1252
    await expect(service.preview(USER, 'monobank', latin1)).rejects.toThrow(
      BadRequestException,
    );
  });

  describe('recognizing the bank', () => {
    it.each([
      ['monobank-en.csv', 'monobank'],
      ['wise-idr-fees-included.csv', 'wise'],
      ['binance-uk.csv', 'binance'],
    ])('reads %s as %s when no source is given', async (name, source) => {
      const file = readFileSync(join(__dirname, 'parsers/fixtures', name));
      const preview = await service.preview(USER, undefined, file);
      expect(preview.source).toBe(source);
      expect(preview.errors).toEqual([]);
      expect(preview.newCount).toBeGreaterThan(0);
    });

    it('refuses a file it does not recognize, saying what is supported', async () => {
      await expect(
        service.preview(USER, undefined, Buffer.from('a,b\n1,2')),
      ).rejects.toThrow(/Monobank, Wise and Binance/);
    });
  });

  describe('Binance', () => {
    const binance = readFileSync(
      join(__dirname, 'parsers/fixtures/binance-uk.csv'),
    );

    it('prices USDT as USD, in the time zone the user gave', async () => {
      const preview = await service.preview(USER, 'binance', binance, {
        utcOffsetMinutes: 480,
      });
      expect(preview.errors).toEqual([]);
      expect(preview.rows[0]).toMatchObject({
        bookedAt: '2026-12-16T04:00:00.000Z',
        description: 'Binance P2P sell',
        amount: { amountMinor: -41_000, currency: 'USDT' },
        amountUahMinor: -1_640_000, // 410 USDT × 40
        isTransfer: true,
      });
      // The rates are looked up by the Kyiv dates of the UTC moments: 13 rows over six weeks
      // come in one range request.
      expect(rates.rangesAsked).toEqual([['2026-11-02', '2026-12-16']]);
      expect(rates.asked).toEqual([]);
    });

    it('imports once: a second import of the same file adds nothing', async () => {
      const options = { utcOffsetMinutes: 480 };
      await expect(
        service.commit(USER, 'binance', binance, options),
      ).resolves.toMatchObject({ inserted: 13, duplicates: 0 });
      await expect(
        service.commit(USER, 'binance', binance, options),
      ).resolves.toMatchObject({ inserted: 0, duplicates: 13 });
    });
  });

  describe('Wise', () => {
    const wise = (name: string) =>
      readFileSync(join(__dirname, 'parsers/fixtures', name));

    it('prices rows at the NBU rate and keeps conversions out of spending', async () => {
      const preview = await service.preview(
        USER,
        'wise',
        wise('wise-usd-fees-included.csv'),
      );
      expect(preview.errors).toEqual([]);
      expect(preview.rows.slice(0, 2)).toEqual([
        expect.objectContaining({
          description: 'Converted 50.00 USD to 825,500.00 IDR',
          amount: { amountMinor: -5_000, currency: 'USD' },
          amountUahMinor: -200_000, // $50 × 40
          category: 'transfers',
          isTransfer: true,
        }),
        expect.objectContaining({
          description: 'Wise fee',
          amountUahMinor: -1_600, // $0.40 × 40
          category: 'other',
          isTransfer: false,
        }),
      ]);
      // Monobank rows have a UAH amount: no rate is ever fetched for them.
      await service.preview(USER, 'monobank', fixture);
      // Three days: fetched one by one, no range request.
      expect(rates.asked).toEqual(['2026-11-10', '2026-11-20', '2026-12-06']);
    });

    it('treats the two fee export styles as the same statement: no duplicates', async () => {
      await expect(
        service.commit(USER, 'wise', wise('wise-idr-fees-included.csv')),
      ).resolves.toMatchObject({ inserted: 13, duplicates: 0 });
      await expect(
        service.preview(USER, 'wise', wise('wise-idr-fees-separate.csv')),
      ).resolves.toMatchObject({ newCount: 0, duplicateCount: 13 });
    });

    it('turns a currency without an NBU rate into a line error, not a failed import', async () => {
      const lines = wise('wise-usd-fees-included.csv')
        .toString('utf8')
        .split('\n');
      const text = [
        lines[0],
        lines[1].replaceAll(',USD,', ',XAU,'),
        lines[2],
      ].join('\n');
      const result = await service.commit(USER, 'wise', Buffer.from(text));
      expect(result.errors).toEqual([
        {
          line: 2,
          code: 'nbu-no-rate',
          params: { currency: 'XAU' },
          reason: 'NBU has no rate for XAU',
        },
        {
          line: 2,
          code: 'nbu-no-rate',
          params: { currency: 'XAU' },
          reason: 'NBU has no rate for XAU',
        },
      ]);
      expect(result.inserted).toBe(2); // line 3: the conversion and its fee
    });
  });

  describe('Monobank cards together', () => {
    const file = (name: string) =>
      readFileSync(join(__dirname, 'parsers/fixtures', name));
    // Black card in Ukrainian: buys 100 USD at 10:05 and sends 2 000 UAH to the white card.
    const black = file('monobank-uk.csv');
    // Dollar card in English: the 100 USD arrive at 10:05.
    const usd = file('monobank-en-usd.csv');
    const ukHeader = black.toString('utf8').split('\n')[0];
    const white = Buffer.from(
      `${ukHeader}\n"15.11.2026 12:00:00","З чорної картки","4829","2000.00","2000.00","UAH","—","—","—","2500.00"\n"15.11.2026 13:00:00","АТБ","5411","-120.00","-120.00","UAH","—","—","—","2380.00"\n`,
    );
    const byDescription = async (description: string) =>
      (await repository.search({ ...all, query: description })).items;

    it('prices a dollar card at the NBU rate and keeps the merchant currency', async () => {
      await service.commit(USER, 'monobank', usd);
      const [warung] = await byDescription('Warung');
      // 10.00 USD × 40 = 400.00 UAH; what the warung charged stays in IDR.
      expect(warung).toMatchObject({
        amountUahMinor: -40_000,
        amount: { amountMinor: -16_500_000, currency: 'IDR' },
        category: 'restaurants',
      });
    });

    it('marks buying dollars and black → white as own transfers, in any import order', async () => {
      await expect(
        service.commit(USER, 'monobank', usd),
      ).resolves.not.toHaveProperty('transfers');
      await expect(
        service.commit(USER, 'monobank', black),
      ).resolves.toMatchObject({
        transfers: 1,
      });
      await expect(
        service.commit(USER, 'monobank', white),
      ).resolves.toMatchObject({
        transfers: 1,
      });

      const exchange = await byDescription('Купівля валюти');
      expect(exchange).toHaveLength(2);
      expect(exchange).toEqual([
        expect.objectContaining({ isTransfer: true, category: 'transfers' }),
        expect.objectContaining({ isTransfer: true, category: 'transfers' }),
      ]);
      expect((await byDescription('На білу картку'))[0].isTransfer).toBe(true);
      expect((await byDescription('З чорної картки'))[0].isTransfer).toBe(true);
      expect((await byDescription('АТБ'))[0].isTransfer).toBe(false);
    });

    it('leaves a pair the user unmarked alone on a re-import', async () => {
      await service.commit(USER, 'monobank', black);
      await service.commit(USER, 'monobank', white);
      const [sent] = await byDescription('На білу картку');
      const [received] = await byDescription('З чорної картки');
      for (const t of [sent, received])
        await repository.update(USER, t.id, {
          isTransfer: false,
          category: 'other',
        });

      const again = await service.commit(USER, 'monobank', white);
      expect(again).toMatchObject({ inserted: 0 });
      expect(again).not.toHaveProperty('transfers');
      expect((await byDescription('З чорної картки'))[0].isTransfer).toBe(
        false,
      );
    });

    it('lets a rule saying "not a transfer" win', async () => {
      await repository.saveRule(USER, 'З чорної картки', { isTransfer: false });
      await service.commit(USER, 'monobank', black);
      await expect(
        service.commit(USER, 'monobank', white),
      ).resolves.not.toHaveProperty('transfers');
    });

    it("never pairs with another user's card", async () => {
      await service.commit('bob', 'monobank', black);
      await expect(
        service.commit(USER, 'monobank', white),
      ).resolves.not.toHaveProperty('transfers');
    });
  });

  describe('Binance P2P order history', () => {
    const fixtures = (name: string) =>
      readFileSync(join(__dirname, 'parsers/fixtures', name));
    const p2p = fixtures('binance-p2p-uk.csv');
    const UTC8 = { utcOffsetMinutes: 480 };

    /**
     * A Wise USD statement with the buyer's payment for the order opened 2026-12-16 11:48:30 at
     * UTC+8 ($406), credited 25 minutes later (Wise also writes local time).
     */
    const wiseWithPayment = Buffer.from(
      [
        fixtures('wise-usd-fees-included.csv').toString('utf8').split('\n')[0],
        'TRANSFER-2000000001,16-12-2026,16-12-2026 12:13:30.000,406.00,USD,Received money from a buyer,,1053.93,,,,A Buyer,,,,,,,,0.00,,CREDIT,DEPOSIT',
      ].join('\n'),
    );

    it('is recognized from its header and previews its completed orders as own transfers', async () => {
      const preview = await service.preview(USER, undefined, p2p, UTC8);
      expect(preview).toMatchObject({
        source: 'binance-p2p',
        newCount: 6,
        duplicateCount: 0,
        errors: [],
      });
      expect(preview.rows[0]).toEqual({
        line: 2,
        bookedAt: '2026-12-16T03:48:30.000Z',
        description: 'Binance P2P sell · 410.00 USDT',
        amount: { amountMinor: 40_600, currency: 'USD' },
        amountUahMinor: 1_624_000, // $406 × 40
        category: 'transfers',
        isTransfer: true,
        returned: false,
        duplicate: false,
        match: null, // no statement with the payment yet
      });
      // A purchase: fiat went out.
      expect(
        preview.rows.find((r) => r.description.includes('buy'))?.amount,
      ).toEqual({ amountMinor: -420_000, currency: 'UAH' });
    });

    it('matches orders imported first when the statement with the payment comes', async () => {
      await expect(service.commit(USER, undefined, p2p, UTC8)).resolves.toEqual(
        { inserted: 6, duplicates: 0, errors: [] },
      );
      await expect(
        service.commit(USER, undefined, wiseWithPayment, UTC8),
      ).resolves.toMatchObject({ inserted: 1, linked: 1 });

      const { items } = await repository.search({ ...all, query: 'buyer' });
      expect(items[0]).toMatchObject({
        isTransfer: true,
        category: 'transfers',
      });
    });

    it('matches at once when the statement came first, and shows the match in the preview', async () => {
      await service.commit(USER, undefined, wiseWithPayment, UTC8);
      const preview = await service.preview(USER, undefined, p2p, UTC8);
      expect(preview.rows[0].match).toEqual({
        source: 'wise',
        bookedAt: '2026-12-16T04:13:30.000Z',
        description: 'Received money from a buyer',
      });

      await expect(
        service.commit(USER, undefined, p2p, UTC8),
      ).resolves.toMatchObject({ inserted: 6, linked: 1 });
      const again = await service.preview(USER, undefined, p2p, UTC8);
      expect(again).toMatchObject({ newCount: 0, duplicateCount: 6 });
      expect(again.rows[0].match?.description).toBe(
        'Received money from a buyer',
      );
    });

    it('imports once: the same history again adds and links nothing', async () => {
      await service.commit(USER, undefined, wiseWithPayment, UTC8);
      await service.commit(USER, undefined, p2p, UTC8);
      await expect(service.commit(USER, undefined, p2p, UTC8)).resolves.toEqual(
        { inserted: 0, duplicates: 6, errors: [] },
      );
    });

    it('refuses a history with no completed order', async () => {
      const header = p2p.toString('utf8').split('\r\n')[0];
      await expect(
        service.commit(USER, 'binance-p2p', Buffer.from(header)),
      ).rejects.toThrow(UnprocessableEntityException);
    });
  });
});
