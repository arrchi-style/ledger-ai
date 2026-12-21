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
import { provideRouter, Router } from '@angular/router';
import { fakeJwt } from '../../../testing/fake-jwt';
import { apiErrorInterceptor } from '../http/api-error.interceptor';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: AuthService;

  /** Signs in through the real login call, so the token lands where the app keeps it. */
  function signIn(token = fakeJwt()): void {
    auth.login('demo@ledger.local', 'pw').subscribe();
    backend.expectOne('/api/auth/login').flush({ accessToken: token });
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        // Same order as app.config.ts
        provideHttpClient(
          withInterceptors([authInterceptor, apiErrorInterceptor]),
        ),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => backend.verify());

  it('adds the bearer token to API calls only', () => {
    const token = fakeJwt();
    signIn(token);

    http.get('/api/transactions').subscribe();
    http.get('https://example.com/rates').subscribe();

    expect(
      backend
        .expectOne('/api/transactions')
        .request.headers.get('Authorization'),
    ).toBe(`Bearer ${token}`);
    expect(
      backend
        .expectOne('https://example.com/rates')
        .request.headers.has('Authorization'),
    ).toBe(false);
  });

  it('on 401 refreshes from the session cookie and sends the request again', () => {
    signIn();
    const fresh = fakeJwt(900, { email: 'fresh@ledger.local' });
    let body: unknown;

    http.get('/api/transactions').subscribe((b) => (body = b));
    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    const refresh = backend.expectOne('/api/auth/refresh');
    expect(refresh.request.headers.has('Authorization')).toBe(false);
    refresh.flush({ accessToken: fresh });
    const retried = backend.expectOne('/api/transactions');
    expect(retried.request.headers.get('Authorization')).toBe(
      `Bearer ${fresh}`,
    );
    retried.flush({ items: [] });

    expect(body).toEqual({ items: [] });
    expect(auth.email()).toBe('fresh@ledger.local');
  });

  it('refreshes once for several requests that got 401 together', () => {
    signIn();

    http.get('/api/transactions').subscribe();
    http.get('/api/rules').subscribe();
    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    backend
      .expectOne('/api/rules')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    backend.expectOne('/api/auth/refresh').flush({ accessToken: fakeJwt() });

    backend.expectOne('/api/transactions').flush({});
    backend.expectOne('/api/rules').flush([]);
  });

  it('ends the session when the refresh is refused, and sends the user to login with a way back', () => {
    signIn();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

    http.get('/api/transactions').subscribe({ error: () => undefined });
    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 401, statusText: 'Unauthorized' });
    backend
      .expectOne('/api/auth/refresh')
      .flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('la.session')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/', expired: true },
    });
  });

  it('treats a 401 from login as a wrong password, not an expired session', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    let status: number | undefined;

    auth
      .login('demo@ledger.local', 'wrong')
      .subscribe({ error: (e) => (status = e.status) });
    backend
      .expectOne('/api/auth/login')
      .flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(status).toBe(401);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('AuthService', () => {
  let backend: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  function create(): AuthService {
    TestBed.configureTestingModule({
      providers: [
        // Signing out goes to the login page.
        provideRouter([{ path: 'login', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    return TestBed.inject(AuthService);
  }

  afterEach(() => backend.verify());

  it('signs back in from the session cookie when the app starts', async () => {
    localStorage.setItem('la.session', '1');
    const auth = create();

    const restored = auth.restoreSession();
    backend.expectOne('/api/auth/refresh').flush({ accessToken: fakeJwt() });
    await restored;

    expect(auth.isAuthenticated()).toBe(true);
  });

  it('asks nothing on start when this browser never signed in', async () => {
    const auth = create();
    await auth.restoreSession();
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('keeps the session for the next start when the refresh fails offline', async () => {
    localStorage.setItem('la.session', '1');
    const auth = create();

    const restored = auth.restoreSession();
    backend
      .expectOne('/api/auth/refresh')
      .error(new ProgressEvent('error'), { status: 0 });
    await restored;

    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('la.session')).toBe('1');
  });

  it('keeps an account token in memory only, and remembers that a session exists', () => {
    const auth = create();
    auth.acceptToken(fakeJwt(900, { email: 'ann@example.com' }));

    expect(auth.email()).toBe('ann@example.com');
    expect(localStorage.getItem('la.session')).toBe('1');
    expect(sessionStorage.length).toBe(0);
  });

  it('keeps the demo open across a reload in the tab, until its token expires', () => {
    create().acceptToken(fakeJwt(900, { demo: true }));
    expect(localStorage.getItem('la.session')).toBeNull();

    TestBed.resetTestingModule();
    expect(create().isDemo()).toBe(true);

    TestBed.resetTestingModule();
    sessionStorage.setItem('la.demoToken', fakeJwt(-1, { demo: true }));
    expect(create().isAuthenticated()).toBe(false);
  });

  it('ends the session on the server when signing out', () => {
    const auth = create();
    auth.acceptToken(fakeJwt());

    auth.logout();

    backend
      .expectOne('/api/auth/logout')
      .flush(null, { status: 204, statusText: 'No Content' });
    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('la.session')).toBeNull();
  });
});
