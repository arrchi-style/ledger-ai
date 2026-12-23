import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { authErrorMessage } from '../auth-error';
import { Turnstile } from '../turnstile/turnstile';

/** Asks for a reset link. The answer is the same for any email, so it says "if…". */
@Component({
  selector: 'la-forgot-password-page',
  templateUrl: './forgot-password-page.html',
  imports: [ReactiveFormsModule, RouterLink, Turnstile],
  host: { class: 'auth-page' },
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);

  private readonly config = toSignal(
    this.auth.config().pipe(catchError(() => of(null))),
    { initialValue: null },
  );
  /** This route mails any address, so it has the sign-up's CAPTCHA. */
  protected readonly captchaSiteKey = computed(
    () => this.config()?.captchaSiteKey ?? null,
  );
  private readonly captcha = viewChild(Turnstile);
  protected readonly captchaToken = signal<string | null>(null);

  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly sentTo = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
  });

  protected submit(): void {
    const { email } = this.form.controls;
    if (email.invalid) return this.error.set($localize`Enter a valid email.`);
    const captchaToken = this.captchaToken();
    if (this.captchaSiteKey() && !captchaToken)
      return this.error.set(
        $localize`Wait for the robot check below to finish, then try again.`,
      );

    this.pending.set(true);
    this.error.set(null);
    this.auth
      .forgotPassword(email.value.trim(), captchaToken ?? undefined)
      .subscribe({
        next: () => {
          this.pending.set(false);
          this.sentTo.set(email.value.trim());
        },
        error: (e: unknown) => {
          this.pending.set(false);
          this.error.set(authErrorMessage(e));
          this.captcha()?.reset();
        },
      });
  }
}
