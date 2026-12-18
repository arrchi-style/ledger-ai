import { Route } from '@angular/router';
import { authGuard, guestGuard } from './core/auth/auth.guard';

export const appRoutes: Route[] = [
  { path: '', pathMatch: 'full', redirectTo: 'transactions' },
  {
    path: 'login',
    title: 'Sign in · Ledger AI',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/login/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'transactions',
    title: 'Transactions · Ledger AI',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/transactions/transactions-page').then(
        (m) => m.TransactionsPage,
      ),
  },
  {
    path: 'import',
    title: 'Import · Ledger AI',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/import/import-page').then((m) => m.ImportPage),
  },
  { path: '**', redirectTo: 'transactions' },
];
