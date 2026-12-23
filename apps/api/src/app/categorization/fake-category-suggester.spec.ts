import { AiUnavailableError } from './ai-unavailable.error';
import { FakeCategorySuggester } from './fake-category-suggester';

describe('FakeCategorySuggester', () => {
  it('suggests by keyword and skips names it does not know', async () => {
    await expect(
      new FakeCategorySuggester().suggest([
        'Starbucks Kyiv',
        'IVAN P.',
        'Bolt',
      ]),
    ).resolves.toEqual({
      suggestions: [
        { description: 'Starbucks Kyiv', category: 'restaurants' },
        { description: 'Bolt', category: 'transport' },
      ],
      usage: null,
    });
  });

  it('answers like a used-up free tier in quota mode', async () => {
    await expect(
      new FakeCategorySuggester('quota').suggest(['Bolt']),
    ).rejects.toMatchObject({
      constructor: AiUnavailableError,
      reason: 'quota',
    });
  });
});
