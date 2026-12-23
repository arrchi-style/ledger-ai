import { Location } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { authErrorMessage } from '../auth-error';
import { MIN_PASSWORD_LENGTH } from '../register-page/register-page';
import { tokenFromFragment } from '../verify-email-page/verify-email-page';

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const { password, confirm } = group.value as {
    password: string;
    confirm: string;
  };
  return password === confirm ? null : { mismatch: true };
}

/** Opened from the reset mail: a new password, then signed in (other devices are signed out). */
@Component({
  selector: 'la-reset-password-page',
  templateUrl: './reset-password-page.html',
  imports: [ReactiveFormsModule, RouterLink],
  host: { class: 'auth-page' },
})
export class ResetPasswordPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  /** Kept in memory only: the address bar loses it at once. */
  private token: string | null = null;
  protected readonly linkMissing = signal(false);
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group(
    {
      password: [
        '',
        [Validators.required, Validators.minLength(MIN_PASSWORD_LENGTH)],
      ],
      confirm: ['', Validators.required],
    },
    { validators: passwordsMatch },
  );

  ngOnInit(): void {
    this.token = tokenFromFragment(this.route.snapshot.fragment);
    // Out of the address bar and history: the link sets a password, it should not linger.
    this.location.replaceState('/reset-password');
    if (!this.token) this.linkMissing.set(true);
  }

  protected submit(): void {
    const { password } = this.form.controls;
    if (password.invalid)
      return this.error.set(
        $localize`The password needs at least ${MIN_PASSWORD_LENGTH}:min: characters.`,
      );
    if (this.form.hasError('mismatch'))
      return this.error.set($localize`The passwords do not match.`);
    if (!this.token) return;

    this.pending.set(true);
    this.error.set(null);
    this.auth.resetPassword(this.token, password.value).subscribe({
      next: () => void this.router.navigateByUrl('/transactions'),
      error: (e: unknown) => {
        this.pending.set(false);
        this.error.set(authErrorMessage(e));
      },
    });
  }
}
