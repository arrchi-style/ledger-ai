import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { catchError, Observable, of } from 'rxjs';
import { ApiError } from '../../core/http/api-error.interceptor';
import {
  AuthService,
  type OAuthProviderName,
} from '../../core/auth/auth.service';
import { authErrorMessage } from './auth-error';
import { GoogleSignIn } from './google-sign-in';
import { ResendVerification } from './resend-verification';

/** Only a path inside this app: `?returnUrl=https://evil.example` must not redirect away. */
export function safeReturnUrl(url: string | undefined): string {
  return url?.startsWith('/') && !url.startsWith('//') ? url : '/transactions';
}

@Component({
  selector: 'la-login-page',
  imports: [ReactiveFormsModule, RouterLink, GoogleSignIn, ResendVerification],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'auth-page' },
  template: `
    <div class="auth-card">
      <h1 i18n>Sign in</h1>

      @if (expired()) {
        <p class="note" i18n>Your session has expired. Please sign in again.</p>
      }

      <button
        type="button"
        class="secondary"
        (click)="tryDemo()"
        [disabled]="pending()"
        i18n
      >
        Try the demo
      </button>
      <p class="hint" i18n>Sample data, read-only. No account needed.</p>

      @if (config()?.googleClientId || providers().length) {
        <div class="divider" i18n>or</div>
      }
      @if (config()?.googleClientId; as clientId) {
        <la-google-sign-in
          [clientId]="clientId"
          (credential)="google($event)"
          (failed)="error.set($event)"
        />
      }

      @for (provider of providers(); track provider) {
        <a class="secondary" [href]="startUrl(provider)">
          @switch (provider) {
            @case ('github') {
              <ng-container i18n>Continue with GitHub</ng-container>
            }
            @case ('linkedin') {
              <ng-container i18n>Continue with LinkedIn</ng-container>
            }
          }
        </a>
      }

      <div class="divider" i18n>or with email</div>

      <form [formGroup]="form" (ngSubmit)="submit()">
        <label class="field">
          <span i18n>Email</span>
          <input type="email" formControlName="email" autocomplete="username" />
        </label>

        <label class="field">
          <span i18n>Password</span>
          <input
            type="password"
            formControlName="password"
            autocomplete="current-password"
          />
        </label>

        @if (error(); as message) {
          <p class="error" role="alert">{{ message }}</p>
        }
        @if (unconfirmed(); as email) {
          <la-resend-verification [email]="email" />
        }

        <button type="submit" class="primary" [disabled]="pending()">
          @if (pending()) {
            <ng-container i18n>Signing in…</ng-container>
          } @else {
            <ng-container i18n>Sign in</ng-container>
          }
        </button>
      </form>

      @if (config()?.registration !== 'closed') {
        <p class="note" i18n>
          No account? <a routerLink="/register">Create one</a>
        </p>
      }
    </div>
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

  protected google(credential: string): void {
    this.run(this.auth.loginWithGoogle(credential));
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
