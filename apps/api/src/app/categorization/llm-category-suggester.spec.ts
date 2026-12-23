import type { CategoryPrompt } from './category-prompt';
import { type LlmAnswer, LlmCategorySuggester } from './llm-category-suggester';

/** A provider that answers with a fixed text and remembers what it was asked. */
class ScriptedSuggester extends LlmCategorySuggester {
  readonly prompts: CategoryPrompt[] = [];

  constructor(private readonly answer: string) {
    super();
  }

  protected async complete(prompt: CategoryPrompt): Promise<LlmAnswer> {
    this.prompts.push(prompt);
    return {
      text: this.answer,
      usage: { promptTokens: 900, outputTokens: 40 },
    };
  }
}

describe('LlmCategorySuggester', () => {
  it('asks the provider with the shared prompt and returns the checked answer with its token counts', async () => {
    const suggester = new ScriptedSuggester(
      '{"suggestions":[{"id":0,"category":"restaurants"},{"id":1,"category":"other"}]}',
    );

    await expect(
      suggester.suggest(['CAFE LUNA', 'PAYPAL *X']),
    ).resolves.toEqual({
      suggestions: [{ description: 'CAFE LUNA', category: 'restaurants' }],
      usage: { promptTokens: 900, outputTokens: 40 },
    });
    expect(suggester.prompts).toHaveLength(1);
    expect(suggester.prompts[0].user).toContain('"name":"CAFE LUNA"');
  });

  it('does not call the provider for an empty list', async () => {
    const suggester = new ScriptedSuggester('unused');

    await expect(suggester.suggest([])).resolves.toEqual({
      suggestions: [],
      usage: null,
    });
    expect(suggester.prompts).toHaveLength(0);
  });
});
