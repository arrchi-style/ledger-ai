import {
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';

/** The API's reasons for a failed provider sign-in (`#error=…`), as text. */
export function providerErrorMessage(code: string | null): string {
  switch (code) {
    case 'cancelled':
      return $localize`Sign-in was cancelled.`;
    case 'state':
      return $localize`The sign-in took too long or was started in another tab. Please try again.`;
    case 'email-not-verified':
      return $localize`Your email is not verified with this provider. Verify it there, or sign up with email.`;
    case 'forbidden':
      return $localize`This account cannot sign in this way, or sign-up is closed for now.`;
    default:
      return $localize`The sign-in did not work. Please try again.`;
  }
}

/** Where the API sends the browser back after GitHub or LinkedIn: `#token=…` or `#error=…`. */
@Component({
  selector: 'la-login-callback-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'auth-page' },
  template: `
    <div class="auth-card">
      <h1 i18n>Sign in</h1>
      @if (error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
        <a class="secondary" routerLink="/login" i18n>Back to sign in</a>
      } @else {
        <p class="note" role="status" i18n>Signing in…</p>
      }
    </div>
  `,
})
export class LoginCallbackPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    const params = new URLSearchParams(this.route.snapshot.fragment ?? '');
    // The token signs in: out of the address bar and history at once.
    this.location.replaceState('/login/callback');
    const token = params.get('token');
    if (!token) {
      this.error.set(providerErrorMessage(params.get('error')));
      return;
    }
    this.auth.acceptToken(token);
    void this.router.navigateByUrl('/transactions');
  }
}
