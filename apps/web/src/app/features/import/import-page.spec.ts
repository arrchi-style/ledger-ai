import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ImportPreview } from '@ledger-ai/shared/models';
import { apiErrorInterceptor } from '../../core/http/api-error.interceptor';
import { ImportPage } from './import-page';

const preview: ImportPreview = {
  source: 'monobank',
  newCount: 1,
  duplicateCount: 1,
  errors: [{ line: 4, reason: 'invalid date' }],
  rows: [
    {
      line: 2,
      bookedAt: '2026-11-14T17:42:10.000Z',
      description: 'Warung Makan Sari',
      amount: { amountMinor: -16_500_000, currency: 'IDR' },
      amountUahMinor: -41_250,
      category: 'restaurants',
      isTransfer: false,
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
      duplicate: true,
    },
  ],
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

  const button = (name: RegExp) =>
    [...el.querySelectorAll('button')].find((b) =>
      name.test(b.textContent ?? ''),
    ) as HTMLButtonElement;

  async function chooseFile(content = 'csv', size?: number): Promise<File> {
    const file = new File([content], 'statement.csv', { type: 'text/csv' });
    if (size) Object.defineProperty(file, 'size', { value: size });
    const input = el.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', {
      value: { item: () => file, length: 1 },
    });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    return file;
  }

  async function submitPreview(): Promise<void> {
    button(/Preview/).click();
    await fixture.whenStable();
    const req = backend.expectOne('/api/imports/preview');
    const body = req.request.body as FormData;
    // No bank picker: the server recognizes the statement.
    expect(body.get('source')).toBeNull();
    expect(body.get('file')).toBeInstanceOf(File);
    req.flush(preview);
    await fixture.whenStable();
  }

  describe('recognized bank and time zone', () => {
    const device = String(-new Date().getTimezoneOffset());
    const zoneSelect = () =>
      el.querySelector(
        'select[aria-describedby=time-zone-hint]',
      ) as HTMLSelectElement | null;

    async function previewAs(source: 'binance' | 'monobank') {
      await chooseFile();
      button(/Preview/).click();
      await fixture.whenStable();
      const req = backend.expectOne('/api/imports/preview');
      const body = req.request.body as FormData;
      req.flush({ ...preview, source });
      await fixture.whenStable();
      return body;
    }

    it('names the recognized bank in the preview', async () => {
      await previewAs('monobank');
      expect(el.querySelector('#preview-title')?.textContent).toContain(
        'Monobank statement',
      );
    });

    it("sends this device's offset with the first preview", async () => {
      const body = await previewAs('binance');
      expect(body.get('utcOffsetMinutes')).toBe(device);
    });

    it('asks the time zone only for Binance', async () => {
      expect(zoneSelect()).toBeNull();
      await previewAs('monobank');
      expect(zoneSelect()).toBeNull();
    });

    it('reads a Binance file again in the zone the user picks, and imports in it', async () => {
      await previewAs('binance');
      expect(zoneSelect()?.value).toBe(device);

      const zone = zoneSelect() as HTMLSelectElement;
      zone.value = '480';
      zone.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      const again = backend.expectOne('/api/imports/preview');
      expect((again.request.body as FormData).get('utcOffsetMinutes')).toBe(
        '480',
      );
      again.flush({ ...preview, source: 'binance' });
      await fixture.whenStable();

      button(/Import 1 new row/).click();
      await fixture.whenStable();
      const commit = backend.expectOne('/api/imports');
      const body = commit.request.body as FormData;
      expect(body.get('source')).toBe('binance');
      expect(body.get('utcOffsetMinutes')).toBe('480');
      commit.flush({ inserted: 1, duplicates: 0, errors: [] });
    });
  });

  it('enables Preview only after a file is chosen', async () => {
    expect(button(/Preview/).disabled).toBe(true);
    await chooseFile();
    expect(button(/Preview/).disabled).toBe(false);
  });

  it('shows counts, line errors and marks duplicates', async () => {
    await chooseFile();
    await submitPreview();

    expect(el.querySelector('.counts')?.textContent).toMatch(
      /1 new\s*·\s*1 already imported\s*·\s*1 error/,
    );
    expect(el.querySelector('.errors')?.textContent).toContain(
      'Line 4: invalid date',
    );
    const rows = el.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[1].classList).toContain('duplicate');
    expect(rows[0].textContent).toContain('IDR');
    expect(button(/Import 1 new row/)).toBeTruthy();
  });

  it('imports the same file and shows the result', async () => {
    await chooseFile();
    await submitPreview();

    button(/Import 1 new row/).click();
    await fixture.whenStable();
    backend
      .expectOne((r) => r.url === '/api/imports' && r.method === 'POST')
      .flush({ inserted: 1, duplicates: 1, errors: [] });
    await fixture.whenStable();

    expect(el.querySelector('[role=status]')?.textContent).toContain(
      'Imported 1 row.',
    );
    expect(el.querySelector('a[href="/transactions"]')).toBeTruthy();
  });

  it('keeps the preview when the import fails, so it can be retried', async () => {
    await chooseFile();
    await submitPreview();

    button(/Import 1 new row/).click();
    await fixture.whenStable();
    backend
      .expectOne('/api/imports')
      .flush(
        { message: 'Nothing to import' },
        { status: 422, statusText: 'Unprocessable' },
      );
    await fixture.whenStable();

    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'Nothing to import',
    );
    expect(button(/Import 1 new row/).disabled).toBe(false);
  });

  it('shows the server message when the preview is rejected', async () => {
    await chooseFile();
    button(/Preview/).click();
    await fixture.whenStable();
    backend
      .expectOne('/api/imports/preview')
      .flush(
        { message: 'The file is not UTF-8 text' },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();

    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'not UTF-8',
    );
    expect(el.querySelector('table')).toBeNull();
  });

  it('refuses a file over 2 MB without uploading it', async () => {
    await chooseFile('x', 3 * 1024 * 1024);
    expect(el.querySelector('[role=alert]')?.textContent).toContain(
      'larger than 2 MB',
    );
    expect(button(/Preview/).disabled).toBe(true);
  });

  it('cancel returns to an empty form', async () => {
    await chooseFile();
    await submitPreview();
    button(/Cancel/).click();
    await fixture.whenStable();
    expect(el.querySelector('table')).toBeNull();
    expect(button(/Preview/).disabled).toBe(true);
  });
});
