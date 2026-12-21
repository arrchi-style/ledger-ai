import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { App } from './app';
import { fakeJwt } from '../testing/fake-jwt';

describe('App', () => {
  afterEach(() => sessionStorage.clear());

  beforeEach(async () => {
    sessionStorage.setItem('la.accessToken', fakeJwt()); // signed in: the nav is shown
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
      ],
    }).compileComponents();
  });

  it('renders the brand and main navigation', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.brand')?.textContent).toContain('Ledger');
    expect(element.querySelector('nav')?.textContent).toContain('Transactions');
    expect(element.querySelector('nav')?.textContent).toContain('Sign out');
  });

  it('shows the email when there is no name', async () => {
    sessionStorage.setItem(
      'la.accessToken',
      fakeJwt(900, { email: 'ann@example.com' }),
    );
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const user = (fixture.nativeElement as HTMLElement).querySelector('.user');
    expect(user?.textContent?.trim()).toBe('ann@example.com');
    expect(user?.getAttribute('title')).toBe('ann@example.com');
  });

  it('shows the name from a sign-in provider, with the email in the tooltip', async () => {
    sessionStorage.setItem(
      'la.accessToken',
      fakeJwt(900, { email: 'ann@example.com', name: 'Ann Smith' }),
    );
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const user = (fixture.nativeElement as HTMLElement).querySelector('.user');
    expect(user?.textContent?.trim()).toBe('Ann Smith');
    expect(user?.getAttribute('title')).toBe('ann@example.com');
  });

  it('shows no address for the demo account', async () => {
    sessionStorage.setItem(
      'la.accessToken',
      fakeJwt(900, { email: 'demo@example.com', demo: true }),
    );
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.user'),
    ).toBeNull();
  });
});
