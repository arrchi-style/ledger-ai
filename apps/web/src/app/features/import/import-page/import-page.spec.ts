import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ImportPreview } from '@ledger-ai/shared/models';
import { apiErrorInterceptor } from '../../../core/http/api-error.interceptor';
import { ImportPage } from './import-page';

const preview: ImportPreview = {
  source: 'monobank',
  newCount: 1,
  duplicateCount: 1,
  errors: [{ line: 4, code: 'invalid-date', reason: 'invalid date' }],
  rows: [
    {
      line: 2,
      bookedAt: '2026-11-14T17:42:10.000Z',
      description: 'Warung Makan Sari',
      amount: { amountMinor: -16_500_000, currency: 'IDR' },
      amountUahMinor: -41_250,
      category: 'restaurants',
      isTransfer: false,
      returned: false,
      duplicate: false,
    },
    {
      line: 3,
      bookedAt: '2026-11-13T06:00:00.000Z',
      description: 'Kopi Kenangan',
      amount: { amountMinor: -5_500, currency: 'UAH' },
      amountUahMinor: -5_500,
      category: 'restaurants',
      isTransfer: false,
      returned: false,
      duplicate: true,
    },
  ],
};

const csv = (name: string, size?: number) => {
  const file = new File(['csv'], name, { type: 'text/csv' });
  if (size) Object.defineProperty(file, 'size', { value: size });
  return file;
};

describe('ImportPage', () => {
  let fixture: ComponentFixture<ImportPage>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    fixture = TestBed.createComponent(ImportPage);
    backend = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  afterEach(() => backend.verify());

  // the template wraps long ICU messages over lines: compare text as the browser shows it
  const text = (node: Element | null | undefined) =>
    (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const button = (name: RegExp) =>
    [...el.querySelectorAll('button')].find((b) => name.test(text(b))) as
      HTMLButtonElement | undefined;
  const card = (name: string) =>
    el.querySelector(`li[aria-label="${name}"]`) as HTMLElement | null;
  const settle = () => fixture.whenStable();
  const busy = () => text(el.querySelector('la-busy-indicator'));

  async function choose(...files: File[]): Promise<void> {
    const input = el.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: { length: files.length, item: (i: number) => files[i] ?? null },
    });
    input.dispatchEvent(new Event('change'));
    await settle();
  }

  /** The one preview request in flight: the page reads one file at a time. */
  function nextPreview(): TestRequest {
    const req = backend.expectOne('/api/imports/preview');
    return req;
  }

  async function answer(
    req: TestRequest,
    body: Partial<ImportPreview> = {},
  ): Promise<FormData> {
    const form = req.request.body as FormData;
    req.flush({ ...preview, ...body });
    await settle();
    return form;
  }

  it('reads every picked file in turn, without a bank picker', async () => {
    await choose(csv('mono.csv'), csv('wise-usd.csv'));
    expect(card('mono.csv')?.textContent).toContain('Reading…');
    expect(card('wise-usd.csv')?.textContent).toContain('Waiting…');
    expect(busy()).toBe('Reading file 1 of 2…');

    const first = await answer(nextPreview());
    expect((first.get('file') as File).name).toBe('mono.csv');
    expect(card('wise-usd.csv')?.textContent).toContain('Reading…');
    expect(busy()).toBe('Reading file 2 of 2…');
    // No bank picker: the server recognizes each statement.
    expect(first.get('source')).toBeNull();
    expect(first.get('utcOffsetMinutes')).toBe(
      String(-new Date().getTimezoneOffset()),
    );

    const second = await answer(nextPreview(), { source: 'wise' });
    expect((second.get('file') as File).name).toBe('wise-usd.csv');
    expect(busy()).toBe('');

    expect(card('mono.csv')?.textContent).toContain('Monobank statement');
    expect(card('wise-usd.csv')?.textContent).toContain('Wise statement');
    expect(button(/Import 2 new rows from 2 files/)?.disabled).toBe(false);
  });

  it('shows counts, line errors and the rows of a file, duplicates marked', async () => {
    await choose(csv('mono.csv'));
    await answer(nextPreview());

    const item = card('mono.csv') as HTMLElement;
    expect(item.querySelector('.counts')?.textContent).toMatch(
      /New: 1\s*·\s*already imported: 1\s*·\s*errors: 1/,
    );
    expect(item.querySelector('.errors')?.textContent).toContain(
      'Line 4: invalid date',
    );
    expect(text(item.querySelector('summary'))).toMatch(/Show 2 rows/);
    const rows = item.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[1].classList).toContain('duplicate');
    expect(rows[0].textContent).toContain('IDR');
    expect(button(/^\s*Import 1 new row\s*$/)).toBeTruthy();
  });

  it('a file the server cannot read does not stop the others', async () => {
    await choose(csv('photo.csv'), csv('mono.csv'));
    nextPreview().flush(
      { message: 'Unknown statement format' },
      { status: 422, statusText: 'Unprocessable' },
    );
    await settle();
    await answer(nextPreview());

    expect(
      card('photo.csv')?.querySelector('[role=alert]')?.textContent,
    ).toContain('Unknown statement format');
    expect(button(/Import 1 new row/)?.disabled).toBe(false);
  });

  it('refuses a file over 2 MB without uploading it', async () => {
    await choose(csv('huge.csv', 3 * 1024 * 1024));
    backend.expectNone('/api/imports/preview');
    expect(card('huge.csv')?.textContent).toContain('larger than 2 MB');
    expect(button(/Import/)?.disabled).toBe(true);
  });

  it('does not list the same file twice', async () => {
    const file = csv('mono.csv');
    await choose(file);
    await answer(nextPreview());
    await choose(file);
    backend.expectNone('/api/imports/preview');
    expect(el.querySelectorAll('li[aria-label]')).toHaveLength(1);
  });

  it('takes at most 20 files and says how many were left out', async () => {
    await choose(...Array.from({ length: 22 }, (_, i) => csv(`f${i}.csv`)));
    expect(el.querySelectorAll('li[aria-label]')).toHaveLength(20);
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'Files left out: 2.',
    );
    for (let i = 0; i < 20; i++) await answer(nextPreview());
  });

  it('imports the files one after another and sums up', async () => {
    await choose(csv('mono.csv'), csv('wise-usd.csv'));
    await answer(nextPreview());
    await answer(nextPreview(), { source: 'wise' });

    button(/Import 2 new rows from 2 files/)?.click();
    await settle();
    // Only the first commit is in flight: the second waits for it.
    const first = backend.expectOne('/api/imports');
    expect((first.request.body as FormData).get('source')).toBe('monobank');
    expect(button(/Importing…/)?.disabled).toBe(true);
    expect(card('mono.csv')?.textContent).toContain('Importing…');
    expect(busy()).toBe('Importing file 1 of 2…');
    first.flush({ inserted: 1, duplicates: 1, errors: [] });
    await settle();

    const second = backend.expectOne('/api/imports');
    expect((second.request.body as FormData).get('source')).toBe('wise');
    await vi.waitFor(() => expect(busy()).toBe('Importing file 2 of 2…'));
    second.flush({ inserted: 0, duplicates: 1, errors: [] });
    await settle();
    await vi.waitFor(() => expect(busy()).toBe(''));

    expect(card('mono.csv')?.textContent).toContain('Imported 1 row');
    expect(el.querySelector('la-import-summary')?.textContent).toMatch(
      /Imported 1 row\s*from\s*2 files/,
    );
    expect(el.querySelector('la-import-summary')?.textContent).toContain(
      'Already imported, skipped: 2.',
    );
    expect(el.querySelector('a[href="/transactions"]')).toBeTruthy();
  });

  it('keeps a file whose import failed, so it can be tried again', async () => {
    await choose(csv('mono.csv'));
    await answer(nextPreview());

    button(/Import 1 new row/)?.click();
    await settle();
    backend
      .expectOne('/api/imports')
      .flush(
        { message: 'NBU exchange rates are unavailable' },
        { status: 503, statusText: 'Unavailable' },
      );
    // The error goes through the interceptor's retry logic: one more turn to land.
    await settle();
    await settle();

    expect(
      card('mono.csv')?.querySelector('[role=alert]')?.textContent,
    ).toContain('The server is having trouble'); // 5xx: the interceptor's own text
    expect(el.querySelector('la-import-summary')?.textContent).toContain(
      '1 file failed',
    );
    expect(button(/Import 1 new row/)?.disabled).toBe(false);
  });

  it('shows each P2P trade with its payment, and counts orders and matches apart from rows', async () => {
    const p2pRow = {
      line: 2,
      bookedAt: '2026-12-16T03:48:30.000Z',
      description: 'Binance P2P sell · 410.00 USDT',
      amount: { amountMinor: 40_600, currency: 'USD' },
      amountUahMinor: 1_624_000,
      category: 'transfers' as const,
      isTransfer: true,
      returned: false,
      duplicate: false,
    };
    await choose(csv('p2p.csv'), csv('wise.csv'));
    await answer(nextPreview(), {
      source: 'binance-p2p',
      newCount: 2,
      duplicateCount: 0,
      errors: [],
      rows: [
        {
          ...p2pRow,
          match: {
            source: 'wise',
            bookedAt: '2026-12-16T04:13:30.000Z',
            description: 'Received money from a buyer',
          },
        },
        { ...p2pRow, line: 3, match: null },
      ],
    });
    await answer(nextPreview(), { source: 'wise' });

    const item = card('p2p.csv') as HTMLElement;
    expect(item.textContent).toContain('Binance P2P order history');
    const rows = item.querySelectorAll('tbody tr');
    expect(rows[0].textContent).toMatch(
      /↔ Wise ·.*· Received money from a buyer/s,
    );
    expect(rows[1].textContent).toContain('No payment found yet');

    button(/Import 3 new rows from 2 files/)?.click();
    await settle();
    backend
      .expectOne('/api/imports')
      .flush({ inserted: 2, duplicates: 0, errors: [] });
    await settle();
    backend
      .expectOne('/api/imports')
      .flush({ inserted: 1, duplicates: 0, errors: [], linked: 1 });
    await settle();

    expect(text(item)).toContain('Saved 2 orders');
    const status = el.querySelector('la-import-summary')?.textContent ?? '';
    expect(status).toContain('Imported 1 row and 2 P2P orders from 2 files.');
    expect(status).toContain('Matched 1 P2P trade with its payment');
  });

  describe('time zone', () => {
    const zoneSelect = () =>
      el.querySelector(
        'select[aria-describedby^=zone-hint]',
      ) as HTMLSelectElement | null;

    it('is asked for Binance and Wise, not for Monobank (Kyiv time)', async () => {
      await choose(csv('mono.csv'), csv('wise.csv'));
      await answer(nextPreview());
      await answer(nextPreview(), { source: 'wise' });
      expect(card('mono.csv')?.querySelector('select')).toBeNull();
      expect(card('wise.csv')?.querySelector('select')).toBeTruthy();
    });

    it('reads a Binance file again in the zone picked, and imports in it', async () => {
      await choose(csv('binance.csv'));
      await answer(nextPreview(), { source: 'binance' });
      expect(zoneSelect()?.value).toBe(String(-new Date().getTimezoneOffset()));

      const zone = zoneSelect() as HTMLSelectElement;
      zone.value = '480';
      zone.dispatchEvent(new Event('change'));
      await settle();
      const again = await answer(nextPreview(), { source: 'binance' });
      expect(again.get('utcOffsetMinutes')).toBe('480');

      button(/Import 1 new row/)?.click();
      await settle();
      const commit = backend.expectOne('/api/imports');
      const body = commit.request.body as FormData;
      expect(body.get('source')).toBe('binance');
      expect(body.get('utcOffsetMinutes')).toBe('480');
      commit.flush({ inserted: 1, duplicates: 0, errors: [] });
      await settle();
    });
  });

  it('removes one file, and Cancel clears them all', async () => {
    await choose(csv('a.csv'), csv('b.csv'));
    await answer(nextPreview());
    await answer(nextPreview());

    (
      el.querySelector('button[aria-label="Remove a.csv"]') as HTMLElement
    ).click();
    await settle();
    expect(card('a.csv')).toBeNull();
    expect(card('b.csv')).toBeTruthy();

    button(/Cancel/)?.click();
    await settle();
    expect(el.querySelectorAll('li[aria-label]')).toHaveLength(0);
  });

  it('drops the answer for a file removed while it was being read', async () => {
    await choose(csv('a.csv'), csv('b.csv'));
    const inFlight = nextPreview();
    (
      el.querySelector('button[aria-label="Remove a.csv"]') as HTMLElement
    ).click();
    await settle();
    await answer(inFlight);
    expect(card('a.csv')).toBeNull();
    // The next file is read as soon as the first answer is in.
    await answer(nextPreview());
    expect(card('b.csv')?.textContent).toContain('Monobank statement');
  });
});
