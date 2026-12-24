import { BudgetsRepository } from '../budgets/budgets.repository';
import { InMemoryBudgetsRepository } from '../budgets/in-memory-budgets.repository';
import { InMemoryWalletsRepository } from '../wallets/in-memory-wallets.repository';
import { WalletsRepository } from '../wallets/wallets.repository';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MAX_IMPORT_BYTES } from '@ledger-ai/shared/models';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { validationPipe } from '../../configure-app';
import { ExchangeRatesRepository } from '../exchange-rates/exchange-rates.repository';
import { InMemoryExchangeRatesRepository } from '../exchange-rates/in-memory-exchange-rates.repository';
import { RateSource } from '../exchange-rates/rate-source';
import { FakeRateSource } from '../exchange-rates/testing/fake-rate-source';
import { InMemoryP2pOrdersRepository } from '../p2p/in-memory-p2p-orders.repository';
import { P2pOrdersRepository } from '../p2p/p2p-orders.repository';
import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { TransactionsRepository } from '../transactions/transactions.repository';
import { ImportsModule } from './imports.module';
import {
  InMemoryRateLimitStore,
  RateLimitStore,
} from '../rate-limit/rate-limit.store';

// HTTP level: multipart parsing, the size limit and validation are configuration, so they are
// tested through a real request. No auth guard here: that is AuthModule's job and its tests.
describe('ImportsController (HTTP)', () => {
  let app: INestApplication;
  let limits: InMemoryRateLimitStore;
  const fixture = readFileSync(
    join(__dirname, 'parsers/fixtures/monobank-en.csv'),
  );

  beforeEach(async () => {
    limits = new InMemoryRateLimitStore();
    const moduleRef = await Test.createTestingModule({
      imports: [ImportsModule],
    })
      .overrideProvider(RateLimitStore)
      .useValue(limits)
      .overrideProvider(BudgetsRepository)
      .useValue(new InMemoryBudgetsRepository())
      .overrideProvider(WalletsRepository)
      .useValue(new InMemoryWalletsRepository())
      .overrideProvider(TransactionsRepository)
      .useValue(new InMemoryTransactionsRepository())
      // No database and no network in a unit test.
      .overrideProvider(ExchangeRatesRepository)
      .useValue(new InMemoryExchangeRatesRepository())
      .overrideProvider(P2pOrdersRepository)
      .useValue(new InMemoryP2pOrdersRepository())
      .overrideProvider(RateSource)
      .useValue(new FakeRateSource({}, { USD: '40' }))
      .compile();
    app = moduleRef.createNestApplication();
    // Stands in for JwtAuthGuard (not part of this module): the signed-in user on the request.
    app.use((req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = { sub: 'alice', email: 'alice@test.local', demo: false };
      next();
    });
    // Same pipe as main.ts.
    app.useGlobalPipes(validationPipe());
    await app.init();
  });

  afterEach(() => app.close());

  const upload = (
    path: string,
    file: Buffer,
    /** null: no source field, the server recognizes the bank. */
    source: string | null = 'monobank',
    fields: Record<string, string> = {},
  ) =>
    Object.entries(source ? { source, ...fields } : fields)
      .reduce(
        (req, [name, value]) => req.field(name, value),
        request(app.getHttpServer()).post(path),
      )
      .attach('file', file, {
        filename: 'statement.csv',
        contentType: 'text/csv',
      });

  it('previews, then imports, then reports everything as duplicates', async () => {
    const preview = await upload('/imports/preview', fixture).expect(200);
    expect(preview.body).toMatchObject({ newCount: 9, duplicateCount: 0 });

    await upload('/imports', fixture).expect(200, {
      inserted: 9,
      duplicates: 0,
      errors: [],
    });
    await upload('/imports', fixture).expect(200, {
      inserted: 0,
      duplicates: 9,
      errors: [],
    });
  });

  it('rejects a request without a file', async () => {
    await request(app.getHttpServer())
      .post('/imports/preview')
      .field('source', 'monobank')
      .expect(400);
  });

  it('rejects a source without a parser', async () => {
    await upload('/imports/preview', fixture, 'cash').expect(400);
  });

  it('recognizes the bank when no source is sent', async () => {
    // Not Monobank: the helper's default source must not be what makes this pass.
    const wise = readFileSync(
      join(__dirname, 'parsers/fixtures/wise-usd-fees-included.csv'),
    );
    const { body } = await upload('/imports/preview', wise, null).expect(200);
    expect(body.source).toBe('wise');
  });

  it('recognizes a Binance P2P order history and accepts its format by name', async () => {
    const p2p = readFileSync(
      join(__dirname, 'parsers/fixtures/binance-p2p-uk.csv'),
    );
    const { body } = await upload('/imports/preview', p2p, null).expect(200);
    expect(body.source).toBe('binance-p2p');
    await upload('/imports/preview', p2p, 'binance-p2p').expect(200);
  });

  it('answers 422 with a code for a file it does not recognize', async () => {
    const { body } = await upload(
      '/imports/preview',
      Buffer.from('a,b\n1,2'),
      null,
    ).expect(422);
    expect(body).toMatchObject({
      code: 'unknown-format',
      message: expect.stringContaining('Unknown statement format'),
    });
  });

  it('answers 400 with a code for a file that is not UTF-8 text', async () => {
    const { body } = await upload(
      '/imports/preview',
      Buffer.from([0xff, 0xfe, 0x00]),
      null,
    ).expect(400);
    expect(body.code).toBe('file-not-utf8');
  });

  it('says which line stopped the import when no row could be read', async () => {
    const header = readFileSync(
      join(__dirname, 'parsers/fixtures/monobank-en.csv'),
      'utf8',
    ).split('\n')[0];
    const { body } = await upload(
      '/imports',
      Buffer.from(`${header}\nnot,a,row`),
      'monobank',
    ).expect(422);
    expect(body).toMatchObject({
      code: 'nothing-to-import',
      params: { firstError: { line: 2, code: 'column-count' } },
    });
  });

  describe('statement time zone (Binance)', () => {
    const binance = readFileSync(
      join(__dirname, 'parsers/fixtures/binance-uk.csv'),
    );

    it('reads the form field as minutes from UTC', async () => {
      const { body } = await upload('/imports/preview', binance, 'binance', {
        utcOffsetMinutes: '480',
      }).expect(200);
      // 12:00 in the file, exported in UTC+8.
      expect(body.rows[0].bookedAt).toBe('2026-12-16T04:00:00.000Z');
    });

    it.each(['abc', '1.5', '900', '-800'])(
      'rejects %j with 400',
      async (value) => {
        await upload('/imports/preview', binance, 'binance', {
          utcOffsetMinutes: value,
        }).expect(400);
      },
    );
  });

  it('answers 429 with Retry-After past 60 imports a minute for one user', async () => {
    // Both this window and the next: the request may land just past the minute boundary.
    for (const at of [Date.now(), Date.now() + 60_000])
      for (let i = 0; i < 60; i++)
        await limits.hit('imports:alice', 60_000, new Date(at));
    const res = await upload('/imports/preview', fixture).expect(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('stops a file over the limit with 413', async () => {
    await upload(
      '/imports/preview',
      Buffer.alloc(MAX_IMPORT_BYTES + 1, 'a'),
    ).expect(413);
  });
});
