import { Component, input } from '@angular/core';
import type { OAuthProviderName } from '../../../core/auth/auth.service';

/**
 * "Continue with …": a plain link, since the sign-in is a full page redirect through the API.
 * Our own button for every provider, so they match the app; the logos keep their brand colors
 * (GitHub's follows the text color, as its guidelines allow on dark backgrounds).
 */
@Component({
  selector: 'la-provider-link',
  templateUrl: './provider-link.html',
  styleUrl: './provider-link.scss',
})
export class ProviderLink {
  readonly provider = input.required<OAuthProviderName>();
  readonly href = input.required<string>();
}
