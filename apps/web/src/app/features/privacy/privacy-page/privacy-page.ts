import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';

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
}
