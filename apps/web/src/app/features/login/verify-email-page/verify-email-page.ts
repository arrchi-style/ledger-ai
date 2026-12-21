import { Component, inject, OnInit, signal } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { authErrorMessage } from '../auth-error';
import { ResendVerification } from '../resend-verification/resend-verification';

/** `token=…` from the URL fragment, where the mail puts it (never sent to any server). */
export function tokenFromFragment(fragment: string | null): string | null {
  return new URLSearchParams(fragment ?? '').get('token') || null;
}

/** Opened from the confirmation mail: confirms the email, signs in, and starts with an import. */
@Component({
  selector: 'la-verify-email-page',
  templateUrl: './verify-email-page.html',
  styleUrl: './verify-email-page.scss',
  imports: [RouterLink, ResendVerification],
  host: { class: 'auth-page' },
})
export class VerifyEmailPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    const token = tokenFromFragment(this.route.snapshot.fragment);
    // Out of the address bar and history: the link signs in, so it should not linger.
    this.location.replaceState('/verify-email');
    if (!token) {
      this.error.set(
        $localize`This confirmation link is invalid or has expired. Ask for a new one below.`,
      );
      return;
    }
    this.auth.verifyEmail(token).subscribe({
      // A new account has nothing yet: start with an import.
      next: () => void this.router.navigateByUrl('/import'),
      error: (e: unknown) => this.error.set(authErrorMessage(e)),
    });
  }
}
