import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ApiError,
  apiErrorInterceptor,
  backoffMs,
} from './api-error.interceptor';

describe('apiErrorInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    backend.verify(); // no unexpected extra requests
    vi.useRealTimers();
  });

  it('retries a GET on 5xx with backoff and returns the data once it succeeds', () => {
    let result: unknown;
    http.get('/api/transactions').subscribe((data) => (result = data));

    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 503, statusText: 'Unavailable' });
    vi.advanceTimersByTime(backoffMs(1) - 1);
    backend.expectNone('/api/transactions'); // still waiting
    vi.advanceTimersByTime(1);

    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 502, statusText: 'Bad Gateway' });
    vi.advanceTimersByTime(backoffMs(2));

    backend.expectOne('/api/transactions').flush([{ id: '1' }]);
    expect(result).toEqual([{ id: '1' }]);
  });

  it('gives up after the last retry and reports an ApiError', () => {
    let error: unknown;
    http.get('/api/transactions').subscribe({ error: (e) => (error = e) });

    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 500, statusText: 'Error' });
    vi.advanceTimersByTime(backoffMs(1));
    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 500, statusText: 'Error' });
    vi.advanceTimersByTime(backoffMs(2));
    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 500, statusText: 'Error' });

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 500,
      message: expect.stringContaining('server'),
    });
  });

  it('never retries a POST, even on 5xx', () => {
    let error: unknown;
    http.post('/api/transactions', {}).subscribe({ error: (e) => (error = e) });

    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 503, statusText: 'Unavailable' });
    vi.advanceTimersByTime(10_000);

    expect(error).toMatchObject({ status: 503 });
  });

  it('does not retry a 4xx and passes validation messages without a code through', () => {
    let error: unknown;
    http
      .get('/api/transactions?month=bad')
      .subscribe({ error: (e) => (error = e) });

    backend
      .expectOne('/api/transactions?month=bad')
      .flush(
        { message: ['month must be YYYY-MM', 'page must be positive'] },
        { status: 400, statusText: 'Bad Request' },
      );
    vi.advanceTimersByTime(10_000);

    expect(error).toMatchObject({
      status: 400,
      message: 'month must be YYYY-MM. page must be positive',
    });
  });

  it("keeps the API's reason for a 403, with a generic fallback", () => {
    const errors: unknown[] = [];
    http.post('/api/imports', {}).subscribe({ error: (e) => errors.push(e) });
    backend
      .expectOne('/api/imports')
      .flush(
        { message: 'The demo is read-only.' },
        { status: 403, statusText: 'Forbidden' },
      );
    http.post('/api/imports', {}).subscribe({ error: (e) => errors.push(e) });
    backend
      .expectOne('/api/imports')
      .flush(null, { status: 403, statusText: 'Forbidden' });

    expect(errors.map((e) => (e as ApiError).message)).toEqual([
      'The demo is read-only.',
      'You do not have access to this.',
    ]);
  });

  describe('an error with a code', () => {
    function fail(body: object, status: number): ApiError {
      let error: ApiError | undefined;
      http.post('/api/imports', {}).subscribe({ error: (e) => (error = e) });
      backend
        .expectOne('/api/imports')
        .flush(body, { status, statusText: 'Error' });
      return error as ApiError;
    }

    it("shows the app's own text for the code, not the API's English", () => {
      const e = fail(
        { code: 'demo-read-only', message: 'English from the API' },
        403,
      );
      expect(e.code).toBe('demo-read-only');
      expect(e.message).toBe(
        'The demo is read-only. Sign up to import your own statements.',
      );
    });

    it('fills the text in from the params', () => {
      const e = fail(
        {
          code: 'format-columns-missing',
          message: 'English',
          params: { format: 'wise', columns: ['Running Balance', 'Fee'] },
        },
        422,
      );
      expect(e.message).toBe(
        'This looks like a Wise statement, but expected columns are missing: "Running Balance", "Fee". Wise may have changed its export format.',
      );
      expect(
        fail(
          {
            code: 'nothing-to-import',
            message: 'English',
            params: {
              firstError: {
                line: 7,
                code: 'column-count',
                reason: 'English',
                params: { expected: 10, got: 3 },
              },
            },
          },
          422,
        ).message,
      ).toBe(
        'Nothing to import: no row could be read. Line 7: expected 10 columns, found 3',
      );
    });

    it('names the fields a request failed on, not the rules in English', () => {
      const e = fail(
        {
          code: 'invalid-request',
          message: 'password must be longer than or equal to 8 characters',
          params: { fields: ['password'] },
        },
        400,
      );
      expect(e.code).toBe('invalid-request');
      expect(e.message).toBe('Check these fields: password.');
    });

    it('prefers the code to the status: a 503 with a code says what is down', () => {
      expect(
        fail({ code: 'captcha-unavailable', message: 'English' }, 503).message,
      ).toBe('Could not run the robot check. Please try again in a minute.');
      expect(
        fail({ code: 'rates-unavailable', message: 'English' }, 503).message,
      ).toBe(
        'NBU exchange rates are unavailable right now. Please try again in a few minutes.',
      );
    });

    it("falls back to the API's message for a code this build does not know", () => {
      const e = fail(
        { code: 'from-a-newer-api', message: 'Newer reason' },
        400,
      );
      expect(e.code).toBeNull();
      expect(e.message).toBe('Newer reason');
    });
  });
});
