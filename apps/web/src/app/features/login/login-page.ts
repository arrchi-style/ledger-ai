import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error.interceptor';

/** Only a path inside this app: `?returnUrl=https://evil.example` must not redirect away. */
export function safeReturnUrl(url: string | undefined): string {
  return url?.startsWith('/') && !url.startsWith('//') ? url : '/transactions';
}

@Component({
  selector: 'la-login-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="card" [formGroup]="form" (ngSubmit)="submit()">
      <h1>Sign in</h1>

      @if (expired()) {
        <p class="note">Your session has expired. Please sign in again.</p>
      }

      <label class="field">
        <span>Email</span>
        <input type="email" formControlName="email" autocomplete="username" />
      </label>

      <label class="field">
        <span>Password</span>
        <input
          type="password"
          formControlName="password"
          autocomplete="current-password"
        />
      </label>

      @if (error(); as message) {
        <p class="error" role="alert">{{ message }}</p>
      }

      <button type="submit" [disabled]="pending()">
        {{ pending() ? 'Signing in…' : 'Sign in' }}
      </button>
    </form>
  `,
  styles: `
    :host {
      display: grid;
      place-items: start center;
      padding-top: 10vh;
    }
    .card {
      display: grid;
      gap: 1rem;
      width: min(100%, 22rem);
      padding: 1.5rem;
      border: 1px solid var(--line);
      border-radius: 0.75rem;
      background: var(--surface);
    }
    h1 {
      margin: 0;
      font-size: 1.4rem;
    }
    .field {
      display: grid;
      gap: 0.25rem;
      font-size: 0.85rem;
      color: var(--muted);
    }
    input {
      font: inherit;
      padding: 0.5rem 0.6rem;
      border: 1px solid var(--line);
      border-radius: 0.5rem;
      background: var(--page);
      color: var(--ink);
    }
    button {
      padding: 0.6rem;
      border: 0;
      border-radius: 0.5rem;
      background: var(--accent);
      color: #fff;
      font-weight: 600;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .note {
      margin: 0;
      color: var(--muted);
    }
    .error {
      margin: 0;
      color: var(--negative);
    }
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** Query params, bound by withComponentInputBinding(). */
  readonly returnUrl = input<string>();
  readonly expired = input(false, {
    transform: (v: unknown) => v === 'true' || v === true,
  });

  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected submit(): void {
    if (this.form.invalid) {
      this.error.set('Enter your email and password.');
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    const { email, password } = this.form.getRawValue();
    this.auth.login(email, password).subscribe({
      next: () =>
        void this.router.navigateByUrl(safeReturnUrl(this.returnUrl())),
      error: (e: unknown) => {
        this.pending.set(false);
        this.error.set(
          e instanceof ApiError && e.status === 401
            ? 'Wrong email or password.'
            : e instanceof ApiError
              ? e.message
              : 'Something went wrong.',
        );
      },
    });
  }
}
