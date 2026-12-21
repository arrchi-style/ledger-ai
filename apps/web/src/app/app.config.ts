import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  provideHttpClient,
  withFetch,
  withInterceptors,
} from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { appRoutes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AuthService } from './core/auth/auth.service';
import { HttpTransactionsRepository } from './core/data/http-transactions.repository';
import { apiErrorInterceptor } from './core/http/api-error.interceptor';
import { TransactionsRepository } from './core/data/transactions.repository';

// Zoneless is the default since Angular 21: no zone.js, change detection is driven
// by signals, template events and markForCheck.
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(appRoutes, withComponentInputBinding()),
    // Order matters: requests go auth → errors → network, responses come back in reverse.
    provideHttpClient(
      withFetch(),
      withInterceptors([authInterceptor, apiErrorInterceptor]),
    ),
    // The access token lives in memory: sign back in from the session cookie before the first
    // route, so the guards already know who it is.
    provideAppInitializer(() => inject(AuthService).restoreSession()),
    { provide: TransactionsRepository, useClass: HttpTransactionsRepository },
    // Installable app (PWA): caches the app shell only, API responses always go to the network.
    // Relative to <base href>, so /uk/ registers its own worker. Off on the dev server.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
