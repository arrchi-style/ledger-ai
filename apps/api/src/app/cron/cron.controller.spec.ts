import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ExchangeRatesRepository } from '../exchange-rates/exchange-rates.repository';
import { InMemoryExchangeRatesRepository } from '../exchange-rates/in-memory-exchange-rates.repository';
import { RateSource } from '../exchange-rates/rate-source';
import { FakeRateSource } from '../exchange-rates/testing/fake-rate-source';
import {
  InMemoryRateLimitStore,
  RateLimitStore,
} from '../rate-limit/rate-limit.store';
import { BACKFILL_DAYS_PER_RUN } from './cron.controller';
import { CronModule } from './cron.module';

describe('GET /cron/daily', () => {
  let app: INestApplication;
  let rates: InMemoryExchangeRatesRepository;
  let limits: InMemoryRateLimitStore;

  beforeEach(async () => {
    rates = new InMemoryExchangeRatesRepository();
    limits = new InMemoryRateLimitStore();
    const moduleRef = await Test.createTestingModule({ imports: [CronModule] })
      .overrideProvider(ExchangeRatesRepository)
      .useValue(rates)
      .overrideProvider(RateSource)
      .useValue(new FakeRateSource({}, { USD: '45' }))
      .overrideProvider(RateLimitStore)
      .useValue(limits)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    vi.stubEnv('CRON_SECRET', 'cron-secret');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await app.close();
  });

  const call = () => request(app.getHttpServer()).get('/cron/daily');

  it('is not there without CRON_SECRET', async () => {
    vi.stubEnv('CRON_SECRET', '');
    await call().set('Authorization', 'Bearer ').expect(404);
  });

  it('refuses a call without the secret', async () => {
    await call().expect(401);
    await call().set('Authorization', 'Bearer wrong').expect(401);
  });

  it('fills the rate cache and purges old rate-limit windows', async () => {
    await limits.hit(
      'login:1.2.3.4',
      60_000,
      new Date(Date.now() - 2 * 86_400_000),
    );
    await limits.hit('login:1.2.3.4', 60_000);

    const res = await call()
      .set('Authorization', 'Bearer cron-secret')
      .expect(200);

    expect(res.body.rates.cached).toBe(BACKFILL_DAYS_PER_RUN);
    expect(res.body.rates.missing).toBeGreaterThan(0); // the rest of the history: next runs
    expect(rates.days.size).toBe(BACKFILL_DAYS_PER_RUN);
    expect(rates.days.has('2015-01-01')).toBe(true); // oldest first
    expect(res.body.purgedRateLimits).toBe(1);
  });
});
