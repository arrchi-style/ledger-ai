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
});
