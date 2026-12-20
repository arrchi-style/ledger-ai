import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { authErrorMessage } from './auth-error';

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
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'auth-page' },
  template: `
    <div class="auth-card">
      <h1 i18n>Create an account</h1>
      <p class="note" i18n>
        Sign-up is by invitation: use the email you were invited with.
      </p>

      <form [formGroup]="form" (ngSubmit)="submit()">
        <label class="field">
          <span i18n>Email</span>
          <input type="email" formControlName="email" autocomplete="email" />
        </label>

        <label class="field">
          <span i18n>Password (at least {{ minLength }} characters)</span>
          <input
            type="password"
            formControlName="password"
            autocomplete="new-password"
          />
        </label>

        <label class="field">
          <span i18n>Repeat password</span>
          <input
            type="password"
            formControlName="confirm"
            autocomplete="new-password"
          />
        </label>

        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }

        <button type="submit" class="primary" [disabled]="pending()">
          @if (pending()) {
            <ng-container i18n>Creating…</ng-container>
          } @else {
            <ng-container i18n>Create account</ng-container>
          }
        </button>
      </form>

      <p class="note" i18n>
        Have an account? <a routerLink="/login">Sign in</a>
      </p>
    </div>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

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

    this.pending.set(true);
    this.error.set(null);
    this.auth.register(email.value, password.value).subscribe({
      // A new account has nothing yet: start with an import.
      next: () => void this.router.navigateByUrl('/import'),
      error: (e: unknown) => {
        this.pending.set(false);
        this.error.set(authErrorMessage(e));
      },
    });
  }
}
