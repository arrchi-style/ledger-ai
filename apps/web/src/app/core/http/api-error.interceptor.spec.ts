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

  it('does not retry a 4xx and passes the NestJS validation messages through', () => {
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
});
