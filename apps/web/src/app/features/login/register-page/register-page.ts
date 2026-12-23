import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { authErrorMessage } from '../auth-error';
import { ResendVerification } from '../resend-verification/resend-verification';
import { Turnstile } from '../turnstile/turnstile';

/** Same minimum as the API's RegisterDto. */
export const MIN_PASSWORD_LENGTH = 10;

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const { password, confirm } = group.value as {
    password: string;
    confirm: string;
  };
  return password === confirm ? null : { mismatch: true };
}

@Component({
  selector: 'la-register-page',
  templateUrl: './register-page.html',
  styleUrl: './register-page.scss',
  imports: [ReactiveFormsModule, RouterLink, ResendVerification, Turnstile],
  host: { class: 'auth-page' },
})
export class RegisterPage {
  private readonly auth = inject(AuthService);

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  /** Null while loading or if the API is down; the form then posts without a token. */
  private readonly config = toSignal(
    this.auth.config().pipe(catchError(() => of(null))),
    { initialValue: null },
  );
  /** Set when this deploy puts sign-up behind a CAPTCHA (Cloudflare Turnstile). */
  protected readonly captchaSiteKey = computed(
    () => this.config()?.captchaSiteKey ?? null,
  );
  private readonly captcha = viewChild(Turnstile);
  protected readonly captchaToken = signal<string | null>(null);
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Set once the API accepted the form: the page then asks to check the inbox. */
  protected readonly sentTo = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group(
    {
      email: ['', [Validators.required, Validators.email]],
      password: [
        '',
        [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)],
      ],
      confirm: ['', Validators.required],
    },
    { validators: passwordsMatch },
  );

  protected submit(): void {
    const { email, password } = this.form.controls;
    if (email.invalid) return this.error.set($localize`Enter a valid email.`);
    if (password.invalid)
      return this.error.set(
        $localize`The password needs at least ${MIN_PASSWORD_LENGTH}:min: characters.`,
      );
    if (this.form.hasError('mismatch'))
      return this.error.set($localize`The passwords do not match.`);
    const captchaToken = this.captchaToken();
    if (this.captchaSiteKey() && !captchaToken)
      return this.error.set(
        $localize`Wait for the robot check below to finish, then try again.`,
      );

    this.pending.set(true);
    this.error.set(null);
    this.auth
      .register(email.value, password.value, captchaToken ?? undefined)
      .subscribe({
        next: () => {
          this.pending.set(false);
          this.sentTo.set(email.value.trim());
        },
        error: (e: unknown) => {
          this.pending.set(false);
          this.error.set(authErrorMessage(e));
          // The token is spent either way: the next attempt needs a new one.
          this.captcha()?.reset();
        },
      });
  }
}
