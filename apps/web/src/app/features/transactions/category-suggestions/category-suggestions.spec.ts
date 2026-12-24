import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type {
  CategorizationStatus,
  CategorySuggestionList,
  SaveRuleRequest,
  SaveRulesRequest,
  TransactionRule,
} from '@ledger-ai/shared/models';
import { Observable, of, Subject, throwError } from 'rxjs';
import { CategorizationApi } from '../../../core/data/categorization-api';
import { RulesApi } from '../../../core/data/rules-api';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { TransactionsStore } from '../transactions.store';
import { AiSuggestButton } from './ai-suggest-button';
import { CategorySuggestions } from './category-suggestions';
import { CategorySuggestionsStore } from './category-suggestions.store';

/** The two pieces as the page puts them: the button (in the summary) and the panel. */
@Component({
  imports: [AiSuggestButton, CategorySuggestions],
  providers: [CategorySuggestionsStore],
  template: `<la-ai-suggest-button /><la-category-suggestions />`,
})
class Host {
  constructor() {
    inject(CategorySuggestionsStore).init();
  }
}

const answered: CategorySuggestionList = {
  suggestions: [
    { description: 'Warung Bu Rah', category: 'restaurants' },
    { description: 'Gojek', category: 'transport' },
  ],
  unchecked: 0,
};
const nothingYet: CategorySuggestionList = { suggestions: [], unchecked: 2 };

describe('CategorySuggestions', () => {
  let status: Observable<CategorizationStatus>;
  let list: ReturnType<typeof vi.fn>;
  let suggest: ReturnType<typeof vi.fn>;
  let dismiss: ReturnType<typeof vi.fn>;
  let save: ReturnType<typeof vi.fn>;
  let rulesSaved: ReturnType<typeof vi.fn>;
  let saveMany: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    rulesSaved = vi.fn();
    saveMany = vi.fn((req: SaveRulesRequest) =>
      of({
        rules: req.rules.map((r, i) => ({
          id: `r${i}`,
          description: r.description,
          category: r.category ?? null,
          isTransfer: null,
          createdAt: '2026-12-24T00:00:00.000Z',
        })),
        updated: 5,
      }),
    );
    status = of({ enabled: true, provider: 'groq' });
    list = vi.fn(() => of(nothingYet));
    suggest = vi.fn(() => of(answered));
    dismiss = vi.fn(() => of(undefined));
    save = vi.fn((req: SaveRuleRequest) =>
      of({
        rule: {
          id: 'r1',
          description: req.description,
          category: req.category ?? null,
          isTransfer: null,
          createdAt: '2026-12-23T00:00:00.000Z',
        },
        updated: 3,
      }),
    );
  });

  async function render() {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: CategorizationApi,
          useValue: { status: () => status, list, suggest, dismiss },
        },
        { provide: RulesApi, useValue: { save, saveMany } },
        { provide: TransactionsStore, useValue: { rulesSaved } },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const saved = (): TransactionRule[] =>
      rulesSaved.mock.calls.flatMap(([rules]) => rules as TransactionRule[]);
    const el: HTMLElement = fixture.nativeElement;
    const click = async (selector: string) => {
      el.querySelector<HTMLButtonElement>(selector)?.click();
      await fixture.whenStable();
    };
    const statusText = () =>
      el.querySelector('[role="status"]')?.textContent?.trim();
    const names = () =>
      [...el.querySelectorAll('li .description')].map((d) => d.textContent);
    const button = () => el.querySelector<HTMLButtonElement>('button.ai');
    const panel = () => el.querySelector('section.panel');
    const openPanel = () => click('button.ai');
    return {
      fixture,
      el,
      saved,
      click,
      statusText,
      names,
      button,
      panel,
      openPanel,
    };
  }

  it('shows no button while the server says the feature is off, and loads nothing', async () => {
    status = of({ enabled: false, provider: null });
    const { button, panel } = await render();
    expect(button()).toBeNull();
    expect(panel()).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('shows no button when the status cannot be loaded', async () => {
    status = throwError(() => new Error('offline'));
    const { button } = await render();
    expect(button()).toBeNull();
  });

  it('is a compact button that explains itself on hover; the panel stays closed', async () => {
    const { button, panel } = await render();
    expect(button()?.textContent?.trim()).toBe('✨');
    expect(button()?.getAttribute('aria-label')).toBe(
      'Suggest categories for “Other” with AI',
    );
    expect(button()?.title).toContain('Only the names go to Groq');
    expect(button()?.getAttribute('aria-expanded')).toBe('false');
    expect(panel()).toBeNull();
    expect(suggest).not.toHaveBeenCalled();
  });

  it('asks the AI on the first press and opens the panel with the answers', async () => {
    const { el, button, openPanel, names } = await render();
    await openPanel();

    expect(suggest).toHaveBeenCalledTimes(1);
    expect(button()?.getAttribute('aria-expanded')).toBe('true');
    expect(el.textContent).toContain('AI can be wrong'); // for touch screens: no hover there
    expect(names()).toEqual(['Warung Bu Rah', 'Gojek']);
    expect(button()?.querySelector('.badge')?.textContent).toBe('2');
  });

  it('shows stored suggestions as a badge, and opens them without asking the AI', async () => {
    list.mockReturnValue(of(answered));
    const { button, panel, openPanel, names } = await render();
    expect(button()?.querySelector('.badge')?.textContent).toBe('2');
    expect(button()?.getAttribute('aria-label')).toBe(
      'AI suggestions for “Other”: 2 to review',
    );
    expect(panel()).toBeNull();

    await openPanel();
    expect(names()).toEqual(['Warung Bu Rah', 'Gojek']);
    expect(suggest).not.toHaveBeenCalled();
  });

  it('closes with the button or ✕', async () => {
    list.mockReturnValue(of(answered));
    const { panel, openPanel, click } = await render();
    await openPanel();
    await openPanel();
    expect(panel()).toBeNull();
    await openPanel();
    await click('[aria-label="Close the AI suggestions"]');
    expect(panel()).toBeNull();
  });

  it('offers to check only the new names when some are waiting', async () => {
    list.mockReturnValue(of({ ...answered, unchecked: 3 }));
    const { el, openPanel } = await render();
    await openPanel();
    expect(suggest).not.toHaveBeenCalled();
    expect(el.querySelector('button.more')?.textContent?.trim()).toBe(
      'Check new names: 3',
    );
  });

  it('says so when there is nothing left to check, without asking', async () => {
    list.mockReturnValue(of({ suggestions: [], unchecked: 0 }));
    const { el, openPanel } = await render();
    await openPanel();
    expect(suggest).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Nothing new to check in “Other”.');
  });

  it('spins and says what it is waiting for while the AI answers', async () => {
    suggest.mockReturnValue(new Subject<CategorySuggestionList>());
    const { el, button, openPanel, statusText } = await render();
    await openPanel();

    expect(button()?.disabled).toBe(true); // no second request while waiting
    expect(button()?.querySelector('la-spinner')).not.toBeNull();
    expect(el.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelector('[role="status"] la-spinner')).not.toBeNull();
    expect(statusText()).toBe(
      'Asking the AI… usually a few seconds, longer the first time.',
    );
  });

  it('saves the suggested category as a rule and tells the page', async () => {
    const { saved, openPanel, click, names, statusText } = await render();
    await openPanel();
    await click('[aria-label="Accept the category for Gojek"]');

    expect(save).toHaveBeenCalledWith({
      description: 'Gojek',
      category: 'transport',
    });
    expect(saved().map((r) => r.description)).toEqual(['Gojek']);
    expect(names()).toEqual(['Warung Bu Rah']);
    expect(statusText()).toBe(
      'Rule saved for “Gojek”. Transactions updated: 3.',
    );
  });

  it('saves the category the user picked instead', async () => {
    const { el, fixture, openPanel, click } = await render();
    await openPanel();
    const select = el.querySelector<HTMLSelectElement>(
      '[aria-label="Category for Warung Bu Rah"]',
    );
    if (!select) throw new Error('no select');
    select.value = 'groceries';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await click('[aria-label="Accept the category for Warung Bu Rah"]');

    expect(save).toHaveBeenCalledWith({
      description: 'Warung Bu Rah',
      category: 'groceries',
    });
  });

  it('accepts all suggestions in one request after a confirmation, with the categories picked', async () => {
    const { el, fixture, saved, openPanel, click, names, statusText } =
      await render();
    await openPanel();
    const select = el.querySelector<HTMLSelectElement>(
      '[aria-label="Category for Gojek"]',
    );
    if (!select) throw new Error('no select');
    select.value = 'travel';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    await click('.all button.accept');
    expect(saveMany).not.toHaveBeenCalled(); // first click only asks
    expect(el.querySelector('.all')?.textContent).toContain('Save 2 rules?');

    await click('.all button.accept');
    expect(saveMany).toHaveBeenCalledWith({
      rules: [
        { description: 'Warung Bu Rah', category: 'restaurants' },
        { description: 'Gojek', category: 'travel' },
      ],
    });
    expect(save).not.toHaveBeenCalled();
    expect(saved().map((r) => r.description)).toEqual([
      'Warung Bu Rah',
      'Gojek',
    ]);
    expect(names()).toEqual([]);
    expect(statusText()).toBe('Rules saved: 2. Transactions updated: 5.');
  });

  it('lets the user back out of accepting all', async () => {
    const { el, openPanel, click } = await render();
    await openPanel();
    await click('.all button.accept');
    await click('.all button:not(.accept)');
    expect(el.querySelector('.all')?.textContent?.trim()).toBe(
      'Accept all (2)',
    );
    expect(saveMany).not.toHaveBeenCalled();
  });

  it('keeps every suggestion when accepting all fails', async () => {
    saveMany.mockReturnValue(throwError(() => new ApiError(500, 'x', null)));
    const { openPanel, click, names, statusText } = await render();
    await openPanel();
    await click('.all button.accept');
    await click('.all button.accept');
    expect(names()).toEqual(['Warung Bu Rah', 'Gojek']);
    expect(statusText()).toBe('Could not save the rules.');
  });

  it('offers no "accept all" for a single suggestion', async () => {
    list.mockReturnValue(
      of({ suggestions: [answered.suggestions[0]], unchecked: 0 }),
    );
    const { el, openPanel } = await render();
    await openPanel();
    expect(el.querySelector('.all')).toBeNull();
  });

  it('skips a suggestion on the server, without saving a rule', async () => {
    const { saved, openPanel, click, names } = await render();
    await openPanel();
    await click('[aria-label="Skip Warung Bu Rah"]');

    expect(dismiss).toHaveBeenCalledWith('Warung Bu Rah');
    expect(names()).toEqual(['Gojek']);
    expect(save).not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });

  it('keeps a suggestion whose skip failed', async () => {
    dismiss.mockReturnValue(throwError(() => new ApiError(500, 'x', null)));
    const { openPanel, click, names, statusText } = await render();
    await openPanel();
    await click('[aria-label="Skip Gojek"]');

    expect(names()).toEqual(['Warung Bu Rah', 'Gojek']);
    expect(statusText()).toBe('Could not skip the suggestion.');
  });

  it('keeps the suggestion and reports a failed save', async () => {
    save.mockReturnValue(throwError(() => new ApiError(500, 'x', null)));
    const { openPanel, click, names, statusText } = await render();
    await openPanel();
    await click('[aria-label="Accept the category for Gojek"]');

    expect(names()).toEqual(['Warung Bu Rah', 'Gojek']);
    expect(statusText()).toBe('Could not save the rule.');
  });

  it.each([
    [429, "Today's AI suggestions are used up. Try again tomorrow."],
    [503, 'AI suggestions are temporarily unavailable. Try again later.'],
  ])(
    'explains a %i in its own words and lets the user try again',
    async (code, text) => {
      suggest.mockReturnValue(
        throwError(() => new ApiError(code, 'server text', null)),
      );
      const { button, openPanel, statusText } = await render();
      await openPanel();

      expect(statusText()).toBe(text);
      expect(button()?.disabled).toBe(false);
    },
  );

  it('says so when asking brought nothing new', async () => {
    suggest.mockReturnValue(of({ suggestions: [], unchecked: 0 }));
    const { openPanel, statusText } = await render();
    await openPanel();
    expect(statusText()).toContain('No new suggestions');
  });
});
