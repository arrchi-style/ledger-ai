import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MAX_IMPORT_BYTES } from '@ledger-ai/shared/models';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { ExchangeRatesRepository } from '../exchange-rates/exchange-rates.repository';
import { InMemoryExchangeRatesRepository } from '../exchange-rates/in-memory-exchange-rates.repository';
import { RateSource } from '../exchange-rates/rate-source';
import { FakeRateSource } from '../exchange-rates/testing/fake-rate-source';
import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { TransactionsRepository } from '../transactions/transactions.repository';
import { ImportsModule } from './imports.module';

// HTTP level: multipart parsing, the size limit and validation are configuration, so they are
// tested through a real request. No auth guard here: that is AuthModule's job and its tests.
describe('ImportsController (HTTP)', () => {
  let app: INestApplication;
  const fixture = readFileSync(
    join(__dirname, 'parsers/fixtures/monobank-en.csv'),
  );

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ImportsModule],
    })
      .overrideProvider(TransactionsRepository)
      .useValue(new InMemoryTransactionsRepository())
      // No database and no network in a unit test.
      .overrideProvider(ExchangeRatesRepository)
      .useValue(new InMemoryExchangeRatesRepository())
      .overrideProvider(RateSource)
      .useValue(new FakeRateSource())
      .compile();
    app = moduleRef.createNestApplication();
    // Stands in for JwtAuthGuard (not part of this module): the signed-in user on the request.
    app.use((req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = { sub: 'alice', email: 'alice@test.local', demo: false };
      next();
    });
    // Same pipe as main.ts.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(() => app.close());

  const upload = (path: string, file: Buffer, source = 'monobank') =>
    request(app.getHttpServer())
      .post(path)
      .field('source', source)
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
    await upload('/imports/preview', fixture, 'binance').expect(400);
  });

  it('stops a file over the limit with 413', async () => {
    await upload(
      '/imports/preview',
      Buffer.alloc(MAX_IMPORT_BYTES + 1, 'a'),
    ).expect(413);
  });
});
