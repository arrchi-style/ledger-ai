import { TestBed } from '@angular/core/testing';
import type {
  CategorizationStatus,
  CategorySuggestionList,
  SaveRuleRequest,
  TransactionRule,
} from '@ledger-ai/shared/models';
import { Observable, of, Subject, throwError } from 'rxjs';
import { CategorizationApi } from '../../../core/data/categorization-api';
import { RulesApi } from '../../../core/data/rules-api';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { CategorySuggestions } from './category-suggestions';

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

  beforeEach(() => {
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
        { provide: RulesApi, useValue: { save } },
      ],
    });
    const fixture = TestBed.createComponent(CategorySuggestions);
    const saved: TransactionRule[] = [];
    fixture.componentInstance.ruleSaved.subscribe((rule) => saved.push(rule));
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const click = async (selector: string) => {
      el.querySelector<HTMLButtonElement>(selector)?.click();
      await fixture.whenStable();
    };
    const statusText = () =>
      el.querySelector('[role="status"]')?.textContent?.trim();
    const names = () =>
      [...el.querySelectorAll('li .description')].map((d) => d.textContent);
    const details = () => el.querySelector('details');
    return { fixture, el, saved, click, statusText, names, details };
  }

  it('is hidden while the server says the feature is off, and loads nothing', async () => {
    status = of({ enabled: false, provider: null });
    const { el } = await render();
    expect(el.querySelector('section')).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('is hidden when the status cannot be loaded', async () => {
    status = throwError(() => new Error('offline'));
    const { el } = await render();
    expect(el.querySelector('section')).toBeNull();
  });

  it('names the provider and asks only when the user presses the button', async () => {
    const { el, click, names, details } = await render();
    expect(el.textContent).toContain('Only the names go to Groq');
    expect(el.textContent).toContain('AI can be wrong');
    expect(suggest).not.toHaveBeenCalled();

    await click('button.ask');
    expect(suggest).toHaveBeenCalledTimes(1);
    expect(details()?.open).toBe(true); // unfolded: the user just asked
    expect(names()).toEqual(['Warung Bu Rah', 'Gojek']);
  });

  it('shows stored suggestions on arrival, folded, without asking the AI', async () => {
    list.mockReturnValue(of({ ...answered, unchecked: 0 }));
    const { el, details } = await render();

    expect(suggest).not.toHaveBeenCalled();
    expect(details()?.open).toBe(false);
    expect(el.querySelector('summary')?.textContent?.trim()).toBe(
      'Suggestions to review: 2',
    );
    // Nothing new to ask about: no button that would spend a request for nothing.
    expect(el.querySelector('button.ask')).toBeNull();
  });

  it('offers to check only the new names when some are waiting', async () => {
    list.mockReturnValue(of({ ...answered, unchecked: 3 }));
    const { el } = await render();
    expect(el.querySelector('button.ask')?.textContent?.trim()).toBe(
      'Check new names: 3',
    );
  });

  it('says so when there is nothing left to check', async () => {
    list.mockReturnValue(of({ suggestions: [], unchecked: 0 }));
    const { el } = await render();
    expect(el.textContent).toContain('Nothing new to check in “Other”.');
    expect(el.querySelector('button.ask')).toBeNull();
  });

  it('shows a spinner and what it is waiting for while the AI answers', async () => {
    suggest.mockReturnValue(new Subject<CategorySuggestionList>());
    const { el, click, statusText } = await render();
    await click('button.ask');

    expect(el.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelector('[role="status"] la-spinner')).not.toBeNull();
    expect(statusText()).toBe(
      'Asking the AI… usually a few seconds, longer the first time.',
    );
    expect(el.querySelector('button.ask')).toBeNull(); // no second request while waiting
  });

  it('saves the suggested category as a rule and tells the page', async () => {
    const { saved, click, names, statusText } = await render();
    await click('button.ask');
    await click('[aria-label="Accept the category for Gojek"]');

    expect(save).toHaveBeenCalledWith({
      description: 'Gojek',
      category: 'transport',
    });
    expect(saved.map((r) => r.description)).toEqual(['Gojek']);
    expect(names()).toEqual(['Warung Bu Rah']);
    expect(statusText()).toBe(
      'Rule saved for “Gojek”. Transactions updated: 3.',
    );
  });

  it('saves the category the user picked instead', async () => {
    const { el, fixture, click } = await render();
    await click('button.ask');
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

  it('skips a suggestion on the server, without saving a rule', async () => {
    const { saved, click, names } = await render();
    await click('button.ask');
    await click('[aria-label="Skip Warung Bu Rah"]');

    expect(dismiss).toHaveBeenCalledWith('Warung Bu Rah');
    expect(names()).toEqual(['Gojek']);
    expect(save).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
  });

  it('keeps a suggestion whose skip failed', async () => {
    dismiss.mockReturnValue(throwError(() => new ApiError(500, 'x', null)));
    const { click, names, statusText } = await render();
    await click('button.ask');
    await click('[aria-label="Skip Gojek"]');

    expect(names()).toEqual(['Warung Bu Rah', 'Gojek']);
    expect(statusText()).toBe('Could not skip the suggestion.');
  });

  it('keeps the suggestion and reports a failed save', async () => {
    save.mockReturnValue(throwError(() => new ApiError(500, 'x', null)));
    const { click, names, statusText } = await render();
    await click('button.ask');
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
      const { el, click, statusText } = await render();
      await click('button.ask');

      expect(statusText()).toBe(text);
      expect(el.querySelector('button.ask')).not.toBeNull();
    },
  );

  it('says so when asking brought nothing new', async () => {
    suggest.mockReturnValue(of({ suggestions: [], unchecked: 0 }));
    const { click, statusText } = await render();
    await click('button.ask');
    expect(statusText()).toContain('No new suggestions');
  });
});
