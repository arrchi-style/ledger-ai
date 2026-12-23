// Integration test: real Postgres. Run with `npx nx run api:test-int`.
import { PrismaService } from '../prisma/prisma.service';
import { PrismaAiUsageStore } from './prisma-ai-usage.store';

const prisma = new PrismaService();
const store = new PrismaAiUsageStore(prisma);
const groq = { provider: 'groq', model: 'openai/gpt-oss-20b' };
const at = (iso: string) => new Date(iso);

afterAll(() => prisma.$disconnect());

describe('PrismaAiUsageStore', () => {
  beforeEach(() => prisma.$executeRaw`TRUNCATE ai_usage`);

  it('adds up requests, failures and tokens per UTC day, provider and model', async () => {
    const day = at('2026-12-23T08:00:00.000Z');
    await store.record(
      { ...groq, ok: true, usage: { promptTokens: 950, outputTokens: 700 } },
      day,
    );
    await store.record(
      { ...groq, ok: true, usage: { promptTokens: 900, outputTokens: 650 } },
      at('2026-12-23T23:59:00.000Z'),
    );
    await store.record({ ...groq, ok: false, usage: null }, day);
    await store.record(
      {
        provider: 'gemini',
        model: 'gemini-3.8-flash',
        ok: false,
        usage: null,
      },
      day,
    );
    await store.record(
      { ...groq, ok: true, usage: { promptTokens: 10, outputTokens: 5 } },
      at('2026-12-24T00:00:01.000Z'),
    );

    await expect(store.since('2026-12-23')).resolves.toEqual([
      {
        day: '2026-12-24',
        ...groq,
        requests: 1,
        failures: 0,
        promptTokens: 10,
        outputTokens: 5,
      },
      {
        day: '2026-12-23',
        provider: 'gemini',
        model: 'gemini-3.8-flash',
        requests: 1,
        failures: 1,
        promptTokens: 0,
        outputTokens: 0,
      },
      {
        day: '2026-12-23',
        ...groq,
        requests: 3,
        failures: 1,
        promptTokens: 1850,
        outputTokens: 1350,
      },
    ]);
    await expect(store.since('2026-12-24')).resolves.toHaveLength(1);
  });

  it('loses no increment when instances record at once', async () => {
    const now = at('2026-12-23T12:00:00.000Z');
    await Promise.all(
      Array.from({ length: 20 }, () =>
        store.record(
          { ...groq, ok: true, usage: { promptTokens: 1, outputTokens: 2 } },
          now,
        ),
      ),
    );

    await expect(store.since('2026-12-23')).resolves.toMatchObject([
      { requests: 20, promptTokens: 20, outputTokens: 40 },
    ]);
  });
});
