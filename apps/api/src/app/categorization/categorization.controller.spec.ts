import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { RateLimitGuard } from '../rate-limit/rate-limit.guard';
import {
  InMemoryRateLimitStore,
  RateLimitStore,
} from '../rate-limit/rate-limit.store';
import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { TransactionsRepository } from '../transactions/transactions.repository';
import { AiUsageStore, InMemoryAiUsageStore } from './ai-usage.store';
import { CategorySuggester } from './category-suggester';
import { CategorySuggestionsRepository } from './category-suggestions.repository';
import { InMemoryCategorySuggestionsRepository } from './in-memory-category-suggestions.repository';
import { CategorizationController } from './categorization.controller';
import { CategorizationService } from './categorization.service';
import { CATEGORIZATION_OPTIONS } from './categorization.options';
import { FakeCategorySuggester } from './fake-category-suggester';
import { uncategorizedSpending } from './testing/uncategorized-spending';

// HTTP level: status codes and the daily limits are the contract the web app relies on. The
// demo's 403 comes from JwtAuthGuard (any non-GET), covered by the auth tests.
describe('CategorizationController (HTTP)', () => {
  let app: INestApplication;

  async function start(suggester: CategorySuggester): Promise<void> {
    const transactions = new InMemoryTransactionsRepository();
    await transactions.create('alice', uncategorizedSpending('Starbucks Ubud'));
    // The controller with its own providers and fakes; the real module would also pull in
    // TransactionsModule and its database.
    const moduleRef = await Test.createTestingModule({
      controllers: [CategorizationController],
      providers: [
        CategorizationService,
        RateLimitGuard,
        { provide: CATEGORIZATION_OPTIONS, useValue: { provider: 'fake' } },
        { provide: CategorySuggester, useValue: suggester },
        { provide: TransactionsRepository, useValue: transactions },
        { provide: RateLimitStore, useValue: new InMemoryRateLimitStore() },
        { provide: AiUsageStore, useValue: new InMemoryAiUsageStore() },
        {
          provide: CategorySuggestionsRepository,
          useValue: new InMemoryCategorySuggestionsRepository(),
        },
      ],
    }).compile();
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
  }

  afterEach(() => app.close());

  const suggest = () =>
    request(app.getHttpServer()).post('/categorization/suggestions');

  it('reports whether suggestions are on and who answers', async () => {
    await start(new FakeCategorySuggester());

    await request(app.getHttpServer())
      .get('/categorization/status')
      .expect(200, { enabled: true, provider: 'fake' });
  });

  it('answers 200 with the suggestions', async () => {
    await start(new FakeCategorySuggester());

    const expected = {
      suggestions: [{ description: 'Starbucks Ubud', category: 'restaurants' }],
      unchecked: 0,
    };
    await suggest().expect(200, expected);
    // Stored: the page gets it back on the next visit for free.
    await request(app.getHttpServer())
      .get('/categorization/suggestions')
      .expect(200, expected);
  });

  it('skips a suggestion with 204 and validates the body', async () => {
    await start(new FakeCategorySuggester());
    await suggest().expect(200);

    await request(app.getHttpServer())
      .post('/categorization/suggestions/dismiss')
      .send({ description: 'Starbucks Ubud' })
      .expect(204);
    await request(app.getHttpServer())
      .get('/categorization/suggestions')
      .expect(200, { suggestions: [], unchecked: 0 });
    await request(app.getHttpServer())
      .post('/categorization/suggestions/dismiss')
      .send({})
      .expect(400);
  });

  it('answers 503 "temporarily unavailable" when the provider cannot answer', async () => {
    await start(new FakeCategorySuggester('quota'));

    const response = await suggest().expect(503);
    expect(response.body.message).toBe(
      'AI suggestions are temporarily unavailable. Try again later.',
    );
  });

  it("answers 429 with a Retry-After once the user's daily limit is used", async () => {
    await start(new FakeCategorySuggester());
    for (let i = 0; i < 10; i++) await suggest().expect(200);

    const response = await suggest().expect(429);
    expect(response.body.message).toBe(
      "You have used today's AI suggestions. Try again tomorrow.",
    );
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });
});
