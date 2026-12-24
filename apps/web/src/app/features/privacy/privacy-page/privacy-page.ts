import { Component, inject, signal } from '@angular/core';
import type { CategorizationStatus } from '@ledger-ai/shared/models';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { CategorizationApi } from '../../../core/data/categorization-api';

/** Where a person writes about their data: the one address the notice gives. */
export const PRIVACY_CONTACT = 'pavlechko777@gmail.com';

/**
 * The privacy notice: what is stored, why, where, who processes it, for how long, and how to
 * delete it. Public: it is read before signing up, and the sign-in providers link to it. When
 * what the app collects or sends changes (AI categorization), this page changes first.
 */
@Component({
  selector: 'la-privacy-page',
  templateUrl: './privacy-page.html',
  styleUrl: './privacy-page.scss',
  imports: [RouterLink],
})
export class PrivacyPage {
  protected readonly auth = inject(AuthService);
  protected readonly contact = PRIVACY_CONTACT;
  /**
   * Which AI provider, if any, receives transaction descriptions: the section about it depends
   * on it. Asked from the server, so the notice always matches what is actually turned on.
   * Null while loading or if it cannot be loaded: the page then says nothing it cannot back up.
   */
  protected readonly ai = signal<CategorizationStatus | null>(null);

  constructor() {
    inject(CategorizationApi)
      .status()
      .subscribe({
        next: (status) => this.ai.set(status),
        error: () => this.ai.set(null),
      });
  }

  /** The Gemini free tier lets Google use what it receives: the notice must not say otherwise. */
  protected sharedForTraining(): boolean {
    return this.ai()?.provider === 'gemini';
  }
}
