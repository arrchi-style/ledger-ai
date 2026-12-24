import { InMemoryTransactionsRepository } from '../transactions/in-memory-transactions.repository';
import { AiUnavailableError } from './ai-unavailable.error';
import { InMemoryAiUsageStore } from './ai-usage.store';
import { CategorySuggester, type SuggestionResult } from './category-suggester';
import type { CategorizationOptions } from './categorization.options';
import { CategorizationService } from './categorization.service';
import { FakeCategorySuggester } from './fake-category-suggester';
import { InMemoryCategorySuggestionsRepository } from './in-memory-category-suggestions.repository';
import { uncategorizedSpending } from './testing/uncategorized-spending';

const groq: CategorizationOptions = {
  provider: 'groq',
  model: 'openai/gpt-oss-20b',
  apiKey: 'test',
};

/** A model that knows only cafés and warungs, counts its tokens and remembers what it was asked. */
class CountingSuggester extends CategorySuggester {
  readonly asked: (readonly string[])[] = [];
  failWith: Error | null = null;

  async suggest(descriptions: readonly string[]): Promise<SuggestionResult> {
    this.asked.push(descriptions);
    if (this.failWith) throw this.failWith;
    return {
      suggestions: descriptions
        .filter((d) => /warung|cafe/i.test(d))
        .map((description) => ({ description, category: 'restaurants' })),
      usage: { promptTokens: 900, outputTokens: 40 },
    };
  }
}

async function setup(
  suggester: CategorySuggester = new CountingSuggester(),
  options: CategorizationOptions = groq,
) {
  const transactions = new InMemoryTransactionsRepository();
  const usage = new InMemoryAiUsageStore();
  const stored = new InMemoryCategorySuggestionsRepository();
  for (const name of [
    'Warung Bu Rah',
    'Warung Bu Rah',
    'Crate Cafe',
    'PAYPAL *X7K2Q9',
  ]) {
    await transactions.create('alice', uncategorizedSpending(name));
  }
  await transactions.create('bob', uncategorizedSpending('Bob Cafe'));
  const service = new CategorizationService(
    transactions,
    suggester,
    usage,
    stored,
    options,
  );
  return { service, usage, transactions };
}

describe('CategorizationService', () => {
  it('asks about the user\'s own names in "other", stores the answers and counts the tokens', async () => {
    const suggester = new CountingSuggester();
    const { service, usage } = await setup(suggester);

    await expect(service.suggestFor('alice')).resolves.toEqual({
      suggestions: [
        { description: 'Warung Bu Rah', category: 'restaurants' },
        { description: 'Crate Cafe', category: 'restaurants' },
      ],
      unchecked: 0,
    });
    expect(suggester.asked).toEqual([
      ['Warung Bu Rah', 'Crate Cafe', 'PAYPAL *X7K2Q9'],
    ]);
    await expect(usage.since('2000-01-01')).resolves.toMatchObject([
      { provider: 'groq', requests: 1, promptTokens: 900, outputTokens: 40 },
    ]);
  });

  it('lists the stored suggestions without calling the model', async () => {
    const suggester = new CountingSuggester();
    const { service } = await setup(suggester);
    await expect(service.list('alice')).resolves.toEqual({
      suggestions: [],
      unchecked: 3,
    });

    await service.suggestFor('alice');
    await expect(service.list('alice')).resolves.toMatchObject({
      suggestions: [
        { description: 'Warung Bu Rah' },
        { description: 'Crate Cafe' },
      ],
      unchecked: 0,
    });
    expect(suggester.asked).toHaveLength(1);
  });

  it('never sends a name twice, "not sure" answers included: only new names go to the model', async () => {
    const suggester = new CountingSuggester();
    const { service, transactions } = await setup(suggester);
    await service.suggestFor('alice');
    await transactions.create('alice', uncategorizedSpending('Kopi Cafe'));

    await expect(service.suggestFor('alice')).resolves.toMatchObject({
      suggestions: [
        { description: 'Warung Bu Rah' },
        { description: 'Crate Cafe' },
        { description: 'Kopi Cafe' },
      ],
    });
    expect(suggester.asked[1]).toEqual(['Kopi Cafe']);

    await service.suggestFor('alice'); // nothing new: no request at all
    expect(suggester.asked).toHaveLength(2);
  });

  it('stops showing a suggestion once the description has left "other"', async () => {
    const { service, transactions } = await setup();
    await service.suggestFor('alice');
    // A rule (or an edit) gave the rows a category: the cache is not touched, the name just drops out.
    await transactions.saveRule('alice', 'Crate Cafe', {
      category: 'restaurants',
    });

    await expect(service.list('alice')).resolves.toMatchObject({
      suggestions: [{ description: 'Warung Bu Rah' }],
    });
  });

  it('does not show a skipped suggestion again, nor ask about it', async () => {
    const suggester = new CountingSuggester();
    const { service } = await setup(suggester);
    await service.suggestFor('alice');
    await service.dismiss('alice', 'Warung Bu Rah');

    await expect(service.list('alice')).resolves.toEqual({
      suggestions: [{ description: 'Crate Cafe', category: 'restaurants' }],
      unchecked: 0,
    });
    await service.suggestFor('alice');
    expect(suggester.asked).toHaveLength(1);
  });

  it('stores nothing and counts a failure when the provider cannot answer', async () => {
    const suggester = new CountingSuggester();
    suggester.failWith = new AiUnavailableError('quota', 'used up');
    const { service, usage } = await setup(suggester);

    await expect(service.suggestFor('alice')).rejects.toBeInstanceOf(
      AiUnavailableError,
    );
    await expect(service.list('alice')).resolves.toMatchObject({
      unchecked: 3,
    });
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
    const { service, usage } = await setup();
    vi.spyOn(usage, 'record').mockRejectedValue(new Error('db down'));

    await expect(service.suggestFor('alice')).resolves.toMatchObject({
      unchecked: 0,
    });
  });

  it.each([
    [groq, { enabled: true, provider: 'groq' }],
    [{ provider: 'none' } as const, { enabled: false, provider: null }],
  ])('reports its status', async (options, status) => {
    const { service } = await setup(new CountingSuggester(), options);
    expect(service.status()).toEqual(status);
  });
});
