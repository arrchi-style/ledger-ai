import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { AiUnavailableError } from './ai-unavailable.error';
import { InMemoryAiUsageStore } from './ai-usage.store';
import { CategorySuggester, type SuggestionResult } from './category-suggester';
import type { CategorizationOptions } from './categorization.options';
import { CategorizationService } from './categorization.service';
import { FakeCategorySuggester } from './fake-category-suggester';
import { uncategorizedSpending } from './testing/uncategorized-spending';

const groq: CategorizationOptions = {
  provider: 'groq',
  model: 'openai/gpt-oss-20b',
  apiKey: 'test',
};

/** A model that answers with fixed token counts and remembers the names it was given. */
class CountingSuggester extends CategorySuggester {
  readonly asked: (readonly string[])[] = [];

  async suggest(descriptions: readonly string[]): Promise<SuggestionResult> {
    this.asked.push(descriptions);
    return {
      suggestions: [{ description: descriptions[0], category: 'restaurants' }],
      usage: { promptTokens: 900, outputTokens: 40 },
    };
  }
}

async function setup(
  suggester: CategorySuggester,
  options: CategorizationOptions = groq,
) {
  const transactions = new InMemoryTransactionsRepository();
  const usage = new InMemoryAiUsageStore();
  for (const name of ['Warung Bu Rah', 'Warung Bu Rah', 'Crate Cafe']) {
    await transactions.create('alice', uncategorizedSpending(name));
  }
  await transactions.create('bob', uncategorizedSpending('Bob only'));
  const service = new CategorizationService(
    transactions,
    suggester,
    usage,
    options,
  );
  return { service, usage };
}

describe('CategorizationService', () => {
  it('asks about the user\'s own names in "other", most frequent first, and counts the tokens', async () => {
    const suggester = new CountingSuggester();
    const { service, usage } = await setup(suggester);

    await expect(service.suggestFor('alice')).resolves.toEqual([
      { description: 'Warung Bu Rah', category: 'restaurants' },
    ]);
    expect(suggester.asked).toEqual([['Warung Bu Rah', 'Crate Cafe']]);
    await expect(usage.since('2000-01-01')).resolves.toMatchObject([
      {
        provider: 'groq',
        model: 'openai/gpt-oss-20b',
        requests: 1,
        failures: 0,
        promptTokens: 900,
        outputTokens: 40,
      },
    ]);
  });

  it('does not call the model when nothing is left in "other"', async () => {
    const suggester = new CountingSuggester();
    const { service, usage } = await setup(suggester);

    await expect(service.suggestFor('carol')).resolves.toEqual([]);
    expect(suggester.asked).toEqual([]);
    await expect(usage.since('2000-01-01')).resolves.toEqual([]);
  });

  it('counts a failed request and passes the error on', async () => {
    const { service, usage } = await setup(new FakeCategorySuggester('quota'));

    await expect(service.suggestFor('alice')).rejects.toBeInstanceOf(
      AiUnavailableError,
    );
    await expect(usage.since('2000-01-01')).resolves.toMatchObject([
      { requests: 1, failures: 1, promptTokens: 0 },
    ]);
  });

  it('does not count the fake: it costs nothing', async () => {
    const { service, usage } = await setup(new FakeCategorySuggester(), {
      provider: 'fake',
    });

    await service.suggestFor('alice');
    await expect(usage.since('2000-01-01')).resolves.toEqual([]);
  });

  it('still answers when the usage count cannot be saved', async () => {
    const { service, usage } = await setup(new CountingSuggester());
    vi.spyOn(usage, 'record').mockRejectedValue(new Error('db down'));

    await expect(service.suggestFor('alice')).resolves.toHaveLength(1);
  });

  it.each([
    [groq, { enabled: true, provider: 'groq' }],
    [{ provider: 'none' } as const, { enabled: false, provider: null }],
  ])('reports its status', async (options, status) => {
    const { service } = await setup(new CountingSuggester(), options);
    expect(service.status()).toEqual(status);
  });
});
