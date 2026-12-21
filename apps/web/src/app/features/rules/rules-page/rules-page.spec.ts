import { TestBed } from '@angular/core/testing';
import type { TransactionRule } from '@ledger-ai/shared/models';
import { of, Subject } from 'rxjs';
import { RulesApi } from '../../../core/data/rules-api';
import { RulesPage } from './rules-page';

const rules: TransactionRule[] = [
  {
    id: 'r1',
    description: 'Ketut bike rental',
    category: 'transport',
    isTransfer: false,
    createdAt: '2026-12-18T00:00:00.000Z',
  },
  {
    id: 'r2',
    description: 'To my jar',
    category: null,
    isTransfer: true,
    createdAt: '2026-12-18T00:00:00.000Z',
  },
];

describe('RulesPage', () => {
  let removed: Subject<void>;
  let api: { list: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    removed = new Subject<void>();
    api = { list: vi.fn(() => of(rules)), remove: vi.fn(() => removed) };
    TestBed.configureTestingModule({
      providers: [{ provide: RulesApi, useValue: api }],
    });
  });

  it('lists each rule with what it does', async () => {
    const fixture = TestBed.createComponent(RulesPage);
    await fixture.whenStable();
    const items = [...fixture.nativeElement.querySelectorAll('li')].map(
      (li: HTMLElement) => [
        li.querySelector('.description')?.textContent?.trim(),
        li.querySelector('.effect')?.textContent?.trim(),
      ],
    );
    expect(items).toEqual([
      ['Ketut bike rental', 'spending · 🚕 Transport'],
      ['To my jar', 'own transfer'],
    ]);
  });

  it('removes a rule once the server confirms', async () => {
    const fixture = TestBed.createComponent(RulesPage);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>(
      '[aria-label="Delete the rule for To my jar"]',
    )?.click();
    expect(api.remove).toHaveBeenCalledWith('r2');
    await fixture.whenStable();
    expect(el.querySelectorAll('li')).toHaveLength(2); // not yet

    removed.next();
    removed.complete();
    await fixture.whenStable();
    expect(el.querySelectorAll('li')).toHaveLength(1);
    expect(el.querySelector('[role="status"]')?.textContent).toContain(
      'To my jar',
    );
  });

  it('says so when there are no rules', async () => {
    api.list.mockReturnValue(of([]));
    const fixture = TestBed.createComponent(RulesPage);
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('No rules yet.');
  });
});
