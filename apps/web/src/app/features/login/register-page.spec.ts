import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { fakeJwt } from '../../../testing/fake-jwt';
import { apiErrorInterceptor } from '../../core/http/api-error.interceptor';
import { RegisterPage } from './register-page';

describe('RegisterPage', () => {
  let backend: HttpTestingController;
  let el: HTMLElement;
  let whenStable: () => Promise<unknown>;

  beforeEach(async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([apiErrorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(RegisterPage);
    el = fixture.nativeElement;
    whenStable = () => fixture.whenStable();
    await whenStable();
  });

  afterEach(() => backend.verify());

  async function fill(email: string, password: string, confirm = password) {
    for (const [name, value] of [
      ['email', email],
      ['password', password],
      ['confirm', confirm],
    ]) {
      const input = el.querySelector(
        `input[formcontrolname=${name}]`,
      ) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    (el.querySelector('button[type=submit]') as HTMLButtonElement).click();
    await whenStable();
  }

  const alert = () => el.querySelector('[role=alert]')?.textContent ?? '';

  it('checks length and the repeated password before calling the API', async () => {
    await fill('me@example.com', 'short');
    expect(alert()).toContain('at least 10 characters');
    await fill('me@example.com', 'long enough pw', 'long enough pW');
    expect(alert()).toContain('do not match');
    backend.expectNone('/api/auth/register');
  });

  it('creates the account and goes to Import', async () => {
    const navigate = vi
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true);
    await fill('me@example.com', 'long enough pw');
    const req = backend.expectOne('/api/auth/register');
    expect(req.request.body).toEqual({
      email: 'me@example.com',
      password: 'long enough pw',
    });
    req.flush({ accessToken: fakeJwt() });
    await whenStable();
    expect(navigate).toHaveBeenCalledWith('/import');
  });

  it('shows why the API refused, e.g. not invited', async () => {
    await fill('stranger@example.com', 'long enough pw');
    backend
      .expectOne('/api/auth/register')
      .flush(
        { message: 'Sign-up is by invitation only. Try the demo instead.' },
        { status: 403, statusText: 'Forbidden' },
      );
    await whenStable();
    expect(alert()).toContain('invitation only');
  });
});
