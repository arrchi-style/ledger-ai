import { Route } from '@angular/router';

export const appRoutes: Route[] = [
  { path: '', pathMatch: 'full', redirectTo: 'transactions' },
  {
    path: 'transactions',
    title: 'Transactions · Ledger AI',
    loadComponent: () =>
      import('./features/transactions/transactions-page').then((m) => m.TransactionsPage),
  },
  { path: '**', redirectTo: 'transactions' },
];
