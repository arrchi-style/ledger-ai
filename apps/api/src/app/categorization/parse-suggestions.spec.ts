import { AiUnavailableError } from './ai-unavailable.error';
import { parseSuggestions } from './parse-suggestions';

const sent = ['SILPO KYIV', 'Bolt', 'IVAN P.'];

function answer(suggestions: unknown): string {
  return JSON.stringify({ suggestions });
}

describe('parseSuggestions', () => {
  it('maps each id back to the exact description that was sent', () => {
    const raw = answer([
      { id: 0, category: 'groceries' },
      { id: 1, category: 'transport' },
    ]);

    expect(parseSuggestions(raw, sent)).toEqual([
      { description: 'SILPO KYIV', category: 'groceries' },
      { description: 'Bolt', category: 'transport' },
    ]);
  });

  it('treats "other" as no suggestion', () => {
    const raw = answer([{ id: 2, category: 'other' }]);

    expect(parseSuggestions(raw, sent)).toEqual([]);
  });

  it.each([
    ['a category outside the list', { id: 0, category: 'gambling' }],
    [
      'income, which is not for a model to guess',
      { id: 0, category: 'income' },
    ],
    ['an id that was not sent', { id: 7, category: 'groceries' }],
    ['a negative id', { id: -1, category: 'groceries' }],
    ['a fractional id', { id: 0.5, category: 'groceries' }],
    ['an id as a string', { id: '0', category: 'groceries' }],
    ['not an object', 'groceries'],
  ])('drops %s', (_, item) => {
    expect(parseSuggestions(answer([item]), sent)).toEqual([]);
  });

  it('keeps the first answer when an id comes twice', () => {
    const raw = answer([
      { id: 1, category: 'transport' },
      { id: 1, category: 'travel' },
    ]);

    expect(parseSuggestions(raw, sent)).toEqual([
      { description: 'Bolt', category: 'transport' },
    ]);
  });

  it.each([
    ['text that is not JSON', 'Sure! Here are the categories:'],
    ['JSON cut off half way', '{"suggestions":[{"id":0,'],
    ['an object without suggestions', '{"items":[]}'],
    ['a bare array', '[]'],
  ])('fails as unavailable on %s', (_, raw) => {
    expect(() => parseSuggestions(raw, sent)).toThrow(AiUnavailableError);
  });
});
