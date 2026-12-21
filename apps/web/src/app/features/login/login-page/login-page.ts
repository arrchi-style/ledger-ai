import { Component, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, Observable, of } from 'rxjs';
import { ApiError } from '../../../core/http/api-error.interceptor';
import {
  AuthService,
  type OAuthProviderName,
} from '../../../core/auth/auth.service';
import { authErrorMessage } from '../auth-error';
import { ProviderLink } from '../provider-link/provider-link';
import { ResendVerification } from '../resend-verification/resend-verification';

/** Only a path inside this app: `?returnUrl=https://evil.example` must not redirect away. */
export function safeReturnUrl(url: string | undefined): string {
  return url?.startsWith('/') && !url.startsWith('//') ? url : '/transactions';
}

@Component({
  selector: 'la-login-page',
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
  imports: [ReactiveFormsModule, RouterLink, ProviderLink, ResendVerification],
  host: { class: 'auth-page' },
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Query params, bound by withComponentInputBinding(). */
  readonly returnUrl = input<string>();
  readonly expired = input(false, {
    transform: (v: unknown) => v === 'true' || v === true,
  });
  /** Set after the account was deleted. */
  readonly deleted = input(false, {
    transform: (v: unknown) => v === 'true' || v === true,
  });

  /** Null while loading or if the API is down: the email form still works. */
  protected readonly config = toSignal(
    this.auth.config().pipe(catchError(() => of(null))),
    { initialValue: null },
  );
  protected readonly providers = computed(
    () => this.config()?.oauthProviders ?? [],
  );
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The email whose password matched but which is not confirmed yet: offer a new link. */
  protected readonly unconfirmed = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected startUrl(provider: OAuthProviderName): string {
    return this.auth.providerStartUrl(provider);
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.error.set($localize`Enter your email and password.`);
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.run(this.auth.login(email, password), undefined, email);
  }

  protected tryDemo(): void {
    // The demo always lands on the feed, whatever returnUrl says (it cannot use Import anyway).
    this.run(this.auth.loginDemo(), '/transactions');
  }

  private run(signIn: Observable<void>, target?: string, email?: string): void {
    this.pending.set(true);
    this.error.set(null);
    this.unconfirmed.set(null);
    signIn.subscribe({
      next: () =>
        void this.router.navigateByUrl(
          target ?? safeReturnUrl(this.returnUrl()),
        ),
      error: (e: unknown) => {
        this.pending.set(false);
        this.error.set(authErrorMessage(e));
        if (e instanceof ApiError && e.code === 'email-not-verified')
          this.unconfirmed.set(email ?? null);
      },
    });
  }
}
