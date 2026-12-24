import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { CategorizationStatus } from '@ledger-ai/shared/models';
import { Observable, of, throwError } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { CategorizationApi } from '../../../core/data/categorization-api';
import { PrivacyPage } from './privacy-page';

// The notice must match what the server actually has turned on: it asks, and says only that.
describe('PrivacyPage AI section', () => {
  async function render(status: Observable<CategorizationStatus>) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: CategorizationApi, useValue: { status: () => status } },
        {
          provide: AuthService,
          useValue: { isAuthenticated: signal(false) },
        },
      ],
    });
    const fixture = TestBed.createComponent(PrivacyPage);
    await fixture.whenStable();
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  it('names Groq, what is sent and what is not, when Groq answers', async () => {
    const text = await render(of({ enabled: true, provider: 'groq' }));
    expect(text).toContain('sent to Groq (USA)');
    expect(text).toContain('never amounts, dates, your email or your account');
    expect(text).toContain('not used to train AI models');
    expect(text).toContain('nothing changes until you accept a suggestion');
  });

  it("warns that Google may use the names on Gemini's free tier, and drops the no-training promise", async () => {
    const text = await render(of({ enabled: true, provider: 'gemini' }));
    expect(text).toContain('Google may use what it receives');
    expect(text).not.toContain('not used to train AI models');
  });

  it.each([
    ['the feature is off', of({ enabled: false, provider: null })],
    ['the status cannot be loaded', throwError(() => new Error('offline'))],
  ] as const)(
    'says no AI service receives anything when %s',
    async (_, status) => {
      const text = await render(status as Observable<CategorizationStatus>);
      expect(text).toContain('AI suggestions are turned off');
      expect(text).not.toContain('A description can contain');
    },
  );
});
