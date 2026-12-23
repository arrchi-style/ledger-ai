import { TestBed } from '@angular/core/testing';
import type {
  CategorizationStatus,
  CategorySuggestion,
  SaveRuleRequest,
  TransactionRule,
} from '@ledger-ai/shared/models';
import { Observable, of, Subject, throwError } from 'rxjs';
import { CategorizationApi } from '../../../core/data/categorization-api';
import { RulesApi } from '../../../core/data/rules-api';
import { ApiError } from '../../../core/http/api-error.interceptor';
import { CategorySuggestions } from './category-suggestions';

const suggestions: CategorySuggestion[] = [
  { description: 'Warung Bu Rah', category: 'restaurants' },
  { description: 'Gojek', category: 'transport' },
];

describe('CategorySuggestions', () => {
  let status: Observable<CategorizationStatus>;
  let suggest: ReturnType<typeof vi.fn>;
  let save: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    status = of({ enabled: true, provider: 'groq' });
    suggest = vi.fn(() => of(suggestions));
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
          useValue: { status: () => status, suggest },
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
    return { fixture, el, saved, click, statusText, names };
  }

  it('is hidden while the server says the feature is off', async () => {
    status = of({ enabled: false, provider: null });
    const { el } = await render();
    expect(el.querySelector('section')).toBeNull();
  });

  it('is hidden when the status cannot be loaded', async () => {
    status = throwError(() => new Error('offline'));
    const { el } = await render();
    expect(el.querySelector('section')).toBeNull();
  });

  it('names the provider and asks only when the user presses the button', async () => {
    const { el, click, names } = await render();
    expect(el.textContent).toContain('Only the names go to Groq');
    expect(el.textContent).toContain('AI can be wrong');
    expect(suggest).not.toHaveBeenCalled();

    await click('button.ask');
    expect(suggest).toHaveBeenCalledTimes(1);
    expect(names()).toEqual(['Warung Bu Rah', 'Gojek']);
  });

  it('shows that it is waiting while the AI answers', async () => {
    const answer = new Subject<CategorySuggestion[]>();
    suggest.mockReturnValue(answer);
    const { el, click, statusText } = await render();
    await click('button.ask');
    expect(el.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(statusText()).toBe('Asking the AI… this can take a few seconds.');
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

  it('skips a suggestion without saving anything', async () => {
    const { saved, click, names } = await render();
    await click('button.ask');
    await click('[aria-label="Skip Warung Bu Rah"]');

    expect(names()).toEqual(['Gojek']);
    expect(save).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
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

  it('says so when there is nothing to suggest', async () => {
    suggest.mockReturnValue(of([]));
    const { click, statusText } = await render();
    await click('button.ask');
    expect(statusText()).toContain('No suggestions');
  });
});
