import type { CategoryPrompt } from './category-prompt';
import { LlmCategorySuggester } from './llm-category-suggester';

/** A provider that answers with a fixed text and remembers what it was asked. */
class ScriptedSuggester extends LlmCategorySuggester {
  readonly prompts: CategoryPrompt[] = [];

  constructor(private readonly answer: string) {
    super();
  }

  protected async complete(prompt: CategoryPrompt): Promise<string> {
    this.prompts.push(prompt);
    return this.answer;
  }
}

describe('LlmCategorySuggester', () => {
  it('asks the provider with the shared prompt and returns the checked answer', async () => {
    const suggester = new ScriptedSuggester(
      '{"suggestions":[{"id":0,"category":"restaurants"},{"id":1,"category":"other"}]}',
    );

    await expect(
      suggester.suggest(['CAFE LUNA', 'PAYPAL *X']),
    ).resolves.toEqual([{ description: 'CAFE LUNA', category: 'restaurants' }]);
    expect(suggester.prompts).toHaveLength(1);
    expect(suggester.prompts[0].user).toContain('"name":"CAFE LUNA"');
  });

  it('does not call the provider for an empty list', async () => {
    const suggester = new ScriptedSuggester('unused');

    await expect(suggester.suggest([])).resolves.toEqual([]);
    expect(suggester.prompts).toHaveLength(0);
  });
});
