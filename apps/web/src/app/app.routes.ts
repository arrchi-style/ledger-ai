import { Route } from '@angular/router';
import { authGuard, guestGuard, notDemoGuard } from './core/auth/auth.guard';

export const appRoutes: Route[] = [
  { path: '', pathMatch: 'full', redirectTo: 'transactions' },
  {
    path: 'login',
    title: $localize`Sign in · Ledger AI`,
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/login/login-page/login-page').then((m) => m.LoginPage),
  },
  {
    // Back from GitHub or LinkedIn. No guard: it brings the token that signs in.
    path: 'login/callback',
    title: $localize`Sign in · Ledger AI`,
    loadComponent: () =>
      import('./features/login/login-callback-page/login-callback-page').then(
        (m) => m.LoginCallbackPage,
      ),
  },
  {
    path: 'register',
    title: $localize`Create an account · Ledger AI`,
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/login/register-page/register-page').then(
        (m) => m.RegisterPage,
      ),
  },
  {
    path: 'forgot-password',
    title: $localize`Reset your password · Ledger AI`,
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/login/forgot-password-page/forgot-password-page').then(
        (m) => m.ForgotPasswordPage,
      ),
  },
  {
    // No guard: the link works whether or not someone is signed in on this device.
    path: 'reset-password',
    title: $localize`Set a new password · Ledger AI`,
    loadComponent: () =>
      import('./features/login/reset-password-page/reset-password-page').then(
        (m) => m.ResetPasswordPage,
      ),
  },
  {
    // No guard: the link from the mail works whether or not someone is signed in on this device.
    path: 'verify-email',
    title: $localize`Confirm your email · Ledger AI`,
    loadComponent: () =>
      import('./features/login/verify-email-page/verify-email-page').then(
        (m) => m.VerifyEmailPage,
      ),
  },
  {
    path: 'transactions',
    title: $localize`Transactions · Ledger AI`,
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/transactions/transactions-page/transactions-page').then(
        (m) => m.TransactionsPage,
      ),
  },
  {
    path: 'import',
    title: $localize`Import · Ledger AI`,
    canActivate: [authGuard, notDemoGuard],
    loadComponent: () =>
      import('./features/import/import-page/import-page').then(
        (m) => m.ImportPage,
      ),
  },
  {
    path: 'rules',
    title: $localize`Rules · Ledger AI`,
    canActivate: [authGuard, notDemoGuard],
    loadComponent: () =>
      import('./features/rules/rules-page/rules-page').then((m) => m.RulesPage),
  },
  {
    path: 'account',
    title: $localize`Account · Ledger AI`,
    canActivate: [authGuard, notDemoGuard],
    loadComponent: () =>
      import('./features/account/account-page/account-page').then(
        (m) => m.AccountPage,
      ),
  },
  {
    // Public: read before signing up, and linked from the sign-in providers' consent screens.
    path: 'privacy',
    title: $localize`Privacy · Ledger AI`,
    loadComponent: () =>
      import('./features/privacy/privacy-page/privacy-page').then(
        (m) => m.PrivacyPage,
      ),
  },
  { path: '**', redirectTo: 'transactions' },
];
