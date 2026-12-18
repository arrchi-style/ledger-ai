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

  it('ends the session on 401 and sends the user to login with a way back', async () => {
    signIn();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');

    http.get('/api/transactions').subscribe({ error: () => undefined });
    backend
      .expectOne('/api/transactions')
      .flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(auth.isAuthenticated()).toBe(false);
    expect(sessionStorage.length).toBe(0);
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
  beforeEach(() => sessionStorage.clear());

  function create(): AuthService {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient()],
    });
    return TestBed.inject(AuthService);
  }

  it('restores a valid token after a page reload', () => {
    sessionStorage.setItem('la.accessToken', fakeJwt());
    expect(create().isAuthenticated()).toBe(true);
  });

  it('drops an expired or malformed token', () => {
    sessionStorage.setItem('la.accessToken', fakeJwt(-1));
    expect(create().isAuthenticated()).toBe(false);
    expect(sessionStorage.getItem('la.accessToken')).toBeNull();

    TestBed.resetTestingModule();
    sessionStorage.setItem('la.accessToken', 'not-a-jwt');
    expect(create().isAuthenticated()).toBe(false);
  });

  it('reads the demo flag and email from the token', () => {
    sessionStorage.setItem(
      'la.accessToken',
      fakeJwt(900, { demo: true, email: 'demo@ledger.local' }),
    );
    const auth = create();
    expect(auth.isDemo()).toBe(true);
    expect(auth.email()).toBe('demo@ledger.local');

    TestBed.resetTestingModule();
    sessionStorage.setItem('la.accessToken', fakeJwt(900, { demo: false }));
    expect(create().isDemo()).toBe(false);
  });
});
