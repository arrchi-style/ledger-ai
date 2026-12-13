import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { appRoutes } from './app.routes';
import { InMemoryTransactionsRepository } from './core/data/in-memory-transactions.repository';
import { TransactionsRepository } from './core/data/transactions.repository';

// Zoneless is the default since Angular 21: no zone.js, change detection is driven
// by signals, template events and markForCheck.
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(appRoutes, withComponentInputBinding()),
    // Swap for the HTTP implementation once the NestJS API exists.
    { provide: TransactionsRepository, useClass: InMemoryTransactionsRepository },
  ],
};
